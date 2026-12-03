/**
 * Project Restore Service
 *
 * Restores a project from a .hrprojbak archive.
 *
 * Restore flow:
 * 1. Validate archive (security checks, hash verification)
 * 2. Pre-restore backup of current project (safety net)
 * 3. Extract archive to staging directory
 * 4. Validate extracted project (manifest, DB integrity)
 * 5. Close current project DB if open
 * 6. Replace project files atomically
 * 7. Run migrations on restored DB
 * 8. Verify restored project
 * 9. Run restore contributors (M04+)
 * 10. Update Registry
 *
 * Key principles:
 * 1. Always create pre-restore backup before overwriting
 * 2. Use staging directory for atomic swap
 * 3. Validate archive security (no zip slip, no executables)
 * 4. Verify manifest UUID matches expected project
 * 5. Failure: rollback from pre-restore backup
 */

import { existsSync, mkdirSync, rmSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, basename, resolve } from 'node:path';
import type Database from 'better-sqlite3';
import {
  ArchiveService,
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  BackupService,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectRepository } from './project-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectPathResolver } from './project-path-resolver';
import { ProjectOperationLock } from './project-operation-lock';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Restore Input ----

/** Input for restoring a project from backup */
export interface ProjectRestoreInput {
  /** Path to the .hrprojbak archive file */
  readonly archivePath: string;
  /** Target project root path (where to restore) */
  readonly targetProjectRoot: string;
  /** Expected project UUID (for verification, optional) */
  readonly expectedProjectId?: string;
  /** Whether to create pre-restore backup (default: true) */
  readonly createPreRestoreBackup?: boolean;
  /** App version string (for compatibility check) */
  readonly appVersion?: string;
  /** Registry DB connection (for updating registration) */
  readonly registryDb?: Database.Database;
  /** Backup base directory for pre-restore backup (independent of Project Root) */
  readonly backupBaseDir?: string;
}

// ---- Restore Result ----

/** Result of a successful project restore */
export interface ProjectRestoreResult {
  /** Restored project root path */
  readonly projectRoot: string;
  /** Restored project UUID */
  readonly projectId: string;
  /** Path to pre-restore backup (if created) */
  readonly preRestoreBackupPath?: string;
  /** Operation duration in milliseconds */
  readonly durationMs: number;
}

// ---- Restore Contributor (Extension Point for M04+) ----

/**
 * Extension point for M04+ modules to contribute to project restore.
 */
export interface ProjectRestoreContributor {
  /** Unique contributor name */
  readonly name: string;
  /** Restore module-specific data from the extracted archive */
  contributeRestore(
    projectId: string,
    projectRoot: string,
    stagingDir: string,
    db: Database.Database,
  ): Promise<void> | void;
  /** Validate restored data */
  validateRestore?(
    projectId: string,
    projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> | boolean;
}

// ---- Project Restore Service ----

/**
 * Project Restore Service
 *
 * Restores a project from a .hrprojbak archive with pre-restore backup safety.
 */
export class ProjectRestoreService {
  private readonly archiveService: ArchiveService;
  private readonly backupService: BackupService;
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly operationLock: ProjectOperationLock;
  private readonly restoreContributors: ProjectRestoreContributor[] = [];
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.archiveService = new ArchiveService(logger);
    this.backupService = new BackupService(logger);
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.operationLock = new ProjectOperationLock(logger, true);
    this.logger = logger;
  }

  /** Register a restore contributor (for M04+ extension) */
  registerRestoreContributor(contributor: ProjectRestoreContributor): void {
    this.restoreContributors.push(contributor);
    this.logger?.debug('projectRestore.contributorRegistered', { name: contributor.name });
  }

  /**
   * Run every restore contributor. A failure is FATAL: restore uses an atomic staging
   * swap, so continuing past a contributor error would swap in a partially restored /
   * orphaned database. Throwing rolls into the outer catch, which discards staging and
   * leaves the live project untouched (mirrors the Import service's atomic behaviour).
   */
  private async runRestoreContributors(
    restoredProjectId: string,
    stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    for (const contributor of this.restoreContributors) {
      try {
        await contributor.contributeRestore(restoredProjectId, stagingDir, stagingDir, db);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger?.error('projectRestore.contributorFailed', {
          name: contributor.name,
          error: message,
        });
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_RESTORE_FAILED,
          `Restore contributor "${contributor.name}" failed: ${message}`,
          { contributorName: contributor.name, projectId: restoredProjectId },
        );
      }
    }
    for (const contributor of this.restoreContributors) {
      if (
        contributor.validateRestore &&
        !(await contributor.validateRestore(restoredProjectId, stagingDir, db))
      ) {
        throw new Error(`Restore validator "${contributor.name}" rejected staged data`);
      }
    }
  }

  /**
   * Restore a project from a .hrprojbak archive.
   *
   * @param input - Restore input
   * @returns Restore result
   * @throws HairuiboError if restore fails
   */
  async restore(input: ProjectRestoreInput): Promise<ProjectRestoreResult> {
    const {
      archivePath,
      targetProjectRoot: requestedTargetRoot,
      expectedProjectId,
      createPreRestoreBackup = true,
      appVersion,
      registryDb,
      backupBaseDir,
    } = input;
    const targetProjectRoot = resolve(requestedTargetRoot);
    const startTime = Date.now();

    // 1. Validate archive exists
    if (!existsSync(archivePath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_RESTORE_FAILED,
        `Archive file not found: ${archivePath}`,
        { archivePath },
      );
    }

    // 2. Extract archive to staging directory
    const stagingDir = `${targetProjectRoot}.restore-staging-${randomUUID()}`;
    const rollbackDir = `${targetProjectRoot}.restore-rollback-${randomUUID()}`;
    // Acquire lock using a synthetic lock key based on target path
    // (We don't have the projectId yet until we read the manifest)
    const lockKey = `restore:${targetProjectRoot}`;
    const lockResult = this.operationLock.acquire(lockKey, 'RESTORE');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot restore: target is locked: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { targetProjectRoot },
      );
    }

    let preRestoreBackupPath: string | undefined;
    let restoredProjectId: string | undefined;
    let projectLockId: string | undefined;

    try {
      mkdirSync(stagingDir, { recursive: true });
      // 3. Extract archive with security checks
      await this.archiveService.extractArchive(archivePath, stagingDir, {
        expectedAppVersion: appVersion,
        verifyHashes: true,
        forbidExecutables: true,
        logger: this.logger,
      });

      // 4. Validate extracted manifest
      const manifest = this.manifestService.readManifest(stagingDir);
      if (manifest === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          'Archive does not contain a valid project manifest',
          { archivePath, stagingDir },
        );
      }

      restoredProjectId = manifest.projectId;
      if (restoredProjectId && restoredProjectId !== lockKey) {
        const projectLock = this.operationLock.acquire(restoredProjectId, 'RESTORE');
        if (!projectLock.acquired) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
            `Cannot restore: project is locked: ${projectLock.conflictingLock?.operationType ?? 'unknown'}`,
            { projectId: restoredProjectId, targetProjectRoot },
          );
        }
        projectLockId = assertDefined(
          projectLock.lockEntry,
          'Expected defined value (projectLock.lockEntry) in project-restore-service.ts',
        ).operationId;
      }

      // 5. Verify project UUID if specified
      if (expectedProjectId !== undefined && manifest.projectId !== expectedProjectId) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
          `Archive project ID (${manifest.projectId}) does not match expected (${expectedProjectId})`,
          { archiveProjectId: manifest.projectId, expectedProjectId },
        );
      }

      // 6. Pre-restore backup of current project (if exists)
      //    Uses independent BackupRoot, NOT project-internal backups directory
      if (createPreRestoreBackup && existsSync(targetProjectRoot)) {
        const currentDbPath = this.pathResolver.getProjectDbPath(targetProjectRoot);
        if (existsSync(currentDbPath)) {
          // Determine backup directory: use independent BackupRoot if provided,
          // otherwise fall back to a temp directory (never project-internal)
          let backupDir: string;
          if (backupBaseDir && restoredProjectId) {
            // Use formal BackupRoot: <BackupRoot>/Projects/<ProjectUUID>/Manual/
            backupDir = this.pathResolver.resolveManualBackupDir(backupBaseDir, restoredProjectId);
            if (!existsSync(backupDir)) {
              mkdirSync(backupDir, { recursive: true });
            }
          } else {
            // Fallback: use temp directory (still NOT project-internal)
            const { tmpdir } = require('node:os') as typeof import('node:os');
            backupDir = join(tmpdir(), 'hairuibo-pre-restore-backups');
            if (!existsSync(backupDir)) {
              mkdirSync(backupDir, { recursive: true });
            }
          }
          this.logger?.info('projectRestore.creatingPreRestoreBackup', {
            targetProjectRoot,
            backupDir,
          });

          try {
            const currentClient = new DatabaseClient({
              scope: DATABASE_SCOPES.PROJECT,
              directoryPath: targetProjectRoot,
              readonly: true,
              logger: this.logger,
            });
            try {
              currentClient.connect();
              const backupInfo = await this.backupService.createBackup(currentDbPath, backupDir, {
                type: 'pre-restore',
                description: `Pre-restore backup before restoring from ${basename(archivePath)}`,
                db: currentClient.getDb(),
                logger: this.logger,
              });
              preRestoreBackupPath = backupInfo.filePath;
            } finally {
              currentClient.dispose();
            }
          } catch (error: unknown) {
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_PRE_RESTORE_BACKUP_FAILED,
              `Failed to create pre-restore backup: ${error instanceof Error ? error.message : String(error)}`,
              { targetProjectRoot, error: error instanceof Error ? error.message : String(error) },
            );
          }
        }
      }

      // 7. Validate extracted DB exists
      const extractedDbPath = join(stagingDir, 'project.db');
      if (!existsSync(extractedDbPath)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DB_MISSING,
          'Archive does not contain project.db',
          { archivePath, stagingDir },
        );
      }

      // 8. Run migrations on extracted DB
      let client: DatabaseClient | null = null;
      try {
        client = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: stagingDir,
          logger: this.logger,
        });
        client.connect();
        const db = client.getDb();

        const migrationRunner = new MigrationRunner({ logger: this.logger });
        const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
        const migrationResult = migrationRunner.run(db, migrations);
        if (migrationResult.errors.length > 0) {
          throw new Error(`Project migration failed: ${migrationResult.errors[0]?.message}`);
        }

        // Verify project exists in DB
        const projectRepo = new ProjectRepository(db);
        const project = projectRepo.findById(restoredProjectId);
        if (project === null) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
            `Project not found in restored DB: ${restoredProjectId}`,
            { projectId: restoredProjectId },
          );
        }

        // The requested restore location is authoritative; archived absolute paths are stale.
        projectRepo.update(restoredProjectId, { storagePath: targetProjectRoot });

        // 9. Run restore contributors (M04+ extension) — fatal on failure (see helper).
        await this.runRestoreContributors(restoredProjectId, stagingDir, db);

        client.disconnect();
        client = null;
      } catch (error: unknown) {
        if (client !== null) {
          try {
            client.dispose();
          } catch {
            /* best-effort */
          }
        }
        if (error instanceof HairuiboError) {
          throw error;
        }
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_RESTORE_FAILED,
          `Failed to validate/migrate restored DB: ${error instanceof Error ? error.message : String(error)}`,
          { archivePath },
        );
      }

      // Both renames stay on the same filesystem. A failed publication restores the old root.
      const hadTarget = existsSync(targetProjectRoot);
      if (hadTarget) renameSync(targetProjectRoot, rollbackDir);
      try {
        renameSync(stagingDir, targetProjectRoot);
      } catch (error: unknown) {
        if (hadTarget) renameSync(rollbackDir, targetProjectRoot);
        throw error;
      }
      if (hadTarget) {
        try {
          rmSync(rollbackDir, { recursive: true, force: true });
        } catch {
          // The validated project is published; retain the old root if cleanup is unavailable.
        }
      }

      // 11. Update Registry (if provided)
      if (registryDb) {
        try {
          const registryRepo = new RegisteredProjectRepository(registryDb);
          const existing = registryRepo.findByProjectId(restoredProjectId);
          if (existing !== null) {
            registryRepo.update(existing.id, {
              projectPath: targetProjectRoot,
              lastSeenAt: new Date().toISOString(),
              lastKnownStatus: 'active',
            });
          } else {
            registryRepo.create({
              projectId: restoredProjectId,
              projectPath: targetProjectRoot,
              lastKnownStatus: 'active',
            });
          }
        } catch (error: unknown) {
          this.logger?.warn('projectRestore.registryUpdateFailed', {
            projectId: restoredProjectId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      // 12. Clean up staging
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }

      const durationMs = Date.now() - startTime;

      this.logger?.info('projectRestore.completed', {
        projectId: restoredProjectId,
        targetProjectRoot,
        preRestoreBackupPath,
        durationMs,
      });

      return {
        projectRoot: targetProjectRoot,
        projectId: restoredProjectId,
        preRestoreBackupPath,
        durationMs,
      };
    } catch (error: unknown) {
      // Clean up staging on failure
      try {
        if (existsSync(stagingDir)) {
          rmSync(stagingDir, { recursive: true, force: true });
        }
      } catch {
        /* best-effort */
      }

      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_RESTORE_FAILED,
        `Failed to restore project: ${error instanceof Error ? error.message : String(error)}`,
        { archivePath, targetProjectRoot },
      );
    } finally {
      if (restoredProjectId && projectLockId) {
        this.operationLock.release(restoredProjectId, projectLockId);
      }
      this.operationLock.release(
        lockKey,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-restore-service.ts',
        ).operationId,
      );
    }
  }
}

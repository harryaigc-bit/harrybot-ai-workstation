/**
 * Project Backup Service
 *
 * Creates project-level backups using M02 BackupService + ArchiveService.
 *
 * Backup = .hrprojbak archive containing:
 * - project.db (WAL-safe backup)
 * - project.manifest.json
 * - assets/ (optional)
 * - workflows/ (optional)
 * - Archive manifest with SHA-256 hashes
 *
 * Key principles:
 * 1. Backup does NOT modify the source project
 * 2. Uses M02 BackupService for WAL-safe DB backup
 * 3. Uses M02 ArchiveService for .zip container with manifest
 * 4. Pre-restore backup is automatic (safety net)
 * 5. Extension point: ProjectBackupContributor for M04+
 */

import { existsSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import type Database from 'better-sqlite3';
import {
  ArchiveService,
  DatabaseClient,
  DATABASE_SCOPES,
  type ArchiveManifest,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectPathResolver } from './project-path-resolver';
import { ProjectOperationLock } from './project-operation-lock';
import { assertDefined } from '@hairuibo/shared-types';
import { snapshotProjectDatabase } from './project-database-snapshot';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectRepository } from './project-repository';

// ---- Backup Input ----

/** Input for creating a project backup */
export interface ProjectBackupInput {
  /** Project UUID */
  readonly projectId: string;
  /** Project root path */
  readonly projectRoot: string;
  /** Output directory for the backup file */
  readonly outputDir: string;
  /** Whether to include assets directory (default: true) */
  readonly includeAssets?: boolean;
  /** Whether to include workflows directory (default: true) */
  readonly includeWorkflows?: boolean;
  /** Connected DB instance for WAL-safe backup (recommended) */
  readonly db?: Database.Database;
  /** Backup description */
  readonly description?: string;
  /** App version string (for archive manifest) */
  readonly appVersion: string;
}

// ---- Backup Result ----

/** Result of a successful project backup */
export interface ProjectBackupResult {
  /** Path to the backup archive file */
  readonly backupPath: string;
  /** Archive manifest with file hashes */
  readonly manifest: ArchiveManifest;
  /** Backup file size in bytes */
  readonly size: number;
  /** Operation duration in milliseconds */
  readonly durationMs: number;
}

// ---- Backup Contributor (Extension Point for M04+) ----

/**
 * Extension point for M04+ modules to contribute to project backup.
 */
export interface ProjectBackupContributor {
  /** Unique contributor name */
  readonly name: string;
  /** Add module-specific files to the backup staging directory */
  contributeBackup(
    projectId: string,
    projectRoot: string,
    stagingDir: string,
    db: Database.Database,
  ): Promise<void> | void;
  /** Validate backup data before archiving */
  validateBackup?(projectId: string, stagingDir: string): Promise<boolean> | boolean;
}

// ---- Project Backup Service ----

/**
 * Project Backup Service
 *
 * Creates .hrprojbak archives containing project data with integrity verification.
 */
export class ProjectBackupService {
  private readonly archiveService: ArchiveService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly operationLock: ProjectOperationLock;
  private readonly backupContributors: ProjectBackupContributor[] = [];
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.archiveService = new ArchiveService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.operationLock = new ProjectOperationLock(logger);
    this.logger = logger;
  }

  /** Register a backup contributor (for M04+ extension) */
  registerBackupContributor(contributor: ProjectBackupContributor): void {
    this.backupContributors.push(contributor);
    this.logger?.debug('projectBackup.contributorRegistered', { name: contributor.name });
  }

  /**
   * Create a project backup archive.
   *
   * @param input - Backup input
   * @returns Backup result
   * @throws HairuiboError if backup fails
   */
  async createBackup(input: ProjectBackupInput): Promise<ProjectBackupResult> {
    const {
      projectId,
      projectRoot,
      outputDir,
      includeAssets = true,
      includeWorkflows = true,
      db,
      description,
      appVersion,
    } = input;
    const startTime = Date.now();

    // 1. Acquire operation lock
    const lockResult = this.operationLock.acquire(projectId, 'BACKUP_SNAPSHOT');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot backup: project is locked: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { projectId },
      );
    }

    // 2. Validate project exists
    const dbPath = this.pathResolver.getProjectDbPath(projectRoot);
    if (!existsSync(dbPath)) {
      this.operationLock.release(
        projectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-backup-service.ts',
        ).operationId,
      );
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DB_MISSING,
        `Project database not found: ${dbPath}`,
        { projectId, dbPath },
      );
    }

    // 3. Create staging directory
    const stagingDir = join(outputDir, `.backup-staging-${projectId}`);
    try {
      if (!existsSync(stagingDir)) {
        mkdirSync(stagingDir, { recursive: true });
      }
    } catch (error: unknown) {
      this.operationLock.release(
        projectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-backup-service.ts',
        ).operationId,
      );
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_BACKUP_FAILED,
        `Failed to create staging directory: ${error instanceof Error ? error.message : String(error)}`,
        { stagingDir, projectId },
      );
    }

    try {
      // The archive always contains a standalone consistent SQLite snapshot.
      await snapshotProjectDatabase(dbPath, join(stagingDir, 'project.db'), db, this.logger);

      // 5. Copy manifest
      const manifestPath = this.pathResolver.getProjectManifestPath(projectRoot);
      const projectManifest = new ProjectManifestService(this.logger).readManifest(projectRoot);
      if (projectManifest === null || projectManifest.projectId !== projectId) {
        throw new Error('Backup requires a valid manifest for the source project');
      }
      copyFileSync(manifestPath, join(stagingDir, 'project.manifest.json'));

      // 6. Copy assets and workflows (if requested and exist)
      if (includeAssets) {
        const assetsDir = this.pathResolver.getAssetRoot(projectRoot);
        if (existsSync(assetsDir)) {
          const { cpSync } = require('node:fs') as typeof import('node:fs');
          cpSync(assetsDir, join(stagingDir, 'assets'), { recursive: true, force: true });
        }
      }

      if (includeWorkflows) {
        const workflowsDir = this.pathResolver.getWorkflowRoot(projectRoot);
        if (existsSync(workflowsDir)) {
          const { cpSync } = require('node:fs') as typeof import('node:fs');
          cpSync(workflowsDir, join(stagingDir, 'workflows'), { recursive: true, force: true });
        }
      }

      // Contributors read the same frozen database that will be archived, even without input.db.
      const snapshotClient = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingDir,
        readonly: true,
        logger: this.logger,
      });
      try {
        snapshotClient.connect();
        const snapshotDb = snapshotClient.getDb();
        if (new ProjectRepository(snapshotDb).findById(projectId) === null) {
          throw new Error('Backup snapshot does not contain the requested project');
        }
        for (const contributor of this.backupContributors) {
          await contributor.contributeBackup(projectId, projectRoot, stagingDir, snapshotDb);
        }
        for (const contributor of this.backupContributors) {
          if (
            contributor.validateBackup &&
            !(await contributor.validateBackup(projectId, stagingDir))
          ) {
            throw new Error(`Backup validator "${contributor.name}" rejected staged data`);
          }
        }
      } finally {
        snapshotClient.dispose();
      }

      // 8. Create .hrprojbak archive using M02 ArchiveService
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const archiveFileName = `${basename(projectRoot)}_${timestamp}.hrprojbak`;
      const archivePath = join(outputDir, archiveFileName);

      if (!existsSync(outputDir)) {
        mkdirSync(outputDir, { recursive: true });
      }

      const manifest = await this.archiveService.createArchive(stagingDir, archivePath, {
        appVersion,
        description: description ?? `Project backup: ${projectId}`,
        logger: this.logger,
      });

      // 9. Clean up staging
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }

      const durationMs = Date.now() - startTime;

      this.logger?.info('projectBackup.completed', {
        projectId,
        archivePath,
        fileCount: manifest.files.length,
        totalSize: manifest.totalSize,
        durationMs,
      });

      return {
        backupPath: archivePath,
        manifest,
        size: manifest.totalSize,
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
        PROJECT_ERROR_CODES.PROJECT_BACKUP_FAILED,
        `Failed to create project backup: ${error instanceof Error ? error.message : String(error)}`,
        { projectId, projectRoot },
      );
    } finally {
      this.operationLock.release(
        projectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-backup-service.ts',
        ).operationId,
      );
    }
  }
}

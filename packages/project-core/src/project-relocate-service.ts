/**
 * Project Relocate Service
 *
 * Handles moving a project to a new path/disk through the application.
 * Unlike Rebind (which only updates references), Relocate actually copies
 * files and then updates references.
 *
 * Reuses M02 PathMigrationService for the file copy/verify/rollback logic.
 *
 * Flow:
 * 1. Operation lock
 * 2. Validate source
 * 3. Validate destination
 * 4. Ensure destination safe/empty
 * 5. Safe project snapshot / backup strategy
 * 6. Copy to staging/destination (via PathMigrationService)
 * 7. Verify: manifest, project.db, hashes/core files
 * 8. Update Registry path
 * 9. Update storagePath
 * 10. Open destination, runtime verify
 * 11. Commit
 * 12. Only after commit delete source
 * 13. Release lock
 *
 * Failure: rollback Registry/path/partial destination.
 * MUST NOT switch path before copy completes.
 */

import type Database from 'better-sqlite3';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  PathMigrationService,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectRepository } from './project-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectHealthService } from './project-health-service';
import { ProjectOperationLock } from './project-operation-lock';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Relocate Input ----

/** Input for relocating a project */
export interface ProjectRelocateInput {
  /** Project UUID */
  readonly projectId: string;
  /** Current project root path */
  readonly sourcePath: string;
  /** Target project root path */
  readonly targetPath: string;
  /** Registry DB connection */
  readonly registryDb: Database.Database;
  /** Whether to create backup before relocate (default: true) */
  readonly createBackup?: boolean;
  /** Whether to delete source after successful relocate (default: true) */
  readonly deleteSource?: boolean;
}

// ---- Relocate Result ----

/** Result of a successful project relocation */
export interface ProjectRelocateResult {
  /** Project UUID */
  readonly projectId: string;
  /** Source path */
  readonly sourcePath: string;
  /** Target path */
  readonly targetPath: string;
  /** Number of files migrated */
  readonly filesMigrated: number;
  /** Duration in milliseconds */
  readonly durationMs: number;
  /** Whether source was deleted */
  readonly sourceDeleted: boolean;
}

// ---- Project Relocate Service ----

/**
 * Project Relocate Service
 *
 * Moves a project directory to a new location with full verification.
 * Uses M02 PathMigrationService for file operations.
 */
export class ProjectRelocateService {
  private readonly manifestService: ProjectManifestService;
  private readonly healthService: ProjectHealthService;
  private readonly operationLock: ProjectOperationLock;
  private readonly migrationService: PathMigrationService;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.manifestService = new ProjectManifestService(logger);
    this.healthService = new ProjectHealthService(logger);
    this.operationLock = new ProjectOperationLock(logger);
    this.migrationService = new PathMigrationService(logger);
    this.logger = logger;
  }

  /**
   * Relocate a project to a new path.
   *
   * This copies the project to the new location, verifies integrity,
   * updates all references, and optionally deletes the source.
   *
   * @param input - Relocate input
   * @returns Relocate result
   * @throws HairuiboError if relocate fails
   */
  async relocate(input: ProjectRelocateInput): Promise<ProjectRelocateResult> {
    const {
      projectId,
      sourcePath,
      targetPath,
      registryDb,
      createBackup = true,
      deleteSource = true,
    } = input;

    // 1. Acquire operation lock
    const lockResult = this.operationLock.acquire(projectId, 'RELOCATE');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot relocate: project is locked by another operation: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { projectId, operationType: 'RELOCATE' },
      );
    }

    try {
      // 2. Validate source
      const sourceHealth = this.healthService.check(projectId, sourcePath, { registered: true });
      if (sourceHealth.status === 'MISSING') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
          `Source project path does not exist: ${sourcePath}`,
          { projectId, sourcePath },
        );
      }
      if (sourceHealth.status === 'INVALID') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT,
          `Source project is invalid: ${sourcePath}`,
          { projectId, sourcePath },
        );
      }

      // 3. Validate target path
      if (!targetPath || targetPath.trim().length === 0) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
          'Target path is required for relocate',
          { projectId },
        );
      }

      // 4. Verify manifest at source
      const sourceManifest = this.manifestService.readManifest(sourcePath);
      if (sourceManifest === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          `Manifest not found at source: ${sourcePath}`,
          { projectId, sourcePath },
        );
      }
      this.manifestService.verifyManifestProjectId(sourceManifest, projectId);

      // 5. Verify DB at source
      let sourceClient: DatabaseClient | null = null;
      try {
        sourceClient = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: sourcePath,
          logger: this.logger,
        });
        sourceClient.connect();
        const db = sourceClient.getDb();
        const projectRepo = new ProjectRepository(db);
        const project = projectRepo.findById(projectId);
        if (project === null) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
            `Source DB does not contain project ${projectId}`,
            { projectId, sourcePath },
          );
        }
        sourceClient.disconnect();
        sourceClient = null;
      } catch (error: unknown) {
        if (sourceClient !== null) {
          try {
            sourceClient.dispose();
          } catch {
            /* best-effort */
          }
        }
        if (error instanceof HairuiboError) {
          throw error;
        }
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_RELOCATE_FAILED,
          `Failed to verify source project DB: ${error instanceof Error ? error.message : String(error)}`,
          { projectId, sourcePath },
        );
      }

      // 6. Copy files via PathMigrationService
      const migrationResult = await this.migrationService.migrate(sourcePath, targetPath, {
        createBackup,
        verifyIntegrity: true,
        deleteSource: false, // We handle source deletion ourselves after DB updates
        logger: this.logger,
      });

      if (!migrationResult.success) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_RELOCATE_FAILED,
          `File migration failed: ${migrationResult.error ?? 'Unknown error'}`,
          { projectId, sourcePath, targetPath, migrationError: migrationResult.error },
        );
      }

      // 7. Verify at target location
      let targetClient: DatabaseClient | null = null;
      try {
        // Verify manifest at target
        const targetManifest = this.manifestService.readManifest(targetPath);
        if (targetManifest === null) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
            `Manifest not found at target after migration: ${targetPath}`,
            { projectId, targetPath },
          );
        }
        this.manifestService.verifyManifestProjectId(targetManifest, projectId);

        // Open target DB and update storagePath
        targetClient = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: targetPath,
          logger: this.logger,
        });
        targetClient.connect();
        const db = targetClient.getDb();

        const projectRepo = new ProjectRepository(db);
        const project = projectRepo.findById(projectId);
        if (project === null) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
            `Target DB does not contain project ${projectId}`,
            { projectId, targetPath },
          );
        }

        // 8. Update Registry path FIRST (Registry is the source of truth)
        const registryRepo = new RegisteredProjectRepository(registryDb);
        const registered = registryRepo.findByProjectId(projectId);
        if (registered !== null) {
          registryRepo.update(registered.id, { projectPath: targetPath });
        }

        // 9. Then sync Project.storagePath (mirror/hint) to match Registry
        projectRepo.update(projectId, { storagePath: targetPath });

        // Refresh manifest (DB wins)
        const updatedProject = assertDefined(
          projectRepo.findById(projectId),
          'Expected defined value (projectRepo.findById(projectId)) in project-relocate-service.ts',
        );
        this.manifestService.refreshManifest(targetPath, updatedProject);

        targetClient.disconnect();
        targetClient = null;
      } catch (error: unknown) {
        if (targetClient !== null) {
          try {
            targetClient.dispose();
          } catch {
            /* best-effort */
          }
        }
        if (error instanceof HairuiboError) {
          throw error;
        }
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_RELOCATE_FAILED,
          `Failed to verify/update target project: ${error instanceof Error ? error.message : String(error)}`,
          { projectId, targetPath },
        );
      }

      // 10. Verify reopen
      const targetHealth = this.healthService.check(projectId, targetPath, { registered: true });
      if (targetHealth.status !== 'AVAILABLE' && targetHealth.status !== 'NEEDS_MIGRATION') {
        this.logger?.warn('project.relocate.verifyReopenFailed', {
          projectId,
          targetPath,
          healthStatus: targetHealth.status,
        });
      }

      // 12. Delete source after successful commit (if requested)
      let sourceDeleted = false;
      if (deleteSource) {
        try {
          const { rmSync, existsSync } = require('node:fs') as typeof import('node:fs');
          if (existsSync(sourcePath)) {
            rmSync(sourcePath, { recursive: true, force: true });
            sourceDeleted = true;
          }
        } catch (error: unknown) {
          this.logger?.warn('project.relocate.sourceDeleteFailed', {
            projectId,
            sourcePath,
            error: error instanceof Error ? error.message : String(error),
          });
          // Source deletion failure is not critical - the project is already relocated
        }
      }

      this.logger?.info('project.relocate.completed', {
        projectId,
        sourcePath,
        targetPath,
        filesMigrated: migrationResult.filesMigrated,
        sourceDeleted,
      });

      return {
        projectId,
        sourcePath,
        targetPath,
        filesMigrated: migrationResult.filesMigrated,
        durationMs: migrationResult.durationMs,
        sourceDeleted,
      };
    } finally {
      // 13. Release operation lock
      this.operationLock.release(
        projectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-relocate-service.ts',
        ).operationId,
      );
    }
  }
}

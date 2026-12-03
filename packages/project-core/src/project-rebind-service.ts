/**
 * Project Rebind Service
 *
 * Handles rebinding a project to a new path when the user has manually
 * moved the project directory (e.g., via Explorer/external tool).
 *
 * Rebind does NOT copy files — it only updates the Registry path and
 * Project.storagePath to point to the new location.
 *
 * Flow:
 * 1. Current Registry projectId
 * 2. User selects new directory
 * 3. PathService validation
 * 4. Read manifest
 * 5. Open/read project.db safely
 * 6. Manifest projectId == DB projectId
 * 7. Both == RegisteredProject projectId
 * 8. Format/schema compatibility check
 * 9. Update Registry path
 * 10. Update Project.storagePath
 * 11. Verify reopen
 * 12. Commit
 *
 * UUID mismatch: MUST reject.
 */

import type Database from 'better-sqlite3';
import { DatabaseClient, DATABASE_SCOPES, RegisteredProjectRepository } from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

import { ProjectRepository } from './project-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectHealthService } from './project-health-service';
import { ProjectOperationLock } from './project-operation-lock';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Rebind Input ----

/** Input for rebinding a project to a new path */
export interface ProjectRebindInput {
  /** Project UUID (from Registry) */
  readonly projectId: string;
  /** New project root path (user-selected) */
  readonly newPath: string;
  /** Registry DB connection (for updating RegisteredProject) */
  readonly registryDb: Database.Database;
}

// ---- Rebind Result ----

/** Result of a successful project rebind */
export interface ProjectRebindResult {
  /** Project UUID */
  readonly projectId: string;
  /** Previous path */
  readonly previousPath: string;
  /** New path */
  readonly newPath: string;
  /** Whether the manifest was refreshed */
  readonly manifestRefreshed: boolean;
}

// ---- Project Rebind Service ----

/**
 * Project Rebind Service
 *
 * Updates project path references when a project directory
 * has been manually moved by the user.
 */
export class ProjectRebindService {
  private readonly manifestService: ProjectManifestService;
  private readonly healthService: ProjectHealthService;
  private readonly operationLock: ProjectOperationLock;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.manifestService = new ProjectManifestService(logger);
    this.healthService = new ProjectHealthService(logger);
    this.operationLock = new ProjectOperationLock(logger, true);
    this.logger = logger;
  }

  /**
   * Rebind a project to a new path.
   *
   * This is used when the user has manually moved the project directory
   * and the Registry path is now stale.
   *
   * @param input - Rebind input
   * @returns Rebind result
   * @throws HairuiboError if rebind fails
   */
  async rebind(input: ProjectRebindInput): Promise<ProjectRebindResult> {
    const { projectId, newPath, registryDb } = input;

    // 1. Acquire operation lock
    const lockResult = this.operationLock.acquire(projectId, 'REBIND_COMMIT');
    if (!lockResult.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot rebind: project is locked by another operation: ${lockResult.conflictingLock?.operationType ?? 'unknown'}`,
        { projectId, operationType: 'REBIND_COMMIT' },
      );
    }

    try {
      // 2. Get current Registry entry
      const registryRepo = new RegisteredProjectRepository(registryDb);
      const registered = registryRepo.findByProjectId(projectId);

      if (registered === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
          `Project not found in registry: ${projectId}`,
          { projectId },
        );
      }

      const previousPath = registered.projectPath;

      // 3. Validate new path
      if (!newPath || newPath.trim().length === 0) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
          'New path is required for rebind',
          { projectId },
        );
      }

      // 4. Run health check on new path
      const healthCheck = this.healthService.check(projectId, newPath, { registered: true });

      if (healthCheck.status === 'MISSING') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
          `New project path does not exist: ${newPath}`,
          { projectId, newPath },
        );
      }

      if (healthCheck.status === 'INVALID') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT,
          `Project at new path is invalid: ${newPath}`,
          { projectId, newPath, healthStatus: healthCheck.status },
        );
      }

      if (healthCheck.status === 'UNSUPPORTED_NEWER_VERSION') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_FORMAT_UNSUPPORTED,
          `Project at new path has unsupported format: ${newPath}`,
          { projectId, newPath, healthStatus: healthCheck.status },
        );
      }

      // 5. Read manifest and verify UUID
      const manifest = this.manifestService.readManifest(newPath);
      if (manifest === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MANIFEST_INVALID,
          `Manifest not found at new path: ${newPath}`,
          { projectId, newPath },
        );
      }

      // 6. Verify manifest projectId matches
      this.manifestService.verifyManifestProjectId(manifest, projectId);

      // 7. Open project.db and verify DB projectId matches
      let client: DatabaseClient | null = null;
      try {
        client = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: newPath,
          logger: this.logger,
        });
        client.connect();
        const db = client.getDb();

        const projectRepo = new ProjectRepository(db);
        const project = projectRepo.findById(projectId);

        if (project === null) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
            `Project DB does not contain project with ID ${projectId}`,
            { projectId, newPath },
          );
        }

        // 8. Update Registry path FIRST (Registry is the source of truth)
        // Registry.projectPath is the authoritative locator for the project
        registryRepo.update(registered.id, { projectPath: newPath });

        // 9. Then sync Project.storagePath (mirror/hint) to match Registry
        // This ensures Registry is always updated first, and storagePath follows
        projectRepo.update(projectId, { storagePath: newPath });

        // 10. Refresh manifest (DB wins)
        const updatedProject = assertDefined(
          projectRepo.findById(projectId),
          'Expected defined value (projectRepo.findById(projectId)) in project-rebind-service.ts',
        );
        this.manifestService.refreshManifest(newPath, updatedProject);

        // 11. Close DB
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
          PROJECT_ERROR_CODES.PROJECT_REBIND_FAILED,
          `Failed to verify/update project DB: ${error instanceof Error ? error.message : String(error)}`,
          { projectId, newPath },
        );
      }

      // 12. Verify reopen (health check)
      const verifyHealth = this.healthService.check(projectId, newPath, { registered: true });
      if (verifyHealth.status !== 'AVAILABLE' && verifyHealth.status !== 'NEEDS_MIGRATION') {
        this.logger?.warn('project.rebind.verifyReopenFailed', {
          projectId,
          newPath,
          healthStatus: verifyHealth.status,
        });
      }

      this.logger?.info('project.rebind.completed', {
        projectId,
        previousPath,
        newPath,
      });

      return {
        projectId,
        previousPath,
        newPath,
        manifestRefreshed: true,
      };
    } finally {
      // Release operation lock
      this.operationLock.release(
        projectId,
        assertDefined(
          lockResult.lockEntry,
          'Expected defined value (lockResult.lockEntry) in project-rebind-service.ts',
        ).operationId,
      );
    }
  }
}

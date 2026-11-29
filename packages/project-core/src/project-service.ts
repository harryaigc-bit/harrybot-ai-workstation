/**
 * Project Service
 *
 * Core service for Project lifecycle operations.
 * Orchestrates Repository, Manifest, PathResolver, Health, and Lock.
 *
 * STEP 12: Project Create
 * STEP 15: Rename / Archive / Unarchive
 * STEP 16: Delete Local Project
 *
 * Create flow (transaction-like staged operation):
 * 1. validate input
 * 2. generate Project UUID
 * 3. resolve safe destination
 * 4. collision check
 * 5. create staging directory
 * 6. create project.db
 * 7. run Project Scope migrations
 * 8. insert Project
 * 9. create ProjectAISettings
 * 10. create base dirs
 * 11. write project.manifest.json
 * 12. verify DB + manifest
 * 13. commit staging to final root
 * 14. register RegisteredProject in AppRegistry
 * 15. update lastOpenedAt / recent metadata
 * 16. return ProjectSummary / Open result
 *
 * Failure:
 * - staging cleanup
 * - Registry rollback
 * - no half-created final project
 * - no Registry dangling path
 * - no other Project changed
 * - unified HairuiboError
 */

import { existsSync, rmSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { ProjectType, ProjectAIRoutingMode } from '@hairuibo/shared-types';

import { ProjectRepository, type Project, type CreateProjectInput } from './project-repository';
import {
  ProjectAISettingsRepository,
  type CreateProjectAISettingsInput,
} from './project-ai-settings-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectPathResolver } from './project-path-resolver';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Create Input ----

/** Input for creating a new project */
export interface ProjectCreateInput {
  /** Project display name (required) */
  readonly name: string;
  /** Project type (required) */
  readonly type: ProjectType | string;
  /** Project description (optional) */
  readonly description?: string;
  /** Parent directory where the project folder will be created (required) */
  readonly storageParent: string;
  /** Aspect ratio (e.g., '16:9') */
  readonly aspectRatio?: string;
  /** Resolution width in pixels */
  readonly resolutionWidth?: number;
  /** Resolution height in pixels */
  readonly resolutionHeight?: number;
  /** Target duration in seconds */
  readonly targetDurationSec?: number;
  /** Target number of episodes */
  readonly targetEpisodeCount?: number;
  /** Initial AI settings (optional) */
  readonly initialAISettings?: ProjectCreateAISettings;
}

/** Initial AI settings for project creation */
export interface ProjectCreateAISettings {
  readonly defaultTextModelProfileId?: string;
  readonly defaultImageModelProfileId?: string;
  readonly defaultVideoModelProfileId?: string;
  readonly defaultVisionModelProfileId?: string;
  readonly defaultAudioModelProfileId?: string;
  readonly routingMode?: ProjectAIRoutingMode | string;
}

// ---- Create Result ----

/** Result of a successful project creation */
export interface ProjectCreateResult {
  /** The created Project entity */
  readonly project: Project;
  /** The project root path */
  readonly projectRoot: string;
  /** The project database path */
  readonly projectDbPath: string;
  /** The created manifest */
  readonly manifest: import('@hairuibo/shared-types').ProjectManifest;
}

// ---- Delete Result ----

/** Result of a successful project deletion */
export interface ProjectDeleteResult {
  /** The deleted project UUID */
  readonly projectId: string;
  /** The deleted project root path */
  readonly projectRoot: string;
  /** Operation ID for audit trail */
  readonly operationId: string;
  /** Whether the Registry entry was also removed */
  readonly registryRemoved: boolean;
  /** Whether physical file deletion succeeded (quarantine cleanup) */
  readonly physicalDeleteSucceeded: boolean;
  /** Quarantine path if physical delete failed (for manual cleanup) */
  readonly quarantinePath?: string;
}

// ---- Project Service ----

/**
 * Project Service
 *
 * Orchestrates all project lifecycle operations.
 * Uses Repository for data access, Manifest for identification,
 * PathResolver for directory structure, and OperationLock for concurrency.
 */
export class ProjectService {
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.logger = logger;
  }

  /**
   * Create a new project.
   *
   * This is a staged, transaction-like operation:
   * - Creates project in a staging directory first
   * - Verifies DB + manifest before committing
   * - Cleans up staging on failure
   *
   * @param input - Project creation input
   * @returns The created project result
   * @throws HairuiboError on any failure (with cleanup)
   */
  async create(input: ProjectCreateInput): Promise<ProjectCreateResult> {
    // 1. Validate input
    this.validateCreateInput(input);

    // 2. Generate Project UUID
    const projectId = randomUUID();

    // 3. Resolve safe destination
    const projectRoot = this.pathResolver.resolveProjectRoot(input.storageParent, projectId);

    // 4. Collision check
    if (existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
        `Project directory already exists: ${projectRoot}`,
        { projectRoot, projectId },
      );
    }

    // 5. Create staging directory
    const stagingRoot = `${projectRoot}.staging`;
    try {
      this.pathResolver.ensureProjectDirectories(stagingRoot);
    } catch (error: unknown) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        `Failed to create staging directory: ${error instanceof Error ? error.message : String(error)}`,
        { stagingRoot, projectId },
      );
    }

    let project: Project | null;
    let client: DatabaseClient | null = null;

    try {
      // 6. Create project.db via DatabaseClient
      client = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingRoot,
        logger: this.logger,
      });
      client.connect();
      const db = client.getDb();

      // 7. Run Project Scope migrations
      const migrationRunner = new MigrationRunner({ logger: this.logger });
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      const migrationResult = migrationRunner.run(db, migrations);

      if (migrationResult.errors.length > 0) {
        const firstError = migrationResult.errors[0];
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
          `Migration failed: ${firstError?.message ?? 'Unknown migration error'}`,
          { projectId, migrationErrors: migrationResult.errors },
        );
      }

      // 8. Insert Project
      const projectRepo = new ProjectRepository(db);
      const createInput: CreateProjectInput = {
        name: input.name,
        type: input.type,
        description: input.description,
        storagePath: projectRoot, // Will be the final root after commit
        aspectRatio: input.aspectRatio,
        resolutionWidth: input.resolutionWidth,
        resolutionHeight: input.resolutionHeight,
        targetDurationSec: input.targetDurationSec,
        targetEpisodeCount: input.targetEpisodeCount,
      };

      project = projectRepo.create(createInput);

      // 9. Create ProjectAISettings
      const aiSettingsRepo = new ProjectAISettingsRepository(db);
      const aiSettingsInput: CreateProjectAISettingsInput = {
        projectId: project.id,
        ...(input.initialAISettings?.defaultTextModelProfileId
          ? { defaultTextModelProfileId: input.initialAISettings.defaultTextModelProfileId }
          : {}),
        ...(input.initialAISettings?.defaultImageModelProfileId
          ? { defaultImageModelProfileId: input.initialAISettings.defaultImageModelProfileId }
          : {}),
        ...(input.initialAISettings?.defaultVideoModelProfileId
          ? { defaultVideoModelProfileId: input.initialAISettings.defaultVideoModelProfileId }
          : {}),
        ...(input.initialAISettings?.defaultVisionModelProfileId
          ? { defaultVisionModelProfileId: input.initialAISettings.defaultVisionModelProfileId }
          : {}),
        ...(input.initialAISettings?.defaultAudioModelProfileId
          ? { defaultAudioModelProfileId: input.initialAISettings.defaultAudioModelProfileId }
          : {}),
        ...(input.initialAISettings?.routingMode
          ? { routingMode: input.initialAISettings.routingMode }
          : {}),
      };
      aiSettingsRepo.create(aiSettingsInput);

      // 10. Base dirs already created in step 5

      // 11. Write project.manifest.json
      const manifest = this.manifestService.createManifestFromProject(project);
      this.manifestService.writeManifest(stagingRoot, manifest);

      // 12. Verify DB + manifest
      const verifyProject = projectRepo.findById(project.id);
      if (verifyProject === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
          'Created project not found in DB after insert',
          { projectId },
        );
      }

      const verifyManifest = this.manifestService.readManifest(stagingRoot);
      if (verifyManifest === null || verifyManifest.projectId !== project.id) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
          'Manifest verification failed after write',
          { projectId },
        );
      }

      // Close DB before renaming
      client.disconnect();
      client = null;

      // 13. Commit staging to final root
      try {
        renameSync(stagingRoot, projectRoot);
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
          `Failed to commit staging directory to final root: ${error instanceof Error ? error.message : String(error)}`,
          { stagingRoot, projectRoot, projectId },
        );
      }

      // 14-15. Registry registration will be handled by the caller
      // (ProjectService doesn't directly access AppRegistry)

      this.logger?.info('project.create.completed', {
        projectId: project.id,
        projectRoot,
      });

      return {
        project,
        projectRoot,
        projectDbPath: this.pathResolver.getProjectDbPath(projectRoot),
        manifest: verifyManifest,
      };
    } catch (error: unknown) {
      // Cleanup on failure
      this.logger?.error('project.create.failed', {
        projectId,
        projectRoot,
        error: error instanceof Error ? error.message : String(error),
      });

      // Close DB client if still open
      if (client !== null) {
        try {
          client.disconnect();
        } catch {
          // Best-effort cleanup
        }
      }

      // Clean up staging directory
      try {
        if (existsSync(stagingRoot)) {
          rmSync(stagingRoot, { recursive: true, force: true });
        }
      } catch {
        // Best-effort cleanup
      }

      // Also clean up final root if it was somehow created
      try {
        if (existsSync(projectRoot)) {
          rmSync(projectRoot, { recursive: true, force: true });
        }
      } catch {
        // Best-effort cleanup
      }

      // Re-throw HairuiboError or wrap unknown errors
      if (error instanceof HairuiboError) {
        throw error;
      }

      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        `Failed to create project: ${error instanceof Error ? error.message : String(error)}`,
        { projectId, projectRoot },
      );
    }
  }

  // ---- Rename ----

  /**
   * Rename a project (name only, does NOT change path or UUID).
   *
   * Updates:
   * - Project.name in project.db
   * - updatedAt
   * - manifest cache (refreshed from DB)
   * - RegisteredProject display cache (if applicable, handled by caller)
   *
   * Does NOT modify:
   * - Project UUID
   * - Project Root / path
   * - Other entity IDs
   */
  rename(projectId: string, newName: string, db: Database.Database, projectRoot: string): Project {
    if (!newName || newName.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_RENAME_FAILED,
        'Project name cannot be empty',
        { projectId },
      );
    }

    const repo = new ProjectRepository(db);
    const project = repo.findById(projectId);

    if (project === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }

    // Update name in DB
    const updated = repo.update(projectId, { name: newName.trim() });

    // Refresh manifest (DB wins)
    this.manifestService.refreshManifest(projectRoot, updated);

    this.logger?.info('project.rename', {
      projectId,
      oldName: project.name,
      newName: updated.name,
    });

    return updated;
  }

  // ---- Archive / Unarchive ----

  /**
   * Archive a project.
   * Sets archivedAt, keeps files, keeps Registry, keeps backups.
   */
  archive(projectId: string, db: Database.Database): Project {
    const repo = new ProjectRepository(db);
    const project = repo.findById(projectId);

    if (project === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }

    if (project.archivedAt !== null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ARCHIVE_FAILED,
        `Project is already archived: ${projectId}`,
        { projectId, archivedAt: project.archivedAt },
      );
    }

    repo.archive(projectId);
    const updated = assertDefined(
      repo.findById(projectId),
      'Expected defined value (repo.findById(projectId)) in project-service.ts',
    );

    this.logger?.info('project.archive', { projectId });

    return updated;
  }

  /**
   * Unarchive a project.
   * Clears archivedAt.
   */
  unarchive(projectId: string, db: Database.Database): Project {
    const repo = new ProjectRepository(db);
    const project = repo.findById(projectId);

    if (project === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }

    if (project.archivedAt === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ARCHIVE_FAILED,
        `Project is not archived: ${projectId}`,
        { projectId },
      );
    }

    repo.unarchive(projectId);
    const updated = assertDefined(
      repo.findById(projectId),
      'Expected defined value (repo.findById(projectId)) in project-service.ts',
    );

    this.logger?.info('project.unarchive', { projectId });

    return updated;
  }

  // ---- Delete Local Project ----

  /**
   * Delete a local project and all its files.
   *
   * HIGH RISK operation. Safety requirements:
   * 1. Must have explicit Project UUID
   * 2. Must verify manifest UUID matches
   * 3. Must verify project.db UUID matches
   * 4. Both must match requested projectId
   * 5. Root must pass path safety checks
   * 6. Root cannot be: drive root, BackupRoot, Global DB root, AppRegistry root
   * 7. Release the verified connection before quarantine; caller closes other handles/session
   * 8. Delete operation logged with operationId
   * 9. Transaction-like: quarantine rename → Registry delete → quarantine cleanup
   * 10. Registry failure → quarantine rollback (rename back)
   * 11. Physical delete failure → explicit warning/error, no silent success
   *
   * @param projectId - Project UUID (must be verified)
   * @param projectRoot - Absolute path to project root
   * @param db - Project database connection (for UUID verification)
   * @param options - Delete options
   * @returns Delete result with operationId for audit trail
   */
  deleteLocalProject(
    projectId: string,
    projectRoot: string,
    db: Database.Database,
    options?: {
      /** Whether to also remove Registry entry (default: true) */
      readonly removeRegistry?: boolean;
      /** Registry DB connection (required if removeRegistry is true) */
      readonly registryDb?: Database.Database;
    },
  ): ProjectDeleteResult {
    const operationId = `delete-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    const removeRegistry = options?.removeRegistry ?? true;

    // 1. Validate projectId is not empty
    if (!projectId || projectId.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        'Project ID is required for delete operation',
        { operationId },
      );
    }

    // 2. Verify project exists in DB
    const repo = new ProjectRepository(db);
    const project = repo.findById(projectId);
    if (project === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found in database: ${projectId}`,
        { projectId, operationId },
      );
    }

    // 3. Verify project.storagePath matches projectRoot
    if (project.storagePath !== projectRoot) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Project storage path mismatch: DB has "${project.storagePath}" but requested "${projectRoot}"`,
        { projectId, dbStoragePath: project.storagePath, requestedRoot: projectRoot, operationId },
      );
    }

    // 4. Verify manifest UUID matches
    const manifest = this.manifestService.readManifest(projectRoot);
    if (manifest !== null) {
      this.manifestService.verifyManifestProjectId(manifest, projectId);
    } else {
      // Manifest missing is acceptable for delete (project may be in bad state)
      // But we still have DB UUID verification from step 2
      this.logger?.warn('project.delete.manifestMissing', { projectId, projectRoot, operationId });
    }

    // 5. Path safety checks
    this.validateDeletePathSafety(projectRoot, projectId, operationId);

    // 6. Quarantine rename: atomically move project root to quarantine directory
    //    This ensures files are "hidden" from normal operations even if Registry delete fails
    const pathModule = require('node:path') as typeof import('node:path');
    const quarantineName = `.hairuibo-delete-${projectId.slice(0, 8)}-${operationId}`;
    const parentDir = pathModule.dirname(projectRoot);
    const quarantinePath = pathModule.join(parentDir, quarantineName);

    // Verify project root exists before rename
    if (!existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
        `Project root does not exist: ${projectRoot}`,
        { projectId, projectRoot, operationId },
      );
    }

    // Verify quarantine path doesn't already exist
    if (existsSync(quarantinePath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Quarantine directory already exists: ${quarantinePath}`,
        { projectId, quarantinePath, operationId },
      );
    }

    try {
      // Windows cannot rename a directory containing an open SQLite file.
      // All identity and path checks above complete before releasing this handle.
      if (db.open) db.close();
      renameSync(projectRoot, quarantinePath);
      this.logger?.info('project.delete.quarantined', {
        projectId,
        projectRoot,
        quarantinePath,
        operationId,
      });
    } catch (error: unknown) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Failed to quarantine project directory: ${error instanceof Error ? error.message : String(error)}`,
        { projectId, projectRoot, quarantinePath, operationId },
      );
    }

    // 7. Verify quarantine rename succeeded
    if (!existsSync(quarantinePath)) {
      // Quarantine doesn't exist — this should not happen after successful rename
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Quarantine directory not found after rename: ${quarantinePath}`,
        { projectId, quarantinePath, operationId },
      );
    }

    // 8. Remove/soft-delete Registry entry
    let registryRemoved = false;
    if (removeRegistry && options?.registryDb) {
      try {
        const registryRepo = new RegisteredProjectRepository(options.registryDb);
        const registered = registryRepo.findByProjectId(projectId);
        if (registered !== null) {
          registryRepo.softDelete(registered.id);
          registryRemoved = true;
          this.logger?.info('project.delete.registryRemoved', { projectId, operationId });
        }
      } catch (registryError: unknown) {
        // 9. Registry failure → quarantine rollback (rename back to original)
        this.logger?.error('project.delete.registryRemoveFailed', {
          projectId,
          operationId,
          error: registryError instanceof Error ? registryError.message : String(registryError),
        });

        // Attempt rollback: rename quarantine back to original project root
        try {
          renameSync(quarantinePath, projectRoot);
          this.logger?.info('project.delete.quarantineRollback', {
            projectId,
            quarantinePath,
            projectRoot,
            operationId,
          });
        } catch (rollbackError: unknown) {
          // Rollback failed — critical state, both paths may be in limbo
          this.logger?.error('project.delete.quarantineRollbackFailed', {
            projectId,
            quarantinePath,
            projectRoot,
            operationId,
            rollbackError:
              rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
          });
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
            `Registry removal failed and quarantine rollback also failed. Project may be in inconsistent state. ` +
              `Quarantine: ${quarantinePath}, Original: ${projectRoot}`,
            {
              projectId,
              quarantinePath,
              projectRoot,
              operationId,
              registryError:
                registryError instanceof Error ? registryError.message : String(registryError),
              rollbackError:
                rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
            },
          );
        }

        // Rollback succeeded — throw original Registry error
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
          `Registry removal failed, project restored from quarantine: ${registryError instanceof Error ? registryError.message : String(registryError)}`,
          { projectId, projectRoot, operationId },
        );
      }
    }

    // 10. Registry success → delete quarantine directory
    let physicalDeleteSucceeded = true;
    try {
      if (existsSync(quarantinePath)) {
        rmSync(quarantinePath, { recursive: true, force: true });
      }
    } catch (error: unknown) {
      // 11. Physical delete failure → explicit warning/error
      // Project is logically deleted (Registry removed, files quarantined)
      // but physical files remain in quarantine directory
      physicalDeleteSucceeded = false;
      this.logger?.warn('project.delete.quarantineCleanupFailed', {
        projectId,
        quarantinePath,
        operationId,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    this.logger?.info('project.delete.completed', {
      projectId,
      projectRoot,
      quarantinePath,
      operationId,
      registryRemoved,
      physicalDeleteSucceeded,
    });

    return {
      projectId,
      projectRoot,
      operationId,
      registryRemoved,
      physicalDeleteSucceeded,
      quarantinePath: physicalDeleteSucceeded ? undefined : quarantinePath,
    };
  }

  // ---- Validation ----

  /** Validate project creation input */
  private validateCreateInput(input: ProjectCreateInput): void {
    if (!input.name || input.name.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        'Project name is required',
      );
    }

    if (!input.type || input.type.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        'Project type is required',
      );
    }

    if (!input.storageParent || input.storageParent.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
        'Storage parent directory is required',
      );
    }
  }

  /** Validate path safety for delete operation */
  private validateDeletePathSafety(
    projectRoot: string,
    projectId: string,
    operationId: string,
  ): void {
    const path = require('node:path') as typeof import('node:path');

    // Must be absolute path
    if (!path.isAbsolute(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        `Project root must be an absolute path: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }

    // Cannot be drive root (e.g., C:\, /)
    const normalized = path.normalize(projectRoot);
    const root = path.parse(normalized).root;
    if (normalized === root || normalized === path.join(root, 'Users') || normalized.length <= 3) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Cannot delete project at drive root or system directory: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }

    // Cannot contain critical system paths
    const forbiddenPatterns = [
      /[/\\]Windows[/\\]/i,
      /[/\\]Program Files[/\\]/i,
      /[/\\]Program Files \(x86\)[/\\]/i,
      /[/\\]AppData[/\\]/i,
      /[/\\]system32[/\\]/i,
    ];
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(normalized)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
          `Cannot delete project in system directory: ${projectRoot}`,
          { projectRoot, projectId, operationId },
        );
      }
    }

    // Must be an existing directory
    if (!existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
        `Project root does not exist: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }
  }
}

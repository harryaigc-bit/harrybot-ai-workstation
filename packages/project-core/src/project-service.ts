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
export interface ProjectCreateInput {
  readonly name: string;
  readonly type: ProjectType | string;
  readonly description?: string;
  readonly storageParent: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
  readonly initialAISettings?: ProjectCreateAISettings;
}
export interface ProjectCreateAISettings {
  readonly defaultTextModelProfileId?: string;
  readonly defaultImageModelProfileId?: string;
  readonly defaultVideoModelProfileId?: string;
  readonly defaultVisionModelProfileId?: string;
  readonly defaultAudioModelProfileId?: string;
  readonly routingMode?: ProjectAIRoutingMode | string;
}
export interface ProjectCreateResult {
  readonly project: Project;
  readonly projectRoot: string;
  readonly projectDbPath: string;
  readonly manifest: import('@hairuibo/shared-types').ProjectManifest;
}
export interface ProjectDeleteResult {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly operationId: string;
  readonly registryRemoved: boolean;
  readonly physicalDeleteSucceeded: boolean;
  readonly quarantinePath?: string;
}
export class ProjectService {
  private readonly manifestService: ProjectManifestService;
  private readonly pathResolver: ProjectPathResolver;
  private readonly logger?: ILogger;
  constructor(logger?: ILogger) {
    this.manifestService = new ProjectManifestService(logger);
    this.pathResolver = new ProjectPathResolver(logger);
    this.logger = logger;
  }
  async create(input: ProjectCreateInput): Promise<ProjectCreateResult> {
    this.validateCreateInput(input);
    const projectId = randomUUID();
    const projectRoot = this.pathResolver.resolveProjectRoot(input.storageParent, projectId);
    if (existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
        `Project directory already exists: ${projectRoot}`,
        { projectRoot, projectId },
      );
    }
    const stagingRoot = `${projectRoot}.staging-${randomUUID()}`;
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
      client = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingRoot,
        logger: this.logger,
      });
      client.connect();
      const db = client.getDb();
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
      const manifest = this.manifestService.createManifestFromProject(project);
      this.manifestService.writeManifest(stagingRoot, manifest);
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
      client.disconnect();
      client = null;
      try {
        renameSync(stagingRoot, projectRoot);
      } catch (error: unknown) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_CREATE_FAILED,
          `Failed to commit staging directory to final root: ${error instanceof Error ? error.message : String(error)}`,
          { stagingRoot, projectRoot, projectId },
        );
      }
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
      this.logger?.error('project.create.failed', {
        projectId,
        projectRoot,
        error: error instanceof Error ? error.message : String(error),
      });
      if (client !== null) {
        try {
          client.disconnect();
        } catch {
          // Best-effort cleanup
        }
      }
      try {
        if (existsSync(stagingRoot)) {
          rmSync(stagingRoot, { recursive: true, force: true });
        }
      } catch {
        // Best-effort cleanup
      }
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
    const updated = repo.update(projectId, { name: newName.trim() });
    this.manifestService.refreshManifest(projectRoot, updated);
    this.logger?.info('project.rename', {
      projectId,
      oldName: project.name,
      newName: updated.name,
    });
    return updated;
  }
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
  deleteLocalProject(
    projectId: string,
    projectRoot: string,
    db: Database.Database,
    options?: {
      readonly beforeQuarantine?: () => void;
      readonly removeRegistry?: boolean;
      readonly registryDb?: Database.Database;
    },
  ): ProjectDeleteResult {
    const operationId = `delete-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    const removeRegistry = options?.removeRegistry ?? true;
    if (!projectId || projectId.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        'Project ID is required for delete operation',
        { operationId },
      );
    }
    const repo = new ProjectRepository(db);
    const project = repo.findById(projectId);
    if (project === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
        `Project not found in database: ${projectId}`,
        { projectId, operationId },
      );
    }
    if (project.storagePath !== projectRoot) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Project storage path mismatch: DB has "${project.storagePath}" but requested "${projectRoot}"`,
        { projectId, dbStoragePath: project.storagePath, requestedRoot: projectRoot, operationId },
      );
    }
    const manifest = this.manifestService.readManifest(projectRoot);
    if (manifest !== null) {
      this.manifestService.verifyManifestProjectId(manifest, projectId);
    } else {
      this.logger?.warn('project.delete.manifestMissing', { projectId, projectRoot, operationId });
    }
    this.validateDeletePathSafety(projectRoot, projectId, operationId);
    const pathModule = require('node:path') as typeof import('node:path');
    const quarantineName = `.hairuibo-delete-${projectId.slice(0, 8)}-${operationId}`;
    const parentDir = pathModule.dirname(projectRoot);
    const quarantinePath = pathModule.join(parentDir, quarantineName);
    if (!existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
        `Project root does not exist: ${projectRoot}`,
        { projectId, projectRoot, operationId },
      );
    }
    if (existsSync(quarantinePath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Quarantine directory already exists: ${quarantinePath}`,
        { projectId, quarantinePath, operationId },
      );
    }
    try {
      options?.beforeQuarantine?.();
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
    if (!existsSync(quarantinePath)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Quarantine directory not found after rename: ${quarantinePath}`,
        { projectId, quarantinePath, operationId },
      );
    }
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
        this.logger?.error('project.delete.registryRemoveFailed', {
          projectId,
          operationId,
          error: registryError instanceof Error ? registryError.message : String(registryError),
        });
        try {
          renameSync(quarantinePath, projectRoot);
          this.logger?.info('project.delete.quarantineRollback', {
            projectId,
            quarantinePath,
            projectRoot,
            operationId,
          });
        } catch (rollbackError: unknown) {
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
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
          `Registry removal failed, project restored from quarantine: ${registryError instanceof Error ? registryError.message : String(registryError)}`,
          { projectId, projectRoot, operationId },
        );
      }
    }
    let physicalDeleteSucceeded = true;
    try {
      if (existsSync(quarantinePath)) {
        rmSync(quarantinePath, { recursive: true, force: true });
      }
    } catch (error: unknown) {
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
  private validateDeletePathSafety(
    projectRoot: string,
    projectId: string,
    operationId: string,
  ): void {
    const path = require('node:path') as typeof import('node:path');
    if (!path.isAbsolute(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        `Project root must be an absolute path: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }
    const normalized = path.normalize(projectRoot);
    const root = path.parse(normalized).root;
    if (normalized === root || normalized === path.join(root, 'Users') || normalized.length <= 3) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_DELETE_FAILED,
        `Cannot delete project at drive root or system directory: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }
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
    if (!existsSync(projectRoot)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
        `Project root does not exist: ${projectRoot}`,
        { projectRoot, projectId, operationId },
      );
    }
  }
}

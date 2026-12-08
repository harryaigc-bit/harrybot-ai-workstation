import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  ensurePerformanceIndexes,
  getMigrationsForScope,
} from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { ProjectRepository, type Project } from './project-repository';
import {
  ProjectAISettingsRepository,
  type ProjectAISettings,
} from './project-ai-settings-repository';
import { ProjectPathResolver } from './project-path-resolver';
import { ProjectHealthService, type ProjectHealthCheckResult } from './project-health-service';
import { ProjectOperationLock } from './project-operation-lock';
import { CurrentProjectContext, ProjectSessionState } from './current-project-context';
export interface ProjectOpenInput {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly readOnly?: boolean;
  readonly skipHealthCheck?: boolean;
  readonly autoMigrate?: boolean;
}
export interface ProjectOpenResult {
  readonly context: CurrentProjectContext;
  readonly project: Project;
  readonly aiSettings: ProjectAISettings | null;
  readonly healthCheck: ProjectHealthCheckResult | null;
}
export class ProjectSessionService {
  private readonly sessionState: ProjectSessionState;
  private readonly pathResolver: ProjectPathResolver;
  private readonly healthService: ProjectHealthService;
  private readonly operationLock: ProjectOperationLock;
  private readonly logger?: ILogger;
  private opening = false;
  constructor(logger?: ILogger) {
    this.sessionState = new ProjectSessionState();
    this.pathResolver = new ProjectPathResolver(logger);
    this.healthService = new ProjectHealthService(logger);
    this.operationLock = new ProjectOperationLock(logger, true);
    this.logger = logger;
  }
  async open(input: ProjectOpenInput): Promise<ProjectOpenResult> {
    this.validateOpenInput(input);
    if (this.opening) throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED, '项目正在打开。');
    const lock = this.operationLock.acquire(input.projectId, 'MIGRATION');
    if (!lock.acquired || !lock.lockEntry) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED, '项目正在执行其他操作。');
    }
    this.opening = true;
    try {
      return await this.openLocked(input);
    } finally {
      this.opening = false;
      this.operationLock.release(input.projectId, lock.lockEntry.operationId);
    }
  }
  private async openLocked(input: ProjectOpenInput): Promise<ProjectOpenResult> {
    if (this.sessionState.isOpen) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ALREADY_OPEN,
        `A project is already open: ${this.sessionState.context?.projectId}. Close it first or use switch().`,
        {
          currentProjectId: this.sessionState.context?.projectId,
          requestedProjectId: input.projectId,
        },
      );
    }
    const { projectId, projectRoot, readOnly = false } = input;
    let healthCheck: ProjectHealthCheckResult | null = null;
    if (!input.skipHealthCheck) {
      healthCheck = this.healthService.check(projectId, projectRoot);
      if (healthCheck.status === 'MISSING') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
          `Project path is missing: ${projectRoot}`,
          { projectId, projectRoot, healthStatus: healthCheck.status },
        );
      }
      if (healthCheck.status === 'INACCESSIBLE') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
          `Project path is inaccessible: ${projectRoot}`,
          { projectId, projectRoot, healthStatus: healthCheck.status },
        );
      }
      if (healthCheck.status === 'INVALID') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT,
          `Project is invalid: ${projectRoot}`,
          { projectId, projectRoot, healthStatus: healthCheck.status },
        );
      }
      if (healthCheck.status === 'UNSUPPORTED_NEWER_VERSION') {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_FORMAT_UNSUPPORTED,
          `Project format is newer than supported: ${projectRoot}`,
          { projectId, projectRoot, healthStatus: healthCheck.status },
        );
      }
      if (healthCheck.status === 'NEEDS_MIGRATION') {
        const shouldMigrate = input.autoMigrate !== false;
        if (!shouldMigrate) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_MIGRATION_REQUIRED,
            `Project requires migration: ${projectRoot}`,
            { projectId, projectRoot, healthStatus: healthCheck.status },
          );
        }
        // Migration will be handled after DB open
      }
    }
    let dbClient: DatabaseClient | null = null;
    try {
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      dbClient = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: projectRoot,
        logger: this.logger,
        readonly: true,
      });
      dbClient.connect();
      const probe = dbClient.getDb();
      const hasLedger =
        probe
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'")
          .get() !== undefined;
      const applied = hasLedger
        ? (probe.prepare('SELECT id FROM _migrations').all() as Array<{ id: string }>)
        : [];
      const knownIds = new Set(migrations.map((m) => m.id));
      const unknown = applied.filter((m) => !knownIds.has(m.id));
      if (unknown.length > 0) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_FORMAT_UNSUPPORTED,
          'Project database contains unsupported migrations',
          { projectId, migrationIds: unknown.map((m) => m.id) },
        );
      }
      const appliedIds = new Set(applied.map((m) => m.id));
      const needsMigration =
        healthCheck?.status === 'NEEDS_MIGRATION' || migrations.some((m) => !appliedIds.has(m.id));
      if (needsMigration && (readOnly || input.autoMigrate === false)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_MIGRATION_REQUIRED,
          'Project database requires migration before opening',
          { projectId, projectRoot, readOnly },
        );
      }
      if (healthCheck !== null && needsMigration) {
        healthCheck = {
          ...healthCheck,
          status: 'NEEDS_MIGRATION',
          migrationRequired: true,
          schemaSupported: false,
        };
      }
      if (!readOnly) {
        dbClient.dispose();
        dbClient = new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: projectRoot,
          logger: this.logger,
        });
        dbClient.connect();
      }
      const db = dbClient.getDb();
      if (needsMigration) {
        const migrationRunner = new MigrationRunner({ logger: this.logger });
        db.transaction(() => {
          const migrationResult = migrationRunner.run(db, migrations);
          if (migrationResult.errors.length > 0) {
            const firstError = migrationResult.errors[0];
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
              `Migration failed during project open: ${firstError?.message ?? 'Unknown error'}`,
              { projectId, migrationErrors: migrationResult.errors },
            );
          }
        })();
      }
      if (!readOnly) ensurePerformanceIndexes(db);
      const projectRepo = new ProjectRepository(db);
      const project = projectRepo.findById(projectId);
      if (project === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
          `Project not found in database: ${projectId}`,
          { projectId, projectRoot },
        );
      }
      const aiSettingsRepo = new ProjectAISettingsRepository(db);
      const aiSettings = aiSettingsRepo.getByProjectId(projectId);
      if (aiSettings !== null) {
        this.logger?.debug('project.open.aiSettingsLoaded', {
          projectId,
          hasTextModel: aiSettings.defaultTextModelProfileId !== null,
          hasImageModel: aiSettings.defaultImageModelProfileId !== null,
        });
      }
      if (!readOnly) projectRepo.update(projectId, { lastOpenedAt: new Date().toISOString() });
      const sessionId = `session-${randomUUID()}`;
      const context: CurrentProjectContext = {
        projectId,
        projectRoot,
        projectDbPath: this.pathResolver.getProjectDbPath(projectRoot),
        openedAt: new Date().toISOString(),
        projectFormatVersion: project.projectFormatVersion,
        sessionId,
        readOnly,
      };
      this.sessionState.establish(context, dbClient);
      this.logger?.info('project.open.completed', {
        projectId,
        projectRoot,
        sessionId,
      });
      return {
        context,
        project,
        aiSettings,
        healthCheck,
      };
    } catch (error: unknown) {
      this.logger?.error('project.open.failed', {
        projectId,
        projectRoot,
        error: error instanceof Error ? error.message : String(error),
      });
      if (dbClient !== null) {
        try {
          dbClient.dispose();
        } catch {
          // Best-effort cleanup
        }
      }
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
        `Failed to open project: ${error instanceof Error ? error.message : String(error)}`,
        { projectId, projectRoot },
      );
    }
  }
  async close(): Promise<void> {
    const context = this.sessionState.context;
    if (context === null) {
      this.logger?.warn('project.close.noSession', { message: 'No project session is open' });
      return;
    }
    const { projectId } = context;
    if (this.operationLock.isLocked(projectId)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot close project: operation in progress for ${projectId}`,
        { projectId, activeLock: this.operationLock.getActiveLock(projectId) },
      );
    }
    try {
      const dbClient = this.sessionState.dbClient;
      if (dbClient !== null) {
        dbClient.dispose();
      }
      this.sessionState.clear();
      this.logger?.info('project.close.completed', { projectId });
    } catch (error: unknown) {
      this.logger?.error('project.close.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof HairuiboError) {
        throw error;
      }
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
        `Failed to close project: ${error instanceof Error ? error.message : String(error)}`,
        { projectId },
      );
    }
  }
  async switch(input: ProjectOpenInput): Promise<ProjectOpenResult> {
    const currentProjectId = this.sessionState.context?.projectId;
    if (currentProjectId !== undefined) {
      this.logger?.info('project.switch.closingCurrent', {
        fromProjectId: currentProjectId,
        toProjectId: input.projectId,
      });
      await this.close();
    }
    return this.open(input);
  }
  getCurrentContext(): CurrentProjectContext | null {
    return this.sessionState.context;
  }
  isOpen(): boolean {
    return this.sessionState.isOpen;
  }
  getCurrentProjectId(): string | null {
    return this.sessionState.context?.projectId ?? null;
  }
  getDb(): Database.Database {
    return this.sessionState.getDb();
  }
  getSessionState(): ProjectSessionState {
    return this.sessionState;
  }
  private validateOpenInput(input: ProjectOpenInput): void {
    if (!input.projectId || input.projectId.trim().length === 0) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED, 'Project ID is required');
    }
    if (!input.projectRoot || input.projectRoot.trim().length === 0) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
        'Project root path is required',
      );
    }
  }
}

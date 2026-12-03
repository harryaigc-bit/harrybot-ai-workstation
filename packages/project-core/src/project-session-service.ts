/**
 * Project Session Service
 *
 * Manages Project Open / Close / Switch lifecycle.
 * V1: One active project session per desktop window.
 *
 * Open flow (19 steps from dev instructions):
 * 1. validate input
 * 2. check if already open (error if so)
 * 3. resolve project root from Registry or input
 * 4. run health check
 * 5. handle health check results (MISSING/INVALID/UNSUPPORTED → error)
 * 6. handle NEEDS_MIGRATION → run migration
 * 7. create/open DatabaseClient for project scope
 * 8. read Project from DB
 * 9. read ProjectAISettings
 * 10. resolve model references (non-blocking)
 * 11. update lastOpenedAt
 * 12. update RegisteredProject recent metadata
 * 13. establish CurrentProjectContext
 * 14. return
 *
 * Close flow (7 steps):
 * 1. check operation lock
 * 2. flush/finish deterministic writes
 * 3. dispose DatabaseClient
 * 4. clear session state
 * 5. clean temp session resources
 * 6. keep Registry
 * 7. keep project files
 *
 * Switch flow:
 * close A safely → open B → establish B session
 * If close A fails, do NOT half-switch to B.
 */

import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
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

// ---- Open Input ----

/** Input for opening a project */
export interface ProjectOpenInput {
  /** Project UUID (required) */
  readonly projectId: string;
  /** Absolute path to the project root directory (required) */
  readonly projectRoot: string;
  /** Open in read-only mode (default: false) */
  readonly readOnly?: boolean;
  /** Skip health check (default: false, use with caution) */
  readonly skipHealthCheck?: boolean;
  /** Auto-migrate if needed (default: true) */
  readonly autoMigrate?: boolean;
}

// ---- Open Result ----

/** Result of a successful project open */
export interface ProjectOpenResult {
  /** The established session context */
  readonly context: CurrentProjectContext;
  /** The Project entity from project.db */
  readonly project: Project;
  /** The ProjectAISettings from project.db */
  readonly aiSettings: ProjectAISettings | null;
  /** Health check result (null if skipped) */
  readonly healthCheck: ProjectHealthCheckResult | null;
}

// ---- Project Session Service ----

/**
 * Project Session Service
 *
 * Manages the lifecycle of project sessions (open/close/switch).
 * Ensures only one project is open at a time (V1 constraint).
 */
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

  // ---- Open ----

  /**
   * Open a project and establish a session.
   *
   * @param input - Project open input
   * @returns The open result with session context
   * @throws HairuiboError if project cannot be opened
   */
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
    // 2. Check if already open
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

    // 3. Resolve project root (already provided in input for V1)
    const { projectId, projectRoot, readOnly = false } = input;

    // 4. Run health check
    let healthCheck: ProjectHealthCheckResult | null = null;
    if (!input.skipHealthCheck) {
      healthCheck = this.healthService.check(projectId, projectRoot);

      // 5. Handle health check results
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

      // 6. Handle NEEDS_MIGRATION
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

    // 7. Create/open DatabaseClient for project scope
    let dbClient: DatabaseClient | null = null;
    try {
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      // Inspect the real ledger through a protected connection before any writable
      // connection, repository or session is created. Format compatibility alone
      // says nothing about the database's actual schema.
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

      // 6b. Run migration if needed
      if (needsMigration) {
        const migrationRunner = new MigrationRunner({ logger: this.logger });
        // The runner's per-migration transactions nest in this operation-wide
        // transaction: a later failure rolls back earlier pending migrations too.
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

      // 8. Read Project from DB
      const projectRepo = new ProjectRepository(db);
      const project = projectRepo.findById(projectId);
      if (project === null) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_NOT_FOUND,
          `Project not found in database: ${projectId}`,
          { projectId, projectRoot },
        );
      }

      // 9. Read ProjectAISettings
      const aiSettingsRepo = new ProjectAISettingsRepository(db);
      const aiSettings = aiSettingsRepo.getByProjectId(projectId);

      // 10. Resolve model references (non-blocking, V1: skip, log warning)
      // M04+ will implement full model resolution against AppRegistry
      if (aiSettings !== null) {
        this.logger?.debug('project.open.aiSettingsLoaded', {
          projectId,
          hasTextModel: aiSettings.defaultTextModelProfileId !== null,
          hasImageModel: aiSettings.defaultImageModelProfileId !== null,
        });
      }

      // 11. Update lastOpenedAt
      if (!readOnly) projectRepo.update(projectId, { lastOpenedAt: new Date().toISOString() });

      // 12. Update RegisteredProject recent metadata
      // This will be handled by the caller (IPC layer) after successful open

      // 13. Establish CurrentProjectContext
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

      // 14. Return
      return {
        context,
        project,
        aiSettings,
        healthCheck,
      };
    } catch (error: unknown) {
      // Cleanup on failure
      this.logger?.error('project.open.failed', {
        projectId,
        projectRoot,
        error: error instanceof Error ? error.message : String(error),
      });

      // Dispose DB client if it was created
      if (dbClient !== null) {
        try {
          dbClient.dispose();
        } catch {
          // Best-effort cleanup
        }
      }

      // Re-throw HairuiboError or wrap unknown errors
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

  // ---- Close ----

  /**
   * Close the current project session.
   *
   * Steps:
   * 1. Check operation lock
   * 2. Flush/finish deterministic writes
   * 3. Dispose DatabaseClient
   * 4. Clear session state
   * 5. Clean temp session resources
   * 6. Keep Registry
   * 7. Keep project files
   *
   * @throws HairuiboError if close fails
   */
  async close(): Promise<void> {
    const context = this.sessionState.context;
    if (context === null) {
      this.logger?.warn('project.close.noSession', { message: 'No project session is open' });
      return;
    }

    const { projectId } = context;

    // 1. Check operation lock
    if (this.operationLock.isLocked(projectId)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot close project: operation in progress for ${projectId}`,
        { projectId, activeLock: this.operationLock.getActiveLock(projectId) },
      );
    }

    try {
      // 2. Flush/finish deterministic writes
      // V1: All writes are synchronous via better-sqlite3, no async flush needed

      // 3. Dispose DatabaseClient
      const dbClient = this.sessionState.dbClient;
      if (dbClient !== null) {
        dbClient.dispose();
      }

      // 4. Clear session state
      this.sessionState.clear();

      // 5. Clean temp session resources
      // V1: No temp session resources to clean

      // 6-7. Keep Registry and project files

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

  // ---- Switch ----

  /**
   * Switch from the current project to a new one.
   *
   * Safely closes the current project first.
   * If close fails, does NOT open the new project.
   *
   * @param input - Project open input for the new project
   * @returns The open result for the new project
   * @throws HairuiboError if close fails or open fails
   */
  async switch(input: ProjectOpenInput): Promise<ProjectOpenResult> {
    const currentProjectId = this.sessionState.context?.projectId;

    // Close current project if one is open
    if (currentProjectId !== undefined) {
      this.logger?.info('project.switch.closingCurrent', {
        fromProjectId: currentProjectId,
        toProjectId: input.projectId,
      });

      // If close fails, do NOT half-switch to B
      await this.close();
    }

    // Open new project
    return this.open(input);
  }

  // ---- Accessors ----

  /** Get the current project context (null if no session) */
  getCurrentContext(): CurrentProjectContext | null {
    return this.sessionState.context;
  }

  /** Check if a project session is currently active */
  isOpen(): boolean {
    return this.sessionState.isOpen;
  }

  /** Get the current project ID (null if no session) */
  getCurrentProjectId(): string | null {
    return this.sessionState.context?.projectId ?? null;
  }

  /** Get the raw database instance for the current session (throws if not open) */
  getDb(): Database.Database {
    return this.sessionState.getDb();
  }

  /** Get the session state (for advanced use by other services) */
  getSessionState(): ProjectSessionState {
    return this.sessionState;
  }

  // ---- Validation ----

  /** Validate project open input */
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

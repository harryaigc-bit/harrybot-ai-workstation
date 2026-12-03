/**
 * Project IPC Handlers
 *
 * M03 Project Core — registers all hairuibo:project:* IPC handlers.
 * Bridges the Renderer process to Project Core services.
 *
 * Architecture:
 * - ProjectIpcContext holds lazily-initialized service instances
 * - DatabaseClientFactory provides scoped DB connections
 * - Each handler delegates to the appropriate service method
 * - Errors are serialized for IPC boundary crossing
 */

import { app, BrowserWindow, dialog, type IpcMainInvokeEvent } from 'electron';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { PROJECT_CHANNELS, PROJECT_PATH_PURPOSES, toIpcRejection } from '@hairuibo/ipc-contracts';
import type {
  ProjectCreateRequest,
  ProjectOpenRequest,
  ProjectRenameRequest,
  ProjectArchiveRequest,
  ProjectDeleteRequest,
  ProjectDuplicateRequest,
  ProjectRebindRequest,
  ProjectRelocateRequest,
  ProjectBackupRequest,
  ProjectRestoreRequest,
  ProjectExportRequest,
  ProjectImportRequest,
  ProjectListRecentRequest,
  ProjectResolveRootRequest,
  ProjectPickPathRequest,
  ProjectPickPathResponse,
} from '@hairuibo/ipc-contracts';
import {
  ProjectService,
  ProjectSessionService,
  ProjectRegistryService,
  projectOperationLock,
  ProjectHealthService,
  ProjectRebindService,
  ProjectRelocateService,
  ProjectDuplicateService,
  ProjectBackupService,
  ProjectRestoreService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import type { ProjectHealthCheckResult } from '@hairuibo/project-core';
import { registerAssetContributors } from '@hairuibo/asset-core';
import { WorkspaceStateService } from '@hairuibo/database';
import { registerCharacterContributors } from '@hairuibo/character-core';
import { registerStoryContributors } from '@hairuibo/story-engine';
import { registerScreenplayContributors } from '@hairuibo/screenplay-engine';
import { registerLocationContributors } from '@hairuibo/location-core';
import { PromptWorkspaceLifecycleContributor } from '@hairuibo/prompt-workspace';
import { PortfolioProductionLifecycleContributor } from '@hairuibo/portfolio-production';
import { WorkflowLifecycleContributor } from '@hairuibo/workflow-production';
import { ExecutionLifecycleContributor } from '@hairuibo/execution-production';
import { WorldMapV2LifecycleContributor } from '../world-map-v2-host/lifecycle';
import { getSharedProjectSession, getRegistryDatabase } from './project-session-access';
import { notifyProjectClosed } from './project-close-hooks';
import {
  PATH_PURPOSE_KIND,
  PATH_PURPOSE_TITLE,
  canonicalPath,
  createPathGrant,
  labelOf,
  resolveExistingRoot,
  resolveSelectedPath,
  type RegistryRoots,
} from './project-path-boundary';
import {
  readStoredProjectFacts,
  registerProjectEntryHandlers,
  validateParentFolder,
  validateProjectCreateFields,
} from './project-entry-handlers';

// ---- Context ----

/** Holds lazily-initialized service instances and DB access */
class ProjectIpcContext {
  private _sessionService: ProjectSessionService | null = null;
  private _registryService: ProjectRegistryService | null = null;
  private _healthService: ProjectHealthService | null = null;
  private _projectService: ProjectService | null = null;
  private _rebindService: ProjectRebindService | null = null;
  private _relocateService: ProjectRelocateService | null = null;
  private _duplicateService: ProjectDuplicateService | null = null;
  private _backupService: ProjectBackupService | null = null;
  private _restoreService: ProjectRestoreService | null = null;
  private _exportService: ProjectExportService | null = null;
  private _importService: ProjectImportService | null = null;
  private _contributorsRegistered: boolean = false;

  /**
   * The AppRegistry database is owned by the canonical main-process accessor in
   * project-session-access.ts (single DatabaseClientFactory, shared with the Global DB),
   * created on first use.
   */
  getRegistryDb(): ReturnType<typeof getRegistryDatabase> {
    return getRegistryDatabase();
  }

  // Lazy service accessors

  /**
   * The Project session is the SHARED main-process instance, so modules that adopt it
   * (e.g. the World Map handlers) see the project opened/closed here.
   */
  get sessionService(): ProjectSessionService {
    if (!this._sessionService) {
      this._sessionService = getSharedProjectSession();
    }
    return this._sessionService;
  }

  get registryService(): ProjectRegistryService {
    if (!this._registryService) {
      this._registryService = new ProjectRegistryService();
    }
    return this._registryService;
  }

  get healthService(): ProjectHealthService {
    if (!this._healthService) {
      this._healthService = new ProjectHealthService();
    }
    return this._healthService;
  }

  get projectService(): ProjectService {
    if (!this._projectService) {
      this._projectService = new ProjectService();
    }
    return this._projectService;
  }

  get rebindService(): ProjectRebindService {
    if (!this._rebindService) {
      this._rebindService = new ProjectRebindService();
    }
    return this._rebindService;
  }

  get relocateService(): ProjectRelocateService {
    if (!this._relocateService) {
      this._relocateService = new ProjectRelocateService();
    }
    return this._relocateService;
  }

  get duplicateService(): ProjectDuplicateService {
    if (!this._duplicateService) {
      this._duplicateService = new ProjectDuplicateService();
    }
    return this._duplicateService;
  }

  get backupService(): ProjectBackupService {
    if (!this._backupService) {
      this._backupService = new ProjectBackupService();
    }
    return this._backupService;
  }

  get restoreService(): ProjectRestoreService {
    if (!this._restoreService) {
      this._restoreService = new ProjectRestoreService();
    }
    return this._restoreService;
  }

  get exportService(): ProjectExportService {
    if (!this._exportService) {
      this._exportService = new ProjectExportService();
    }
    return this._exportService;
  }

  get importService(): ProjectImportService {
    if (!this._importService) {
      this._importService = new ProjectImportService();
    }
    return this._importService;
  }

  /** Register all lifecycle contributors on the project lifecycle services (M04, M05, M06, M08) */
  registerContributors(): void {
    if (this._contributorsRegistered) return;
    // M04: Asset contributors
    registerAssetContributors(
      this.duplicateService,
      this.backupService,
      this.restoreService,
      this.exportService,
      this.importService,
    );
    // M05: Character contributors
    registerCharacterContributors(
      this.duplicateService,
      this.backupService,
      this.restoreService,
      this.exportService,
      this.importService,
    );
    // M06: Story contributors
    registerStoryContributors(
      this.duplicateService,
      this.backupService,
      this.restoreService,
      this.exportService,
      this.importService,
    );
    // M07: Script owns live document/block/reference links and frozen history.
    registerScreenplayContributors(
      this.duplicateService,
      this.backupService,
      this.restoreService,
      this.exportService,
      this.importService,
    );
    // M08: Location contributors (A34)
    registerLocationContributors(
      this.duplicateService,
      this.backupService,
      this.restoreService,
      this.exportService,
      this.importService,
    );
    this._contributorsRegistered = true;
    const prompt = new PromptWorkspaceLifecycleContributor();
    this.duplicateService.registerCloneContributor(prompt);
    this.importService.registerImportContributor(prompt);
    const portfolio = new PortfolioProductionLifecycleContributor();
    this.duplicateService.registerCloneContributor(portfolio);
    this.importService.registerImportContributor(portfolio);
    const workflow = new WorkflowLifecycleContributor();
    this.duplicateService.registerCloneContributor(workflow);
    this.importService.registerImportContributor(workflow);
    const execution = new ExecutionLifecycleContributor();
    this.duplicateService.registerCloneContributor(execution);
    this.importService.registerImportContributor(execution);
    // WorldMap V2: saved maps travel as packages and are adopted when the target project first opens.
    const worldMapV2 = new WorldMapV2LifecycleContributor({
      workerFile: join(__dirname, 'world-map-v2-worker.cjs'),
      nativeBinding: '',
      userDataPath: () => app.getPath('userData'),
    });
    this.duplicateService.registerCloneContributor(worldMapV2);
    this.importService.registerImportContributor(worldMapV2);
    this.backupService.registerBackupContributor(worldMapV2);
    this.restoreService.registerRestoreContributor(worldMapV2);
    this.exportService.registerExportContributor(worldMapV2);
  }
}

/** Singleton context for project IPC handlers */
const ctx = new ProjectIpcContext();

function requireWritableProject(projectId: string): void {
  const active = ctx.sessionService.getCurrentContext();
  if (active?.projectId !== projectId) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开要修改的项目。');
  }
  if (active.readOnly) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开。');
  }
}

function canonicalProjectRoot(root: string): string {
  let path = resolve(root);
  try {
    path = realpathSync.native(path);
  } catch {
    /* A not-yet-created restore target still has an absolute path. */
  }
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

/** What the path boundary needs to know about registered projects (Pre-M14 G-02). */
const registryRoots: RegistryRoots = {
  async rootOf(projectId) {
    return ctx.registryService.resolveProjectRoot(projectId, await ctx.getRegistryDb()) ?? null;
  },
  async isRegistered(root) {
    const db = await ctx.getRegistryDb();
    const rows = db
      .prepare('SELECT project_path FROM t_registered_project WHERE deleted_at IS NULL')
      .all() as Array<{ project_path: string }>;
    const wanted = canonicalPath(root);
    return rows.some((row) => canonicalPath(row.project_path) === wanted);
  },
  currentRoot: () => ctx.sessionService.getCurrentContext()?.projectRoot ?? null,
};

const DESTINATION_PARENTS: readonly ProjectPickPathRequest['purpose'][] = [
  'EXPORT_DIR',
  'BACKUP_DIR',
  'DUPLICATE_PARENT',
  'IMPORT_PARENT',
];

// ---- Handler Registration ----

/**
 * Register all project:* IPC handlers.
 * Called once during app initialization by registerIpcHandlers().
 */
export function registerProjectHandlers(): void {
  // Register asset-core contributors on project lifecycle services (M04)
  ctx.registerContributors();

  // ---- Lifecycle ----

  ipcMain.handle(PROJECT_CHANNELS.CREATE, async (_event, request: ProjectCreateRequest) => {
    try {
      // Pre-M14 G-02: the Renderer may not choose where a project is written. The
      // user-facing flow is `create-with-dialog` (Main-owned folder dialog); this legacy
      // channel only creates in the Main-owned default location.
      if (request.parentDir !== undefined) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
          '不能由界面指定项目保存位置，请通过“新建项目”选择文件夹',
          { field: 'parentDir' },
        );
      }
      const fields = validateProjectCreateFields(request as unknown as Record<string, unknown>);
      const result = await ctx.projectService.create({
        ...fields,
        storageParent: app.getPath('documents'),
      });

      // Register in AppRegistry after successful creation
      const registryDb = await ctx.getRegistryDb();
      ctx.registryService.registerProject(result.project.id, result.projectRoot, registryDb);
      ctx.registryService.updateRecentMetadata(result.project.id, registryDb);

      return {
        projectId: result.project.id,
        name: result.project.name,
        type: result.project.type,
        projectRoot: result.projectRoot,
        projectDbPath: result.projectDbPath,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.OPEN, async (_event, request: ProjectOpenRequest) => {
    try {
      const result = await ctx.sessionService.open({
        projectId: request.projectId,
        projectRoot: await resolveExistingRoot(
          request.projectRoot,
          request.projectId,
          registryRoots,
        ),
        readOnly: request.readOnly,
      });

      // Update recent metadata in AppRegistry
      const registryDb = await ctx.getRegistryDb();
      ctx.registryService.updateRecentMetadata(result.context.projectId, registryDb);

      return {
        projectId: result.context.projectId,
        name: result.project.name,
        type: result.project.type,
        projectRoot: result.context.projectRoot,
        projectDbPath: result.context.projectDbPath,
        projectFormatVersion: result.context.projectFormatVersion,
        sessionId: result.context.sessionId,
        readOnly: result.context.readOnly,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.CLOSE, async () => {
    try {
      await ctx.sessionService.close();
      // Release per-session runtime state owned by other modules (e.g. the cached World
      // Map application service) so a later open starts from a clean instance.
      notifyProjectClosed();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.SWITCH, async (_event, request: ProjectOpenRequest) => {
    try {
      const root = await resolveExistingRoot(request.projectRoot, request.projectId, registryRoots);
      if (ctx.sessionService.getCurrentContext()) {
        await ctx.sessionService.close();
        notifyProjectClosed();
      }
      const result = await ctx.sessionService.open({
        projectId: request.projectId, projectRoot: root, readOnly: request.readOnly,
      });

      // Update recent metadata in AppRegistry
      const registryDb = await ctx.getRegistryDb();
      ctx.registryService.updateRecentMetadata(result.context.projectId, registryDb);

      return {
        projectId: result.context.projectId,
        name: result.project.name,
        type: result.project.type,
        projectRoot: result.context.projectRoot,
        projectDbPath: result.context.projectDbPath,
        projectFormatVersion: result.context.projectFormatVersion,
        sessionId: result.context.sessionId,
        readOnly: result.context.readOnly,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.RENAME, async (_event, request: ProjectRenameRequest) => {
    try {
      const db = ctx.sessionService.getDb();
      const root = await resolveExistingRoot(request.projectRoot, request.projectId, registryRoots);
      requireWritableProject(request.projectId);
      const updated = ctx.projectService.rename(request.projectId, request.newName, db, root);
      return {
        projectId: request.projectId,
        name: updated.name,
        type: updated.type,
        projectRoot: request.projectRoot,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.ARCHIVE, async (_event, request: ProjectArchiveRequest) => {
    try {
      const db = ctx.sessionService.getDb();
      requireWritableProject(request.projectId);
      const updated = ctx.projectService.archive(request.projectId, db);
      return {
        projectId: request.projectId,
        name: updated.name,
        type: updated.type,
        projectRoot: request.projectRoot,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.UNARCHIVE, async (_event, request: ProjectArchiveRequest) => {
    try {
      const db = ctx.sessionService.getDb();
      requireWritableProject(request.projectId);
      const updated = ctx.projectService.unarchive(request.projectId, db);
      return {
        projectId: request.projectId,
        name: updated.name,
        type: updated.type,
        projectRoot: request.projectRoot,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.DELETE, async (_event, request: ProjectDeleteRequest) => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const root = await resolveExistingRoot(request.projectRoot, request.projectId, registryRoots);
      requireWritableProject(request.projectId);
      const db = ctx.sessionService.getDb();
      try {
        projectOperationLock.withLockSync(request.projectId, 'DELETE', () => {
          ctx.projectService.deleteLocalProject(request.projectId, root, db, {
            removeRegistry: true,
            registryDb,
            beforeQuarantine: notifyProjectClosed,
          });
        });
      } finally {
        if (!db.open) await ctx.sessionService.close();
      }
      new WorkspaceStateService(registryDb).deleteForProject(request.projectId);
      return { success: true };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Session ----

  ipcMain.handle(PROJECT_CHANNELS.GET_CURRENT_CONTEXT, async () => {
    try {
      const context = ctx.sessionService.getCurrentContext();
      return context;
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.GET_CURRENT_PROJECT_ID, async () => {
    try {
      const context = ctx.sessionService.getCurrentContext();
      return context?.projectId ?? null;
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Registry ----

  ipcMain.handle(
    PROJECT_CHANNELS.LIST_RECENT,
    async (_event, request: ProjectListRecentRequest) => {
      try {
        const registryDb = await ctx.getRegistryDb();
        const entries = ctx.registryService.listRecentProjects(registryDb, {
          limit: request.limit,
          statusFilter: request.statusFilter,
          includeHealthCheck: request.includeHealthCheck,
        });
        return {
          projects: entries.map((entry) => {
            // G-02: real name / last-opened time from the project's own data.
            const facts = readStoredProjectFacts(
              entry.registration.projectId,
              entry.registration.projectPath,
            );
            return {
              projectId: entry.registration.projectId,
              projectPath: entry.registration.projectPath,
              displayName: facts.name,
              lastSeenAt: entry.registration.lastSeenAt,
              lastOpenedAt: facts.lastOpenedAt,
              lastKnownStatus: entry.registration.lastKnownStatus,
            };
          }),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    PROJECT_CHANNELS.RESOLVE_ROOT,
    async (_event, request: ProjectResolveRootRequest) => {
      try {
        const registryDb = await ctx.getRegistryDb();
        return ctx.registryService.resolveProjectRoot(request.projectId, registryDb);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    PROJECT_CHANNELS.REMOVE_REGISTRATION,
    async (_event, request: ProjectResolveRootRequest) => {
      try {
        const registryDb = await ctx.getRegistryDb();
        ctx.registryService.removeRegistration(request.projectId, registryDb);
        return { success: true };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(PROJECT_CHANNELS.BATCH_HEALTH_CHECK, async () => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const results = ctx.registryService.batchHealthCheck(registryDb);
      return Array.from(results.entries()).map(
        ([projectId, health]: [string, ProjectHealthCheckResult]) => ({
          projectId,
          status: health.status,
          checks: {
            pathExists: String(health.pathExists),
            manifestExists: String(health.manifestExists),
            dbExists: String(health.dbExists),
            projectIdMatches: String(health.projectIdMatches),
            dbReadable: String(health.dbReadable),
            rootWritable: String(health.rootWritable),
          },
        }),
      );
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Health ----

  ipcMain.handle(
    PROJECT_CHANNELS.HEALTH_CHECK,
    async (_event, request: ProjectResolveRootRequest) => {
      try {
        const registryDb = await ctx.getRegistryDb();
        const root = ctx.registryService.resolveProjectRoot(request.projectId, registryDb);
        const path = root ?? '';
        const result: ProjectHealthCheckResult = ctx.healthService.check(request.projectId, path, {
          registered: true,
        });
        return {
          projectId: request.projectId,
          status: result.status,
          checks: {
            pathExists: String(result.pathExists),
            manifestExists: String(result.manifestExists),
            dbExists: String(result.dbExists),
            projectIdMatches: String(result.projectIdMatches),
            dbReadable: String(result.dbReadable),
            rootWritable: String(result.rootWritable),
          },
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Operations ----

  ipcMain.handle(PROJECT_CHANNELS.DUPLICATE, async (_event, request: ProjectDuplicateRequest) => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const result = await ctx.duplicateService.duplicate({
        sourceProjectId: request.sourceProjectId,
        sourceProjectRoot: await resolveExistingRoot(
          request.sourceProjectRoot,
          request.sourceProjectId,
          registryRoots,
        ),
        newName: request.newName,
        targetParent: resolveSelectedPath(request.targetParent, 'DUPLICATE_PARENT'),
        registryDb,
      });
      // G-02: the service registers through a lazy require() that is skipped silently
      // outside a CommonJS bundle; register here too (idempotent) so the copy is listed.
      ctx.registryService.registerProject(result.projectId, result.projectRoot, registryDb);
      return {
        projectId: result.projectId,
        name: result.project.name,
        type: result.project.type,
        projectRoot: result.projectRoot,
        projectDbPath: result.projectDbPath,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.REBIND, async (_event, request: ProjectRebindRequest) => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const result = await ctx.rebindService.rebind({
        projectId: request.projectId,
        newPath: resolveSelectedPath(request.newProjectRoot, 'REBIND_ROOT'),
        registryDb,
      });
      return {
        projectId: result.projectId,
        projectRoot: result.newPath,
        durationMs: 0,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.RELOCATE, async (_event, request: ProjectRelocateRequest) => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const sourcePath = await resolveExistingRoot(request.sourceProjectRoot, request.projectId, registryRoots);
      if (ctx.sessionService.getCurrentContext()?.projectId === request.projectId) {
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ALREADY_OPEN, '请关闭项目后再迁移。');
      }
      const result = await ctx.relocateService.relocate({
        projectId: request.projectId,
        sourcePath,
        targetPath: resolveSelectedPath(request.targetProjectRoot, 'RELOCATE_TARGET'),
        registryDb,
      });
      return {
        projectId: result.projectId,
        projectRoot: result.targetPath,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Backup & Restore ----

  ipcMain.handle(PROJECT_CHANNELS.BACKUP, async (_event, request: ProjectBackupRequest) => {
    try {
      const result = await ctx.backupService.createBackup({
        projectId: request.projectId,
        projectRoot: await resolveExistingRoot(
          request.projectRoot,
          request.projectId,
          registryRoots,
        ),
        outputDir: resolveSelectedPath(request.outputDir, 'BACKUP_DIR'),
        includeAssets: request.includeAssets,
        includeWorkflows: request.includeWorkflows,
        description: request.description,
        appVersion: request.appVersion,
      });
      return {
        backupPath: result.backupPath,
        size: result.size,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.RESTORE, async (_event, request: ProjectRestoreRequest) => {
    try {
      const archivePath = resolveSelectedPath(request.archivePath, 'RESTORE_ARCHIVE');
      const targetProjectRoot = await resolveExistingRoot(
        request.targetProjectRoot,
        request.expectedProjectId,
        registryRoots,
        'RESTORE_TARGET',
      );
      const current = ctx.sessionService.getCurrentContext();
      if (
        current &&
        canonicalProjectRoot(current.projectRoot) === canonicalProjectRoot(targetProjectRoot)
      ) {
        if (current.readOnly)
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
            'Cannot restore over an active read-only project',
            { projectId: current.projectId },
          );
        await ctx.sessionService.close();
        notifyProjectClosed();
      }
      const registryDb = await ctx.getRegistryDb();
      const result = await ctx.restoreService.restore({
        archivePath,
        targetProjectRoot,
        expectedProjectId: request.expectedProjectId,
        createPreRestoreBackup: request.createPreRestoreBackup,
        appVersion: request.appVersion,
        registryDb,
      });
      return {
        projectRoot: result.projectRoot,
        projectId: result.projectId,
        preRestoreBackupPath: result.preRestoreBackupPath,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Export & Import ----

  ipcMain.handle(PROJECT_CHANNELS.EXPORT, async (_event, request: ProjectExportRequest) => {
    try {
      const result = await ctx.exportService.exportProject({
        projectRoot: await resolveExistingRoot(request.projectRoot, undefined, registryRoots),
        outputDir: resolveSelectedPath(request.outputDir, 'EXPORT_DIR'),
        includeAssets: request.includeAssets,
        includeWorkflows: request.includeWorkflows,
        description: request.description,
        appVersion: request.appVersion,
      });
      return {
        exportPath: result.exportPath,
        size: result.size,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(PROJECT_CHANNELS.IMPORT, async (_event, request: ProjectImportRequest) => {
    try {
      const registryDb = await ctx.getRegistryDb();
      const result = await ctx.importService.importProject({
        archivePath: resolveSelectedPath(request.archivePath, 'IMPORT_ARCHIVE'),
        targetParent: resolveSelectedPath(request.targetParent, 'IMPORT_PARENT'),
        newName: request.newName,
        appVersion: request.appVersion,
        registryDb,
      });
      // G-02: see DUPLICATE — make sure the imported project is listed.
      ctx.registryService.registerProject(result.projectId, result.projectRoot, registryDb);
      return {
        projectId: result.projectId,
        name: result.project.name,
        type: result.project.type,
        projectRoot: result.projectRoot,
        projectDbPath: result.projectDbPath,
        originalProjectName: result.originalProjectName,
        durationMs: result.durationMs,
      };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Pre-M14 G-02: Main-owned location picker (opaque one-time grants) ----
  ipcMain.handle(
    PROJECT_CHANNELS.PICK_PATH,
    async (event: IpcMainInvokeEvent, request: unknown) => {
      try {
        const keys = request === null || typeof request !== 'object' ? [] : Object.keys(request);
        const purpose = (request as { purpose?: unknown } | undefined)?.purpose;
        if (
          keys.length !== 1 ||
          typeof purpose !== 'string' ||
          !(PROJECT_PATH_PURPOSES as readonly string[]).includes(purpose)
        ) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
            '请求参数无效：位置用途不正确',
          );
        }
        const wanted = purpose as ProjectPickPathRequest['purpose'];
        const kind = PATH_PURPOSE_KIND[wanted];
        const options = {
          title: PATH_PURPOSE_TITLE[wanted],
          properties:
            kind === 'folder'
              ? (['openDirectory', 'createDirectory'] as const)
              : (['openFile'] as const),
        };
        const owner = BrowserWindow.fromWebContents(event.sender);
        const chosen = owner
          ? await dialog.showOpenDialog(owner, { ...options, properties: [...options.properties] })
          : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
        const first = chosen.filePaths[0];
        if (chosen.canceled || first === undefined) {
          return { status: 'CANCELLED' } satisfies ProjectPickPathResponse;
        }
        let path: string;
        if (kind === 'file') {
          if (!statSync(first).isFile()) {
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
              '所选文件不存在，请重新选择',
            );
          }
          path = first;
        } else if (DESTINATION_PARENTS.includes(wanted)) {
          path = validateParentFolder(first);
        } else {
          if (!statSync(first).isDirectory()) {
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
              '所选位置不是文件夹，请重新选择',
            );
          }
          path = first;
        }
        return {
          status: 'SELECTED',
          grant: createPathGrant(wanted, path),
          label: labelOf(path),
        } satisfies ProjectPickPathResponse;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Pre-M14 G-02: secure project entry (create / list / open without paths) ----
  registerProjectEntryHandlers();
}

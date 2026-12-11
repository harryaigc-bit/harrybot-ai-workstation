import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { PROJECT_CHANNELS, toIpcRejection } from '@hairuibo/ipc-contracts';
import type {
  ProjectOpenRequest,
  ProjectListRecentRequest,
  ProjectResolveRootRequest,
} from '@hairuibo/ipc-contracts';
import { ProjectSessionService, ProjectRegistryService } from '@hairuibo/project-core';
import { getSharedProjectSession, getRegistryDatabase } from './project-session-access';
import { notifyProjectClosed, notifyProjectOpened } from './project-close-hooks';
import { resolveExistingRoot, type RegistryRoots } from './project-path-boundary';
import { readStoredProjectFacts, registerProjectEntryHandlers } from './project-entry-handlers';
class ProjectIpcContext {
  private _sessionService: ProjectSessionService | null = null;
  private _registryService: ProjectRegistryService | null = null;
  getRegistryDb(): ReturnType<typeof getRegistryDatabase> {
    return getRegistryDatabase();
  }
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
}
const ctx = new ProjectIpcContext();
const registryRoots: RegistryRoots = {
  async rootOf(projectId) {
    return ctx.registryService.resolveProjectRoot(projectId, await ctx.getRegistryDb()) ?? null;
  },
  async isRegistered() {
    return false;
  },
  currentRoot: () => ctx.sessionService.getCurrentContext()?.projectRoot ?? null,
};
export function registerProjectHandlers(): void {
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
      const registryDb = await ctx.getRegistryDb();
      ctx.registryService.updateRecentMetadata(result.context.projectId, registryDb);
      notifyProjectOpened(result.context.projectId);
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
  ipcMain.handle(PROJECT_CHANNELS.SWITCH, async (_event, request: ProjectOpenRequest) => {
    try {
      const root = await resolveExistingRoot(request.projectRoot, request.projectId, registryRoots);
      if (ctx.sessionService.getCurrentContext()) {
        await ctx.sessionService.close();
        notifyProjectClosed();
      }
      const result = await ctx.sessionService.open({
        projectId: request.projectId,
        projectRoot: root,
        readOnly: request.readOnly,
      });
      const registryDb = await ctx.getRegistryDb();
      ctx.registryService.updateRecentMetadata(result.context.projectId, registryDb);
      notifyProjectOpened(result.context.projectId);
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
  ipcMain.handle(PROJECT_CHANNELS.GET_CURRENT_CONTEXT, async () => {
    try {
      return ctx.sessionService.getCurrentContext();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(PROJECT_CHANNELS.GET_CURRENT_PROJECT_ID, async () => {
    try {
      return ctx.sessionService.getCurrentContext()?.projectId ?? null;
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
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
  registerProjectEntryHandlers();
}

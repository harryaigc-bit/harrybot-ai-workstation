import { BrowserWindow, ipcMain } from 'electron';
import {
  WORLD_MAP_CHANNELS,
  WORLD_MAP_INTEGRATION_CHANNELS,
  WORLD_MAP_INTEGRATION_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import type { WorldMapIpcRequestMap, WorldMapIpcResponseMap } from '@hairuibo/ipc-contracts';
import { WorldMapAppService, type DatabaseClient } from '@hairuibo/database';
import { createAssetPackagePort } from '@hairuibo/asset-core';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import { registerProjectCloseHook } from './project-close-hooks';
import {
  requireActiveProjectRequest,
  requireTrustedSender,
  requireWritableProject,
  toWorldMapIpcError,
  validateWorldMapIntegrationRequest,
  validateWorldMapRequestShape,
  type ActiveProjectRef,
} from './world-map-ipc-guard';
type Database = ReturnType<DatabaseClient['getDb']>;
export interface WorldMapIpcDeps {
  getActiveProject(): ActiveProjectRef | null;
  getProjectDb(): Database;
  getGlobalDb?(): Promise<Database>;
  createApp(db: Database, active: ActiveProjectRef): WorldMapAppService;
  isTrustedSender(sender: unknown): boolean;
}
function defaultDeps(): WorldMapIpcDeps {
  return {
    getActiveProject: getActiveProjectRef,
    getProjectDb: () => getSharedProjectSession().getDb(),
    createApp: (db, active) =>
      new WorldMapAppService(
        db,
        active.projectRoot !== undefined
          ? {
              projectRoot: active.projectRoot,
              assetPort: createAssetPackagePort(db, active.projectRoot),
            }
          : {},
      ),
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
  };
}
const INTEGRATION_CHANNELS = new Set<string>(Object.values(WORLD_MAP_INTEGRATION_CHANNELS));
const INTEGRATION_WRITE_CHANNELS = new Set<string>(Object.values(WORLD_MAP_INTEGRATION_WRITE_CHANNELS));
const EDIT_WRITE_CHANNELS = new Set<string>([WORLD_MAP_CHANNELS.WORLD_MAP_CREATE]);
type Channel = keyof WorldMapIpcRequestMap & string;
export function registerWorldMapHandlers(deps: WorldMapIpcDeps = defaultDeps()): () => void {
  let cached: { readonly sessionId: string; readonly app: WorldMapAppService } | null = null;
  const appFor = (active: ActiveProjectRef): WorldMapAppService => {
    if (cached !== null && cached.sessionId === active.sessionId) return cached.app;
    cached?.app.dispose();
    cached = { sessionId: active.sessionId, app: deps.createApp(deps.getProjectDb(), active) };
    return cached.app;
  };
  const handle = <TChannel extends Channel>(
    channel: TChannel,
    run: (
      app: WorldMapAppService,
      request: WorldMapIpcRequestMap[TChannel],
    ) => Promise<WorldMapIpcResponseMap[TChannel]> | WorldMapIpcResponseMap[TChannel],
  ): void => {
    ipcMain.handle(channel, async (event, rawRequest: unknown) => {
      try {
        const integration = INTEGRATION_CHANNELS.has(channel);
        requireTrustedSender(
          deps.isTrustedSender(event.sender) && event.senderFrame === event.sender?.mainFrame,
          channel,
        );
        const active = deps.getActiveProject();
        const record = requireActiveProjectRequest(rawRequest, channel, active);
        if (integration) validateWorldMapIntegrationRequest(channel, record);
        else validateWorldMapRequestShape(channel, record);
        const session = active as ActiveProjectRef;
        if (EDIT_WRITE_CHANNELS.has(channel) || INTEGRATION_WRITE_CHANNELS.has(channel)) {
          requireWritableProject(session, channel);
        }
        return await run(appFor(session), record as unknown as WorldMapIpcRequestMap[TChannel]);
      } catch (error) {
        throw toWorldMapIpcError(error);
      }
    });
  };
  const C = WORLD_MAP_CHANNELS;
  handle(C.WORLD_MAP_LIST, (app, r) => ({ records: app.listWorldMaps(r.projectId) }));
  handle(C.WORLD_MAP_GET, (app, r) => app.getWorldMap(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_CREATE, (app, r) => app.createWorldMap(r));
  handle(C.WORLD_MAP_WORK_LINK_SET, (app, r) =>
    app.linkWorldMapToWork(r.projectId, r.worldMapId, r.workId),
  );
  handle(C.WORLD_MAP_LIST_BY_WORK, (app, r) => ({
    records: app.listWorldMapsByWork(r.projectId, r.workId),
  }));
  const disposeCached = (): void => {
    cached?.app.dispose();
    cached = null;
  };
  const unsubscribeCloseHook = registerProjectCloseHook(disposeCached);
  return () => {
    disposeCached();
    unsubscribeCloseHook();
  };
}

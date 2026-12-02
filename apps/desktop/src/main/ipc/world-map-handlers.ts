/**
 * World Map IPC Handlers — M08-B16
 *
 * Registers every hairuibo:worldmap:* handler. The handlers are THIN: each one
 *   1. validates the request shape and the project boundary (world-map-ipc-guard),
 *   2. resolves the per-session WorldMapAppService (runtime state: edit sessions,
 *      staged imports — dropped when the open project changes),
 *   3. calls the facade and returns its DTO.
 *
 * Nothing here talks SQL, and nothing accepts or returns a file path. The Global
 * database is touched only by the two explicit Place <-> Global copy handlers.
 *
 * Pre-M14 integration channels (WORLD_MAP_INTEGRATION_CHANNELS) additionally require the
 * request to come from one of the application's windows, refuse writes while the project
 * is read-only, and answer with Chinese error messages.
 */

import { BrowserWindow, ipcMain } from 'electron';
import {
  WORLD_MAP_CHANNELS,
  WORLD_MAP_INTEGRATION_CHANNELS,
  WORLD_MAP_INTEGRATION_WRITE_CHANNELS,
  WORLD_MAP_PACKAGE_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import type { WorldMapIpcRequestMap, WorldMapIpcResponseMap } from '@hairuibo/ipc-contracts';
import { WorldMapAppService, type DatabaseClient } from '@hairuibo/database';
import { createAssetPackagePort } from '@hairuibo/asset-core';
import { PlaceLocationCopyService } from '@hairuibo/database-entry-core';
import {
  getActiveProjectRef,
  getGlobalDatabase,
  getSharedProjectSession,
} from './project-session-access';
import { registerProjectCloseHook } from './project-close-hooks';
import {
  backupFileNameFor,
  electronBackupChooser,
  saveBackupFile,
  type BackupSaveInput,
  type BackupSaveOutcome,
} from './world-map-backup-file';
import {
  requireActiveProjectRequest,
  requireTrustedSender,
  requireWritableProject,
  toWorldMapIpcError,
  validateWorldMapIntegrationRequest,
  validateWorldMapRequestShape,
  type ActiveProjectRef,
} from './world-map-ipc-guard';

/** The better-sqlite3 database type, as exposed by the database package. */
type Database = ReturnType<DatabaseClient['getDb']>;

/** Everything the handlers need from the outside world (injectable for tests). */
export interface WorldMapIpcDeps {
  /** The open project, or null. */
  getActiveProject(): ActiveProjectRef | null;
  /** The open project's database. */
  getProjectDb(): Database;
  /** The Global database (only used by explicit copy handlers). */
  getGlobalDb(): Promise<Database>;
  /** Build the per-session application service. */
  createApp(db: Database, active: ActiveProjectRef): WorldMapAppService;
  /** Pre-M14: is the IPC sender one of the application's own windows? */
  isTrustedSender(sender: unknown): boolean;
  /**
   * CR-08 L3: native save dialog + verified file write for the backup of an overwritten map.
   * Optional: the production implementation is used when a caller (e.g. a test harness) does not supply one.
   */
  saveBackup?(sender: unknown, input: BackupSaveInput): Promise<BackupSaveOutcome>;
}

/** The production backup writer: the native save dialog of the asking window, then a verified file write. */
const saveBackupToChosenFile = (
  sender: unknown,
  input: BackupSaveInput,
): Promise<BackupSaveOutcome> => saveBackupFile(electronBackupChooser(sender), input);

function defaultDeps(): WorldMapIpcDeps {
  return {
    getActiveProject: getActiveProjectRef,
    getProjectDb: () => getSharedProjectSession().getDb(),
    getGlobalDb: getGlobalDatabase,
    createApp: (db, active) =>
      new WorldMapAppService(
        db,
        active.projectRoot !== undefined
          ? {
              projectRoot: active.projectRoot,
              // CR-04 B14: exact-version byte reads and verified asset import for portable packages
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
const INTEGRATION_WRITE_CHANNELS = new Set<string>(WORLD_MAP_INTEGRATION_WRITE_CHANNELS);
const PACKAGE_WRITE_CHANNELS = new Set<string>(WORLD_MAP_PACKAGE_WRITE_CHANNELS);
const EDIT_WRITE_CHANNELS = new Set<string>([
  WORLD_MAP_CHANNELS.WORLD_MAP_CREATE,
  WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET,
  WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_RESET,
  WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY,
  WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_UNDO,
  WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_REDO,
  WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_RESET,
  WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL,
]);

type Channel = keyof WorldMapIpcRequestMap & string;

/**
 * Register all World Map handlers. Returns a function that drops the cached
 * per-session state (used by tests and on shutdown).
 */
export function registerWorldMapHandlers(deps: WorldMapIpcDeps = defaultDeps()): () => void {
  let cached: { readonly sessionId: string; readonly app: WorldMapAppService } | null = null;

  /** One application service per open-project SESSION; a new session drops the old runtime state. */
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
      active: ActiveProjectRef,
      sender: unknown,
    ) => Promise<WorldMapIpcResponseMap[TChannel]> | WorldMapIpcResponseMap[TChannel],
  ): void => {
    ipcMain.handle(channel, async (event, rawRequest: unknown) => {
      try {
        const integration = INTEGRATION_CHANNELS.has(channel);
        requireTrustedSender(deps.isTrustedSender(event.sender) && event.senderFrame === event.sender?.mainFrame, channel);
        const active = deps.getActiveProject();
        const record = requireActiveProjectRequest(rawRequest, channel, active);
        if (integration) validateWorldMapIntegrationRequest(channel, record);
        else validateWorldMapRequestShape(channel, record);
        // `active` is non-null here: requireActiveProjectRequest throws otherwise.
        const session = active as ActiveProjectRef;
        if (EDIT_WRITE_CHANNELS.has(channel) || INTEGRATION_WRITE_CHANNELS.has(channel) || PACKAGE_WRITE_CHANNELS.has(channel))
          requireWritableProject(session, channel);
        return await run(
          appFor(session),
          record as unknown as WorldMapIpcRequestMap[TChannel],
          session,
          event.sender,
        );
      } catch (error) {
        throw toWorldMapIpcError(error);
      }
    });
  };

  const C = WORLD_MAP_CHANNELS;

  // ---- Maps ----
  handle(C.WORLD_MAP_LIST, (app, r) => ({ records: app.listWorldMaps(r.projectId) }));
  handle(C.WORLD_MAP_GET, (app, r) => app.getWorldMap(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_CREATE, (app, r) => app.createWorldMap(r));
  handle(C.WORLD_MAP_LIMITS, (app) => app.getLimits());

  // ---- Places ----
  handle(C.WORLD_MAP_PLACE_LIST, (app, r) => ({
    records: app.listPlaces(r.projectId, r.worldMapId),
  }));
  handle(C.WORLD_MAP_PLACE_SEARCH, (app, r) => app.searchPlaces(r));

  // ---- Routes / terrain ----
  handle(C.WORLD_MAP_ROUTE_LIST, (app, r) => ({
    records: app.listRoutes(r.projectId, r.worldMapId),
  }));
  handle(C.WORLD_MAP_ROUTE_GET, (app, r) => app.getRoute(r.projectId, r.routeId));
  handle(C.WORLD_MAP_TERRAIN_REGIONS, (app, r) => ({
    records: app.listTerrainRegions(r.projectId, r.worldMapId),
  }));

  // ---- Transport speed profile ----
  handle(C.WORLD_MAP_TRANSPORT_TABLE, (app, r) => app.getTransportTable(r.projectId));
  handle(C.WORLD_MAP_TRANSPORT_SET, (app, r) => app.setTransportSpeed(r));
  handle(C.WORLD_MAP_TRANSPORT_RESET, (app, r) =>
    app.resetTransportSpeed(r.projectId, r.transportMode),
  );

  // ---- Edit session ----
  const scopeOf = (r: {
    projectId: string;
    worldMapId: string;
  }): { projectId: string; worldMapId: string } => ({
    projectId: r.projectId,
    worldMapId: r.worldMapId,
  });
  handle(C.WORLD_MAP_EDIT_STATE, (app, r) => app.editState(scopeOf(r)));
  handle(C.WORLD_MAP_EDIT_APPLY, (app, r) => app.applyEdit(scopeOf(r), r.edit));
  handle(C.WORLD_MAP_EDIT_UNDO, (app, r) => app.undo(scopeOf(r)));
  handle(C.WORLD_MAP_EDIT_REDO, (app, r) => app.redo(scopeOf(r)));
  handle(C.WORLD_MAP_EDIT_RESET, (app, r) => app.resetEdit(scopeOf(r)));

  // ---- Export / import (JSON text only) ----
  handle(C.WORLD_MAP_EXPORT, (app, r) =>
    r.includeAssetBytes === true
      ? app.exportMapWithAssetBytes(r.projectId, r.worldMapId)
      : app.exportMap(r.projectId, r.worldMapId),
  );
  handle(C.WORLD_MAP_IMPORT_STAGE, (app, r) => app.stageImport(r.projectId, r.packageJson));
  handle(C.WORLD_MAP_IMPORT_CONFIRM_OVERWRITE, (app, r) =>
    app.confirmOverwrite(r.projectId, r.stagingId),
  );
  handle(C.WORLD_MAP_IMPORT_COMMIT, (app, r) =>
    app.commitImportAsync({
      projectId: r.projectId,
      stagingId: r.stagingId,
      decision: r.decision,
    }),
  );
  handle(C.WORLD_MAP_IMPORT_CANCEL, (app, r) => app.cancelImport(r.projectId, r.stagingId));
  // CR-08 L3: not a project write (it writes a file the user chooses), so it also works in a read-only project.
  // The package is validated like an import first: only a package that can be imported again is ever saved.
  handle(C.WORLD_MAP_BACKUP_SAVE, async (app, r, _active, sender) => {
    const checked = app.validatePackage(r.projectId, r.packageJson);
    const outcome = await (deps.saveBackup ?? saveBackupToChosenFile)(sender, {
      suggestedName: backupFileNameFor(checked.fileNameHint, new Date()),
      content: r.packageJson,
    });
    return outcome.status === 'SAVED'
      ? {
          status: 'SAVED' as const,
          fileName: outcome.fileName,
          bytes: outcome.bytes,
          contentHash: checked.contentHash,
        }
      : { status: 'CANCELLED' as const };
  });

  // ---- Explicit Global location copy (the only handlers that open the Global DB) ----
  handle(C.WORLD_MAP_PLACE_COPY_TO_GLOBAL, async (_app, r) => {
    const service = new PlaceLocationCopyService({
      globalDb: await deps.getGlobalDb(),
      projectDb: deps.getProjectDb(),
    });
    return service.copyPlaceToGlobal(r);
  });
  handle(C.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, async (_app, r) => {
    const service = new PlaceLocationCopyService({
      globalDb: await deps.getGlobalDb(),
      projectDb: deps.getProjectDb(),
    });
    return service.copyGlobalToPlace(r);
  });

  // ---- Pre-M14 integration reservation (metadata only; no renderer, no mesh) ----
  handle(C.WORLD_MAP_RENDERER_LOAD, (app, r) => app.loadRendererView(r.projectId, r.worldMapId));
  // ---- CR-07: spatial scene (load = read, save = explicit write; sender, session and read-only rules apply) ----
  handle(C.WORLD_MAP_SPATIAL_LOAD, (app, r) => app.loadSpatialScene(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_SPATIAL_SAVE, (app, r) =>
    app.saveSpatialScene({
      projectId: r.projectId,
      worldMapId: r.worldMapId,
      expectedRevision: r.expectedRevision,
      objects: r.objects,
    }),
  );
  handle(C.WORLD_MAP_TERRAIN_GET, (app, r) => {
    const live = app.getTerrainDescriptor(r.projectId, r.terrainId);
    if (r.viewMode !== 'HISTORICAL_VERSION') return live;
    return {
      ...live,
      historicalView: app.getTerrainVersionHistoricalView(
        r.projectId,
        r.terrainId,
        r.terrainVersionId as string,
      ),
    };
  });
  handle(C.WORLD_MAP_TERRAIN_VALIDATE, (app, r) => app.validateTerrain(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_TERRAIN_PLACEMENT_SET, (app, r) =>
    app.setTerrainPlacement(r.projectId, r.terrainId, r.placement),
  );
  handle(C.WORLD_MAP_FEATURE_RESOLVE, (app, r) => app.resolveFeature(r.projectId, r.featureId));
  handle(C.WORLD_MAP_LOCATION_TRANSFORM, (app, r) =>
    app.getLocationTransform(r.projectId, r.locationId),
  );
  handle(C.WORLD_MAP_WORK_LINK_SET, (app, r) =>
    app.linkWorldMapToWork(r.projectId, r.worldMapId, r.workId),
  );
  handle(C.WORLD_MAP_WORK_LINK_CLEAR, (app, r) =>
    app.unlinkWorldMapFromWork(r.projectId, r.worldMapId),
  );
  handle(C.WORLD_MAP_LIST_BY_WORK, (app, r) => ({
    records: app.listWorldMapsByWork(r.projectId, r.workId),
  }));

  // ---- Pre-M14 terrain binding bridge (Asset id → AssetVersion → binding → TerrainVersion) ----
  handle(C.WORLD_MAP_SOURCE_INSPECT, (app, r) => app.inspectTerrainSource(r.projectId, r.assetId));
  handle(C.WORLD_MAP_SOURCE_BIND, (app, r) =>
    app.bindTerrainSource(r.projectId, r.worldMapId, r.assetId),
  );
  handle(C.WORLD_MAP_SOURCE_UNBIND, (app, r) =>
    app.unbindTerrainSource(r.projectId, r.referenceId),
  );
  handle(C.WORLD_MAP_SOURCE_LIST, (app, r) => app.listTerrainSources(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_TERRAIN_NORMALIZE, (app, r) =>
    r.samplingRecipe === undefined
      ? app.normalizeTerrain(r.projectId, r.worldMapId, r.expectedCurrentVersionId)
      : app.normalizeTerrain(
          r.projectId,
          r.worldMapId,
          r.expectedCurrentVersionId,
          r.samplingRecipe,
        ),
  );

  // ---- Pre-M14 R-6 heightmap elevation mapping / R-13 2D background + reference images ----
  handle(C.WORLD_MAP_ELEVATION_MAPPING_GET, (app, r) => ({
    terrainId: r.terrainId,
    mapping: app.getElevationMapping(r.projectId, r.terrainId),
  }));
  handle(C.WORLD_MAP_ELEVATION_MAPPING_SET, (app, r) => ({
    terrainId: r.terrainId,
    mapping: app.setElevationMapping(r.projectId, r.terrainId, r.mapping),
  }));
  handle(C.WORLD_MAP_ELEVATION_MAPPING_CLEAR, (app, r) => ({
    terrainId: r.terrainId,
    mapping: app.clearElevationMapping(r.projectId, r.terrainId),
  }));
  handle(C.WORLD_MAP_BACKGROUND_GET, (app, r) => ({
    worldMapId: r.worldMapId,
    background: app.getBackground(r.projectId, r.worldMapId),
  }));
  handle(C.WORLD_MAP_BACKGROUND_SET, (app, r) =>
    app.setBackground(r.projectId, r.worldMapId, r.assetId),
  );
  handle(C.WORLD_MAP_BACKGROUND_CLEAR, (app, r) => app.clearBackground(r.projectId, r.worldMapId));
  handle(C.WORLD_MAP_REFERENCE_LIST, (app, r) => ({
    worldMapId: r.worldMapId,
    records: app.listReferenceImages(r.projectId, r.worldMapId),
  }));
  handle(C.WORLD_MAP_REFERENCE_ADD, (app, r) =>
    app.addReferenceImage(r.projectId, r.worldMapId, r.assetId),
  );
  handle(C.WORLD_MAP_REFERENCE_REMOVE, (app, r) =>
    app.removeReferenceImage(r.projectId, r.referenceId),
  );

  // Dispose the cached per-session service both on explicit teardown/shutdown and when the
  // open project is closed through the Project handlers (so closeProject never leaves the
  // World Map runtime — edit registries, undo history, staged imports, listeners — alive).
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

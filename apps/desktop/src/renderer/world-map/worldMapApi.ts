/**
 * Typed surface of window.hairuiboAPI used by the World Map UI (M08-B16).
 *
 * The UI talks to the main process ONLY through these methods: there is no direct
 * database access, no file path and no raw IPC in the Renderer.
 */

import type {
  IpcResponseMap,
  GlobalSceneTemplateListRequest,
  ProjectListRecentRequest,
  ProjectOpenRequest,
  WorldMapCreateRequest,
  WorldMapEditApplyRequest,
  WorldMapBackupSaveRequest,
  WorldMapEditScopeRequest,
  WorldMapExportRequest,
  WorldMapGetRequest,
  WorldMapImportCommitRequest,
  WorldMapImportStageRequest,
  WorldMapImportStagingRequest,
  WorldMapLimitsRequest,
  WorldMapListRequest,
  WorldMapPlaceCopyFromGlobalRequest,
  WorldMapPlaceCopyToGlobalRequest,
  WorldMapPlaceListRequest,
  WorldMapPlaceSearchRequest,
  WorldMapRendererLoadRequest,
  WorldMapSpatialLoadRequest,
  WorldMapSpatialSaveRequest,
  WorldMapRouteGetRequest,
  WorldMapRouteListRequest,
  WorldMapTerrainRegionsRequest,
  WorldMapTransportResetRequest,
  WorldMapTransportSetRequest,
  WorldMapTransportTableRequest,
} from '@hairuibo/ipc-contracts';

type R<C extends keyof IpcResponseMap> = Promise<IpcResponseMap[C]>;

export interface WorldMapApi {
  // ---- Project (existing M03 methods used to pick the active project) ----
  getCurrentProjectContext(): R<'hairuibo:project:get-current-context'>;
  listRecentProjects(request: ProjectListRecentRequest): R<'hairuibo:project:list-recent'>;
  openProject(request: ProjectOpenRequest): R<'hairuibo:project:open'>;
  // ---- Global scene templates (existing A25 method, for the explicit copy picker) ----
  listGlobalSceneTemplates(
    request: GlobalSceneTemplateListRequest,
  ): R<'hairuibo:dbentry:scene-template-list'>;

  // ---- World Map (M08-B16) ----
  listWorldMaps(request: WorldMapListRequest): R<'hairuibo:worldmap:list'>;
  getWorldMap(request: WorldMapGetRequest): R<'hairuibo:worldmap:get'>;
  getWorldMapLimits(request: WorldMapLimitsRequest): R<'hairuibo:worldmap:limits'>;
  createWorldMap(request: WorldMapCreateRequest): R<'hairuibo:worldmap:create'>;
  listWorldMapPlaces(request: WorldMapPlaceListRequest): R<'hairuibo:worldmap:place-list'>;
  searchWorldMapPlaces(request: WorldMapPlaceSearchRequest): R<'hairuibo:worldmap:place-search'>;
  listWorldMapRoutes(request: WorldMapRouteListRequest): R<'hairuibo:worldmap:route-list'>;
  getWorldMapRoute(request: WorldMapRouteGetRequest): R<'hairuibo:worldmap:route-get'>;
  listWorldMapTerrainRegions(
    request: WorldMapTerrainRegionsRequest,
  ): R<'hairuibo:worldmap:terrain-regions'>;
  getWorldMapTransportTable(
    request: WorldMapTransportTableRequest,
  ): R<'hairuibo:worldmap:transport-table'>;
  setWorldMapTransportSpeed(
    request: WorldMapTransportSetRequest,
  ): R<'hairuibo:worldmap:transport-set'>;
  resetWorldMapTransportSpeed(
    request: WorldMapTransportResetRequest,
  ): R<'hairuibo:worldmap:transport-reset'>;
  getWorldMapEditState(request: WorldMapEditScopeRequest): R<'hairuibo:worldmap:edit-state'>;
  applyWorldMapEdit(request: WorldMapEditApplyRequest): R<'hairuibo:worldmap:edit-apply'>;
  undoWorldMapEdit(request: WorldMapEditScopeRequest): R<'hairuibo:worldmap:edit-undo'>;
  redoWorldMapEdit(request: WorldMapEditScopeRequest): R<'hairuibo:worldmap:edit-redo'>;
  resetWorldMapEditSession(request: WorldMapEditScopeRequest): R<'hairuibo:worldmap:edit-reset'>;
  exportWorldMap(request: WorldMapExportRequest): R<'hairuibo:worldmap:export'>;
  stageWorldMapImport(request: WorldMapImportStageRequest): R<'hairuibo:worldmap:import-stage'>;
  confirmWorldMapOverwrite(
    request: WorldMapImportStagingRequest,
  ): R<'hairuibo:worldmap:import-confirm-overwrite'>;
  commitWorldMapImport(request: WorldMapImportCommitRequest): R<'hairuibo:worldmap:import-commit'>;
  cancelWorldMapImport(request: WorldMapImportStagingRequest): R<'hairuibo:worldmap:import-cancel'>;
  /** CR-08 L3: save the package of an overwritten map as a file (the native dialog lives in Main). */
  saveWorldMapBackup(request: WorldMapBackupSaveRequest): R<'hairuibo:worldmap:backup-save'>;
  copyWorldMapPlaceToGlobal(
    request: WorldMapPlaceCopyToGlobalRequest,
  ): R<'hairuibo:worldmap:place-copy-to-global'>;
  copyGlobalTemplateToWorldMapPlace(
    request: WorldMapPlaceCopyFromGlobalRequest,
  ): R<'hairuibo:worldmap:place-copy-from-global'>;

  // ---- Capability read (CR-06c): the ONE Pre-M14 integration method the 2D page binds ----
  /**
   * Read-only: Main's answer to "which 3D features exist". The page reads `capabilities.view3d` only, and
   * only to decide whether to offer the read-only 3D preview switch. Everything else the 3D preview reads
   * goes through its own host API (world-map-3d-host/hostApi.ts).
   */
  loadWorldMapRendererView(
    request: WorldMapRendererLoadRequest,
  ): R<'hairuibo:worldmap:renderer-load'>;

  // ---- CR-07: spatial scene (creative objects; explicit Save) ----
  loadWorldMapSpatialScene(
    request: WorldMapSpatialLoadRequest,
  ): R<'hairuibo:worldmap:spatial-load'>;
  saveWorldMapSpatialScene(
    request: WorldMapSpatialSaveRequest,
  ): R<'hairuibo:worldmap:spatial-save'>;
}

/** The method names of the World Map part of the API (the UI's whole IPC surface). */
export const WORLD_MAP_API_METHODS = [
  'listWorldMaps',
  'getWorldMap',
  'getWorldMapLimits',
  'createWorldMap',
  'listWorldMapPlaces',
  'searchWorldMapPlaces',
  'listWorldMapRoutes',
  'getWorldMapRoute',
  'listWorldMapTerrainRegions',
  'getWorldMapTransportTable',
  'setWorldMapTransportSpeed',
  'resetWorldMapTransportSpeed',
  'getWorldMapEditState',
  'applyWorldMapEdit',
  'undoWorldMapEdit',
  'redoWorldMapEdit',
  'resetWorldMapEditSession',
  'exportWorldMap',
  'stageWorldMapImport',
  'confirmWorldMapOverwrite',
  'commitWorldMapImport',
  'cancelWorldMapImport',
  'saveWorldMapBackup',
  'copyWorldMapPlaceToGlobal',
  'copyGlobalTemplateToWorldMapPlace',
] as const satisfies ReadonlyArray<keyof WorldMapApi>;

/**
 * The single integration (non-B16) method the 2D page binds, kept apart from WORLD_MAP_API_METHODS so that
 * the pinned "UI binds no Pre-M14 integration method except this one read" rule stays explicit and tested.
 */
export const WORLD_MAP_CAPABILITY_API_METHODS = [
  'loadWorldMapRendererView',
] as const satisfies ReadonlyArray<keyof WorldMapApi>;

/**
 * CR-07: the spatial scene methods of the 2D page. Kept apart from WORLD_MAP_API_METHODS (the pinned
 * B16 UI surface) like the capability read: `load` is a read, `save` runs only on an explicit Save.
 */
export const WORLD_MAP_SPATIAL_API_METHODS = [
  'loadWorldMapSpatialScene',
  'saveWorldMapSpatialScene',
] as const satisfies ReadonlyArray<keyof WorldMapApi>;

/** The API exposed by the preload script (window.hairuiboAPI). */
export function getWorldMapApi(): WorldMapApi {
  return (window as unknown as { hairuiboAPI: WorldMapApi }).hairuiboAPI;
}

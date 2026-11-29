/**
 * World Map IPC contracts — M08-B16
 *
 * Typed request / response payloads for the hairuibo:worldmap:* channels.
 *
 * Rules enforced by this contract:
 * - Every request carries the Project id; the main process rejects an id that is
 *   not the ACTIVE project (cross-project requests never reach a service).
 * - Only business operations exist: no SQL, no raw rows, no file paths.
 *   Import takes JSON TEXT; export returns JSON TEXT plus a file-name HINT.
 * - Truth stays in Service / DB. The Renderer holds selections, filters and view
 *   state only.
 */

import type {
  CopyGlobalToPlaceInput,
  CopyGlobalToPlaceResult,
  CopyPlaceToGlobalInput,
  CopyPlaceToGlobalResult,
  CreateWorldMapInput,
  ElevationMapping,
  MapEditRequest,
  MapEditSessionState,
  MapImportDecision,
  MapImportPlan,
  MapImportResult,
  MapOverwriteConfirmation,
  Place,
  PlaceSearchInput,
  PlaceSearchResult,
  RouteSummaryWithEta,
  SetTransportSpeedInput,
  TransportMode,
  TransportSpeedProfileEntry,
  TransportSpeedTable,
  WorldMap,
  WorldMapEditApplyResult,
  WorldMapEditStepResult,
  WorldMapExportFile,
  WorldMapLimits,
  WorldMapRouteDetail,
  WorldMapTerrainRegionView,
  LocationMapTransform,
  MapFeatureResolution,
  SamplingRecipeAuthoring,
  TerrainIntegrationDescriptor,
  TerrainPlacement,
  TerrainViewMode,
  TerrainVersionHistoricalView,
  TerrainValidationReport,
  WorldMapRendererLoad,
  SpatialObject,
  SpatialSceneSnapshot,
  WorldMapWorkLink,
  TerrainNormalizeResult,
  TerrainSourceBindingView,
  TerrainSourceInspection,
  WorldMapTerrainSourcesView,
} from '@hairuibo/shared-types';

// ---- Request types -----------------------------------------------------------

/** Every World Map request names its Project. */
export interface WorldMapProjectScopedRequest {
  readonly projectId: string;
}

export type WorldMapListRequest = WorldMapProjectScopedRequest;

export type WorldMapLimitsRequest = WorldMapProjectScopedRequest;

export interface WorldMapGetRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export type WorldMapCreateRequest = CreateWorldMapInput;

export interface WorldMapPlaceListRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export type WorldMapPlaceSearchRequest = PlaceSearchInput;

export interface WorldMapRouteListRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapRouteGetRequest extends WorldMapProjectScopedRequest {
  readonly routeId: string;
}

export interface WorldMapTerrainRegionsRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export type WorldMapTransportTableRequest = WorldMapProjectScopedRequest;

export type WorldMapTransportSetRequest = SetTransportSpeedInput;

export interface WorldMapTransportResetRequest extends WorldMapProjectScopedRequest {
  readonly transportMode: TransportMode;
}

export interface WorldMapEditScopeRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapEditApplyRequest extends WorldMapEditScopeRequest {
  readonly edit: MapEditRequest;
}

export interface WorldMapExportRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  /**
   * CR-04 B14: embed the verified bytes of every asset dependency (a self-contained package). Default
   * false: the package then carries exact dependency records only and says it is not self-contained.
   */
  readonly includeAssetBytes?: boolean;
}

/**
 * CR-08 L3: save a package the application produced (the backup of a map an import overwrote) as a file.
 * Main validates the package like an import would, asks the user for the destination in the native save dialog
 * and writes it; the Renderer never sees or chooses a path.
 */
export interface WorldMapBackupSaveRequest extends WorldMapProjectScopedRequest {
  /** The package JSON TEXT (the `replacedBackup` of an import result, serialized). */
  readonly packageJson: string;
}

/** What happened to a backup save. SAVED is only reported after the file was written and read back. */
export type WorldMapBackupSaveResult =
  | {
      readonly status: 'SAVED';
      /** The chosen file's NAME only (never its path). */
      readonly fileName: string;
      readonly bytes: number;
      readonly contentHash: string;
    }
  | { readonly status: 'CANCELLED' };

export interface WorldMapImportStageRequest extends WorldMapProjectScopedRequest {
  /** The package file's JSON TEXT (read by the Renderer from a user-chosen file). */
  readonly packageJson: string;
}

export interface WorldMapImportStagingRequest extends WorldMapProjectScopedRequest {
  readonly stagingId: string;
}

export interface WorldMapImportCommitRequest extends WorldMapImportStagingRequest {
  readonly decision: MapImportDecision;
}

export type WorldMapPlaceCopyToGlobalRequest = CopyPlaceToGlobalInput;

export type WorldMapPlaceCopyFromGlobalRequest = CopyGlobalToPlaceInput;

// ---- Pre-M14 integration reservation (metadata only; no renderer, no mesh) ----

/** Load one World Map for a renderer: map, frames, terrain metadata, capabilities. */
export interface WorldMapRendererLoadRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

/** CR-07: load the persisted spatial scene of one map (read-only). */
export interface WorldMapSpatialLoadRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

/**
 * CR-07: explicit Save of the whole spatial scene of one map. `expectedRevision` is the revision the
 * draft was loaded/saved at; a different current revision is rejected (nothing changes).
 */
export interface WorldMapSpatialSaveRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly expectedRevision: number;
  readonly objects: readonly SpatialObject[];
}

/**
 * terrain-get. Default (viewMode absent or CURRENT_LIVE): the live descriptor, exactly as before.
 * With viewMode HISTORICAL_VERSION and a terrainVersionId the response ALSO carries `historicalView`:
 * the selected version's own sources, recipe and Placement snapshot. Selecting a historical version is
 * read-only: it never changes the current version, the live Placement or the live ElevationMapping.
 */
export interface WorldMapTerrainGetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
  readonly viewMode?: TerrainViewMode;
  /** Required with HISTORICAL_VERSION, refused otherwise. */
  readonly terrainVersionId?: string;
}

/**
 * The live descriptor (unchanged; always the CURRENT_LIVE state) plus, only when a historical version
 * was requested, that version's historical view. A consumer showing a historical version must use
 * `historicalView` exclusively and ignore the live fields.
 */
export interface WorldMapTerrainGetResponse extends TerrainIntegrationDescriptor {
  readonly historicalView?: TerrainVersionHistoricalView;
}

/** Explicit validation: re-reads the source files (size + SHA-256). */
export interface WorldMapTerrainValidateRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

/** Store the map ↔ terrain placement; null restores the identity placement. */
export interface WorldMapTerrainPlacementSetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
  readonly placement: TerrainPlacement | null;
}

/** Selection: MapFeatureId (= PlaceId, B09) → canonical entity. */
export interface WorldMapFeatureResolveRequest extends WorldMapProjectScopedRequest {
  readonly featureId: string;
}

export interface WorldMapLocationTransformRequest extends WorldMapProjectScopedRequest {
  readonly locationId: string;
}

/** workId = a Portfolio work = a t_story id of the same project. */
export interface WorldMapWorkLinkSetRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly workId: string;
}

export interface WorldMapWorkLinkClearRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapListByWorkRequest extends WorldMapProjectScopedRequest {
  readonly workId: string;
}

// ---- Pre-M14 terrain binding bridge (sources are named by Asset id, never by path) ----

/** Validate an imported project Asset as a terrain source (re-reads the file; read-only). */
export interface WorldMapSourceInspectRequest extends WorldMapProjectScopedRequest {
  readonly assetId: string;
}

export interface WorldMapSourceBindRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly assetId: string;
}

export interface WorldMapSourceUnbindRequest extends WorldMapProjectScopedRequest {
  readonly referenceId: string;
}

export interface WorldMapSourceListRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

/**
 * Metadata normalization of the bound sources. For an already NORMALIZED terrain the request
 * must carry the current TerrainVersion id the caller saw (null only for a legacy terrain).
 */
export interface WorldMapTerrainNormalizeRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly expectedCurrentVersionId?: string | null;
  /**
   * CR-02a: sampling parameters for the heightmap source of the version this call creates. Main
   * completes the recipe from the pinned source and stores it atomically with the version.
   */
  readonly samplingRecipe?: SamplingRecipeAuthoring;
}

export interface WorldMapSourceUnbindResponse {
  readonly removed: boolean;
}

// ---- Pre-M14 R-6: heightmap elevation mapping ----

export interface WorldMapElevationMappingGetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
}

export interface WorldMapElevationMappingSetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
  readonly mapping: ElevationMapping;
}

export interface WorldMapElevationMappingClearRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
}

/** The terrain's elevation mapping; null = not set (a heightmap has no real meters yet). */
export interface WorldMapElevationMappingView {
  readonly terrainId: string;
  readonly mapping: ElevationMapping | null;
}

// ---- Pre-M14 R-13: 2D background / reference images (Asset ids only) ----

export interface WorldMapBackgroundGetRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapBackgroundSetRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly assetId: string;
}

export interface WorldMapBackgroundClearRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapReferenceListRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}

export interface WorldMapReferenceAddRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly assetId: string;
}

export interface WorldMapReferenceRemoveRequest extends WorldMapProjectScopedRequest {
  readonly referenceId: string;
}

/** An image Asset bound to a map as background or reference. */
export interface WorldMapImageBinding {
  readonly referenceId: string;
  readonly assetId: string;
  readonly worldMapId: string;
  readonly role: 'BACKGROUND' | 'REFERENCE';
  readonly context: Record<string, unknown> | null;
  readonly createdAt: string;
}

export interface WorldMapBackgroundView {
  readonly worldMapId: string;
  readonly background: WorldMapImageBinding | null;
}

export interface WorldMapReferenceListResponse {
  readonly worldMapId: string;
  readonly records: readonly WorldMapImageBinding[];
}

export interface WorldMapImageUnbindResponse {
  readonly removed: boolean;
}

// ---- Response types -------------------------------------------------------------

export interface WorldMapListResponse {
  readonly records: readonly WorldMap[];
}

export interface WorldMapPlaceListResponse {
  readonly records: readonly Place[];
}

export interface WorldMapRouteListResponse {
  readonly records: readonly RouteSummaryWithEta[];
}

export interface WorldMapTerrainRegionsResponse {
  readonly records: readonly WorldMapTerrainRegionView[];
}

export interface WorldMapTransportResetResponse {
  readonly removed: boolean;
}

export interface WorldMapImportCancelResponse {
  readonly cancelled: boolean;
}

export interface WorldMapWorkLinkClearResponse {
  readonly removed: boolean;
}

// ---- Channel → request / response maps --------------------------------------------

export interface WorldMapIpcRequestMap {
  'hairuibo:worldmap:list': WorldMapListRequest;
  'hairuibo:worldmap:get': WorldMapGetRequest;
  'hairuibo:worldmap:create': WorldMapCreateRequest;
  'hairuibo:worldmap:limits': WorldMapLimitsRequest;
  'hairuibo:worldmap:place-list': WorldMapPlaceListRequest;
  'hairuibo:worldmap:place-search': WorldMapPlaceSearchRequest;
  'hairuibo:worldmap:route-list': WorldMapRouteListRequest;
  'hairuibo:worldmap:route-get': WorldMapRouteGetRequest;
  'hairuibo:worldmap:terrain-regions': WorldMapTerrainRegionsRequest;
  'hairuibo:worldmap:transport-table': WorldMapTransportTableRequest;
  'hairuibo:worldmap:transport-set': WorldMapTransportSetRequest;
  'hairuibo:worldmap:transport-reset': WorldMapTransportResetRequest;
  'hairuibo:worldmap:edit-state': WorldMapEditScopeRequest;
  'hairuibo:worldmap:edit-apply': WorldMapEditApplyRequest;
  'hairuibo:worldmap:edit-undo': WorldMapEditScopeRequest;
  'hairuibo:worldmap:edit-redo': WorldMapEditScopeRequest;
  'hairuibo:worldmap:edit-reset': WorldMapEditScopeRequest;
  'hairuibo:worldmap:export': WorldMapExportRequest;
  'hairuibo:worldmap:import-stage': WorldMapImportStageRequest;
  'hairuibo:worldmap:import-confirm-overwrite': WorldMapImportStagingRequest;
  'hairuibo:worldmap:import-commit': WorldMapImportCommitRequest;
  'hairuibo:worldmap:import-cancel': WorldMapImportStagingRequest;
  'hairuibo:worldmap:backup-save': WorldMapBackupSaveRequest;
  'hairuibo:worldmap:place-copy-to-global': WorldMapPlaceCopyToGlobalRequest;
  'hairuibo:worldmap:place-copy-from-global': WorldMapPlaceCopyFromGlobalRequest;
  'hairuibo:worldmap:renderer-load': WorldMapRendererLoadRequest;
  'hairuibo:worldmap:spatial-load': WorldMapSpatialLoadRequest;
  'hairuibo:worldmap:spatial-save': WorldMapSpatialSaveRequest;
  'hairuibo:worldmap:terrain-get': WorldMapTerrainGetRequest;
  'hairuibo:worldmap:terrain-validate': WorldMapTerrainValidateRequest;
  'hairuibo:worldmap:terrain-placement-set': WorldMapTerrainPlacementSetRequest;
  'hairuibo:worldmap:feature-resolve': WorldMapFeatureResolveRequest;
  'hairuibo:worldmap:location-transform': WorldMapLocationTransformRequest;
  'hairuibo:worldmap:work-link-set': WorldMapWorkLinkSetRequest;
  'hairuibo:worldmap:work-link-clear': WorldMapWorkLinkClearRequest;
  'hairuibo:worldmap:list-by-work': WorldMapListByWorkRequest;
  'hairuibo:worldmap:source-inspect': WorldMapSourceInspectRequest;
  'hairuibo:worldmap:source-bind': WorldMapSourceBindRequest;
  'hairuibo:worldmap:source-unbind': WorldMapSourceUnbindRequest;
  'hairuibo:worldmap:source-list': WorldMapSourceListRequest;
  'hairuibo:worldmap:terrain-normalize': WorldMapTerrainNormalizeRequest;
  'hairuibo:worldmap:elevation-mapping-get': WorldMapElevationMappingGetRequest;
  'hairuibo:worldmap:elevation-mapping-set': WorldMapElevationMappingSetRequest;
  'hairuibo:worldmap:elevation-mapping-clear': WorldMapElevationMappingClearRequest;
  'hairuibo:worldmap:background-get': WorldMapBackgroundGetRequest;
  'hairuibo:worldmap:background-set': WorldMapBackgroundSetRequest;
  'hairuibo:worldmap:background-clear': WorldMapBackgroundClearRequest;
  'hairuibo:worldmap:reference-list': WorldMapReferenceListRequest;
  'hairuibo:worldmap:reference-add': WorldMapReferenceAddRequest;
  'hairuibo:worldmap:reference-remove': WorldMapReferenceRemoveRequest;
}

export interface WorldMapIpcResponseMap {
  'hairuibo:worldmap:list': WorldMapListResponse;
  'hairuibo:worldmap:get': WorldMap;
  'hairuibo:worldmap:create': WorldMap;
  'hairuibo:worldmap:limits': WorldMapLimits;
  'hairuibo:worldmap:place-list': WorldMapPlaceListResponse;
  'hairuibo:worldmap:place-search': PlaceSearchResult;
  'hairuibo:worldmap:route-list': WorldMapRouteListResponse;
  'hairuibo:worldmap:route-get': WorldMapRouteDetail;
  'hairuibo:worldmap:terrain-regions': WorldMapTerrainRegionsResponse;
  'hairuibo:worldmap:transport-table': TransportSpeedTable;
  'hairuibo:worldmap:transport-set': TransportSpeedProfileEntry;
  'hairuibo:worldmap:transport-reset': WorldMapTransportResetResponse;
  'hairuibo:worldmap:edit-state': MapEditSessionState;
  'hairuibo:worldmap:edit-apply': WorldMapEditApplyResult;
  'hairuibo:worldmap:edit-undo': WorldMapEditStepResult;
  'hairuibo:worldmap:edit-redo': WorldMapEditStepResult;
  'hairuibo:worldmap:edit-reset': MapEditSessionState;
  'hairuibo:worldmap:export': WorldMapExportFile;
  'hairuibo:worldmap:import-stage': MapImportPlan;
  'hairuibo:worldmap:import-confirm-overwrite': MapOverwriteConfirmation;
  'hairuibo:worldmap:import-commit': MapImportResult;
  'hairuibo:worldmap:import-cancel': WorldMapImportCancelResponse;
  'hairuibo:worldmap:backup-save': WorldMapBackupSaveResult;
  'hairuibo:worldmap:place-copy-to-global': CopyPlaceToGlobalResult;
  'hairuibo:worldmap:place-copy-from-global': CopyGlobalToPlaceResult;
  'hairuibo:worldmap:renderer-load': WorldMapRendererLoad;
  'hairuibo:worldmap:spatial-load': SpatialSceneSnapshot;
  'hairuibo:worldmap:spatial-save': SpatialSceneSnapshot;
  'hairuibo:worldmap:terrain-get': WorldMapTerrainGetResponse;
  'hairuibo:worldmap:terrain-validate': TerrainValidationReport;
  'hairuibo:worldmap:terrain-placement-set': TerrainIntegrationDescriptor;
  'hairuibo:worldmap:feature-resolve': MapFeatureResolution;
  'hairuibo:worldmap:location-transform': LocationMapTransform;
  'hairuibo:worldmap:work-link-set': WorldMapWorkLink;
  'hairuibo:worldmap:work-link-clear': WorldMapWorkLinkClearResponse;
  'hairuibo:worldmap:list-by-work': WorldMapListResponse;
  'hairuibo:worldmap:source-inspect': TerrainSourceInspection;
  'hairuibo:worldmap:source-bind': TerrainSourceBindingView;
  'hairuibo:worldmap:source-unbind': WorldMapSourceUnbindResponse;
  'hairuibo:worldmap:source-list': WorldMapTerrainSourcesView;
  'hairuibo:worldmap:terrain-normalize': TerrainNormalizeResult;
  'hairuibo:worldmap:elevation-mapping-get': WorldMapElevationMappingView;
  'hairuibo:worldmap:elevation-mapping-set': WorldMapElevationMappingView;
  'hairuibo:worldmap:elevation-mapping-clear': WorldMapElevationMappingView;
  'hairuibo:worldmap:background-get': WorldMapBackgroundView;
  'hairuibo:worldmap:background-set': WorldMapImageBinding;
  'hairuibo:worldmap:background-clear': WorldMapImageUnbindResponse;
  'hairuibo:worldmap:reference-list': WorldMapReferenceListResponse;
  'hairuibo:worldmap:reference-add': WorldMapImageBinding;
  'hairuibo:worldmap:reference-remove': WorldMapImageUnbindResponse;
}

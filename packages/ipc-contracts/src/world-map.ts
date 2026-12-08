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
  readonly includeAssetBytes?: boolean;
}
export interface WorldMapBackupSaveRequest extends WorldMapProjectScopedRequest {
  readonly packageJson: string;
}
export type WorldMapBackupSaveResult =
  | {
      readonly status: 'SAVED';
      readonly fileName: string;
      readonly bytes: number;
      readonly contentHash: string;
    }
  | { readonly status: 'CANCELLED' };
export interface WorldMapImportStageRequest extends WorldMapProjectScopedRequest {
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
export interface WorldMapRendererLoadRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}
export interface WorldMapSpatialLoadRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}
export interface WorldMapSpatialSaveRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly expectedRevision: number;
  readonly objects: readonly SpatialObject[];
}
export interface WorldMapTerrainGetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
  readonly viewMode?: TerrainViewMode;
  readonly terrainVersionId?: string;
}
export interface WorldMapTerrainGetResponse extends TerrainIntegrationDescriptor {
  readonly historicalView?: TerrainVersionHistoricalView;
}
export interface WorldMapTerrainValidateRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
}
export interface WorldMapTerrainPlacementSetRequest extends WorldMapProjectScopedRequest {
  readonly terrainId: string;
  readonly placement: TerrainPlacement | null;
}
export interface WorldMapFeatureResolveRequest extends WorldMapProjectScopedRequest {
  readonly featureId: string;
}
export interface WorldMapLocationTransformRequest extends WorldMapProjectScopedRequest {
  readonly locationId: string;
}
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
export interface WorldMapTerrainNormalizeRequest extends WorldMapProjectScopedRequest {
  readonly worldMapId: string;
  readonly expectedCurrentVersionId?: string | null;
  readonly samplingRecipe?: SamplingRecipeAuthoring;
}
export interface WorldMapSourceUnbindResponse {
  readonly removed: boolean;
}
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
export interface WorldMapElevationMappingView {
  readonly terrainId: string;
  readonly mapping: ElevationMapping | null;
}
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

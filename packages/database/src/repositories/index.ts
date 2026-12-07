export { RepositoryBase } from './repository-base';
export type { BaseEntity, FindManyOptions, FindManyResult } from './repository-base';
export { generateUuid, isValidUuid } from './uuid';
export { nowIso, toIso, fromIso, isValidIso } from './timestamp';

export { LocationRepository } from './location-repository';
export type { LocationRow, FindByProjectOptions, FindByProjectResult } from './location-repository';

export { SceneEnvironmentStateRepository } from './scene-environment-state-repository';
export type { SceneEnvironmentStateRow } from './scene-environment-state-repository';

export { SpatialAnchorRepository } from './spatial-anchor-repository';
export type { SpatialAnchorRow } from './spatial-anchor-repository';

export { BlockingPresetRepository } from './blocking-preset-repository';
export type { BlockingPresetRow, BlockingPresetDetail } from './blocking-preset-repository';

// M08-B01: World Spatial Data Foundation
export { WorldMapRepository } from './world-map-repository';
export type {
  WorldMapRow,
  FindWorldMapsByProjectOptions,
  FindWorldMapsByProjectResult,
} from './world-map-repository';

export { RegionRepository } from './region-repository';
export type { RegionRow } from './region-repository';

export { SpatialAreaRepository } from './spatial-area-repository';
export type { SpatialAreaRow } from './spatial-area-repository';

export { SpatialRelationRepository } from './spatial-relation-repository';
export type { SpatialRelationRow } from './spatial-relation-repository';

// M08-B07: Terrain Normalization
export { TerrainRepository } from './terrain-repository';
export type { TerrainRow } from './terrain-repository';

export { TerrainSourceRepository } from './terrain-source-repository';
export type { TerrainSourceRow, CreateTerrainSourceInput } from './terrain-source-repository';

// M08-B08: Terrain Editing
export { TerrainEditRegionRepository } from './terrain-edit-region-repository';
export type {
  TerrainEditRegionRow,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput,
} from './terrain-edit-region-repository';

export { TerrainEditOperationRepository } from './terrain-edit-operation-repository';
export type {
  TerrainEditOperationRow,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput,
} from './terrain-edit-operation-repository';

export { TerrainRegionSemanticsRepository } from './terrain-region-semantics-repository';
export type {
  TerrainRegionSemanticsRow,
  CreateTerrainRegionSemanticsInput,
  UpdateTerrainRegionSemanticsInput,
} from './terrain-region-semantics-repository';

// M08-B09: Place / Landmark / MapFeature
export { PlaceRepository } from './place-repository';
export type { PlaceRow } from './place-repository';

// M08-B11: Route / Waypoint
export { RouteRepository } from './route-repository';
export type { RouteRow, CreateRouteRowInput, UpdateRouteRowInput } from './route-repository';

export { WaypointRepository } from './waypoint-repository';
export type {
  WaypointRow,
  CreateWaypointRowInput,
  UpdateWaypointRowInput,
} from './waypoint-repository';

// M08-B12: Transport Speed Profile
export { TransportSpeedProfileRepository } from './transport-speed-profile-repository';
export type {
  TransportSpeedProfileRow,
  UpsertTransportSpeedRowInput,
} from './transport-speed-profile-repository';

export {
  SceneDpLockRepository,
  SCENE_DP_LOCK_ASPECT_RATIOS,
  resolveAspectRatioDimensions,
} from './scene-dp-lock-repository';
export type {
  SceneDpLockDofStyle,
  SceneDpLockAspectRatio,
  SceneDpLockRow,
  UpsertSceneDpLockInput,
  CopySceneDpLockOptions,
} from './scene-dp-lock-repository';

export { DailiesTakeRepository } from './dailies-take-repository';
export type {
  DailiesTakeScope,
  DailiesTakeSourceKind,
  DailiesIssueMarkerSeverity,
  DailiesIssueMarkerCategory,
  DailiesIssueMarker,
  DailiesTakeRow,
  CreateDailiesTakeInput,
  UpdateDailiesReviewInput,
  LegacyVideoClipInput,
  ImportLegacyClipsResult,
} from './dailies-take-repository';

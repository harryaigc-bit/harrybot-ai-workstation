import type { ElevationMapping, PlaceType, WorldMap } from './index';
export const WORLD_MAP_INTEGRATION_CONTRACT_VERSION = '1.0.0' as const;
export const WORLD_MAP_FRAME_ID = 'WORLD_MAP_LOGICAL_2D' as const;
export const TERRAIN_FRAME_ID = 'TERRAIN_Y_UP' as const;
export type CoordinateFrameId = typeof WORLD_MAP_FRAME_ID | typeof TERRAIN_FRAME_ID;
export type CoordinateAxisMeaning = 'EAST' | 'NORTH' | 'SOUTH' | 'UP';
export interface CoordinateAxisDefinition {
  readonly axis: 'x' | 'y' | 'z';
  readonly meaning: CoordinateAxisMeaning;
}
export interface CoordinateFrameDefinition {
  readonly frameId: CoordinateFrameId;
  readonly unit: 'METER';
  readonly handedness: 'RIGHT_HANDED';
  readonly axes: readonly CoordinateAxisDefinition[];
  readonly elevationAxis: 'y' | 'z';
}
export const WORLD_MAP_COORDINATE_FRAME: CoordinateFrameDefinition = {
  frameId: WORLD_MAP_FRAME_ID,
  unit: 'METER',
  handedness: 'RIGHT_HANDED',
  axes: [
    { axis: 'x', meaning: 'EAST' },
    { axis: 'y', meaning: 'NORTH' },
    { axis: 'z', meaning: 'UP' },
  ],
  elevationAxis: 'z',
};
export const TERRAIN_COORDINATE_FRAME: CoordinateFrameDefinition = {
  frameId: TERRAIN_FRAME_ID,
  unit: 'METER',
  handedness: 'RIGHT_HANDED',
  axes: [
    { axis: 'x', meaning: 'EAST' },
    { axis: 'y', meaning: 'UP' },
    { axis: 'z', meaning: 'SOUTH' },
  ],
  elevationAxis: 'y',
};
export interface MapFramePoint {
  readonly x: number;
  readonly y: number;
  readonly elevation: number | null;
}
export interface TerrainFramePoint {
  readonly x: number;
  readonly y: number | null;
  readonly z: number;
}
export interface TerrainFrameBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}
export const TERRAIN_PLACEMENT_CONTRACT_VERSION = '1.0.0' as const;
export interface TerrainPlacement {
  readonly contractVersion: typeof TERRAIN_PLACEMENT_CONTRACT_VERSION;
  readonly origin: { readonly x: number; readonly y: number; readonly elevation: number };
  readonly rotationDegrees: number;
  readonly scale: number;
}
export const TERRAIN_SOURCE_FORMATS = ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'HEIGHTMAP'] as const;
export type TerrainSourceFormat = (typeof TERRAIN_SOURCE_FORMATS)[number];
export interface TerrainSourceProvenance {
  readonly terrainSourceId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly format: TerrainSourceFormat;
  readonly fileHash: string;
  readonly fileSize: number | null;
  readonly sourceVersion: number | null;
  readonly normalizationVersion: string;
  readonly createdAt: string;
}
export interface TerrainVersion {
  readonly terrainVersionId: string;
  readonly terrainId: string;
  readonly versionNumber: number;
  readonly normalizationVersion: string;
  readonly sourceFingerprint: string;
  readonly canonicalBounds: TerrainFrameBounds | null;
  readonly sources: readonly TerrainSourceProvenance[];
  readonly createdAt: string;
  readonly historical?: TerrainVersionHistoricalFlags;
}
export const TERRAIN_STATUSES = ['PENDING', 'NORMALIZED', 'FAILED'] as const;
export type TerrainIntegrationStatus = (typeof TERRAIN_STATUSES)[number];
export interface TerrainIntegrationDescriptor {
  readonly terrainId: string;
  readonly worldMapId: string;
  readonly status: TerrainIntegrationStatus;
  readonly normalizationVersion: string;
  readonly canonicalBounds: TerrainFrameBounds | null;
  readonly elevationMapping: ElevationMapping | null;
  readonly placement: TerrainPlacement | null;
  readonly placementIsDefault: boolean;
  readonly currentVersion: TerrainVersion | null;
  readonly versions: readonly TerrainVersion[];
  readonly sources: readonly TerrainSourceProvenance[];
}
export const MAP_CAPABILITY_STATES = [
  'NOT_IMPLEMENTED',
  'NOT_CONFIGURED',
  'READY',
  'ERROR',
] as const;
export type MapCapabilityState = (typeof MAP_CAPABILITY_STATES)[number];
export const TERRAIN_VALIDATION_CODES = [
  'INVALID_SOURCE',
  'MISSING_ASSET',
  'VERSION_CONFLICT',
  'UNSUPPORTED_STATE',
] as const;
export type TerrainValidationCode = (typeof TERRAIN_VALIDATION_CODES)[number];
export const TERRAIN_VALIDATION_REASONS = [
  'TERRAIN_NOT_NORMALIZED',
  'TERRAIN_NORMALIZATION_FAILED',
  'SOURCE_NOT_PINNED',
  'PLACEMENT_INVALID',
  'ASSET_GONE',
  'ASSET_VERSION_GONE',
  'ASSET_FILE_MISSING',
  'UNSUPPORTED_FORMAT',
  'PINNED_CONTENT_MISMATCH',
  'ASSET_REPLACED_AFTER_PIN',
  'BOUND_SOURCE_CHANGED',
  'BINDING_CHANGED_AFTER_NORMALIZATION',
] as const;
export type TerrainValidationReason = (typeof TERRAIN_VALIDATION_REASONS)[number];
export type TerrainValidationSeverity = 'ERROR' | 'WARNING';
export interface TerrainValidationIssue {
  readonly code: TerrainValidationCode;
  readonly reason: TerrainValidationReason;
  readonly severity: TerrainValidationSeverity;
  readonly terrainSourceId: string | null;
  readonly assetId: string | null;
  readonly message: string;
}
export const TERRAIN_SOURCE_PROTECTIONS = ['PINNED', 'LEGACY_UNPINNED', 'NO_SOURCES'] as const;
export type TerrainSourceProtection = (typeof TERRAIN_SOURCE_PROTECTIONS)[number];
export interface TerrainValidationReport {
  readonly worldMapId: string;
  readonly terrainId: string | null;
  readonly state: Exclude<MapCapabilityState, 'NOT_IMPLEMENTED'>;
  readonly sourceProtection: TerrainSourceProtection;
  readonly contentVerified: boolean;
  readonly issues: readonly TerrainValidationIssue[];
}
export interface WorldMapRendererCapabilities {
  readonly map2d: 'READY';
  readonly terrainData: Exclude<MapCapabilityState, 'NOT_IMPLEMENTED'>;
  readonly view3d: 'NOT_IMPLEMENTED' | 'READY';
  readonly terrainEditing3d: 'NOT_IMPLEMENTED';
  readonly supportedTerrainSourceFormats: readonly TerrainSourceFormat[];
}
export interface WorldMapRendererLoad {
  readonly contractVersion: typeof WORLD_MAP_INTEGRATION_CONTRACT_VERSION;
  readonly worldMap: WorldMap;
  readonly mapFrame: CoordinateFrameDefinition;
  readonly terrainFrame: CoordinateFrameDefinition;
  readonly terrain: TerrainIntegrationDescriptor | null;
  readonly capabilities: WorldMapRendererCapabilities;
  readonly validation: TerrainValidationReport;
  readonly workId: string | null;
}
export type MapFeatureType = PlaceType;
export type MapFeaturePositionRef =
  | {
      readonly frame: typeof WORLD_MAP_FRAME_ID;
      readonly kind: 'POINT';
      readonly point: MapFramePoint;
    }
  | { readonly frame: typeof WORLD_MAP_FRAME_ID; readonly kind: 'UNPLACED' };
export const MAP_FEATURE_RELATION_KINDS = [
  'IN_REGION',
  'AT_LOCATION',
  'ON_TERRAIN',
  'IN_TERRAIN_REGION',
  'ROUTE_WAYPOINT',
  'LOCATION_SCENE',
] as const;
export type MapFeatureRelationKind = (typeof MAP_FEATURE_RELATION_KINDS)[number];
export interface MapFeatureRelation {
  readonly kind: MapFeatureRelationKind;
  readonly targetId: string;
  readonly ownerId: string | null;
  readonly label: string | null;
}
export interface MapFeatureResolution {
  readonly featureId: string;
  readonly featureType: MapFeatureType;
  readonly worldMapId: string;
  readonly name: string;
  readonly canonical: { readonly entity: 'PLACE'; readonly placeId: string };
  readonly position: MapFeaturePositionRef;
  readonly terrainPoint: TerrainFramePoint | null;
  readonly relations: readonly MapFeatureRelation[];
}
export const LOCATION_MAP_ANCHOR_SOURCES = ['PLACE', 'SPATIAL_AREA'] as const;
export type LocationMapAnchorSource = (typeof LOCATION_MAP_ANCHOR_SOURCES)[number];
export interface LocationMapAnchor {
  readonly source: LocationMapAnchorSource;
  readonly sourceId: string;
  readonly worldMapId: string;
  readonly mapPoint: MapFramePoint | null;
  readonly pointSource: 'POSITION' | 'EXTENT_CENTER' | 'NONE';
  readonly terrainId: string | null;
  readonly placement: TerrainPlacement | null;
  readonly terrainPoint: TerrainFramePoint | null;
}
export interface LocationMapTransform {
  readonly locationId: string;
  readonly locationName: string;
  readonly mapFrame: CoordinateFrameDefinition;
  readonly terrainFrame: CoordinateFrameDefinition;
  readonly anchors: readonly LocationMapAnchor[];
}
export interface WorldMapWorkLink {
  readonly worldMapId: string;
  readonly workId: string;
  readonly linkedAt: string;
}
export interface TerrainAssetUsage {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sourceVersion: number;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly terrainVersionNumber: number;
  readonly isCurrentTerrainVersion: boolean;
}
export type TerrainSourceContentState = 'OK' | 'MISSING' | 'CORRUPTED';
export type TerrainSourcePackageCompleteness =
  | 'SELF_CONTAINED'
  | 'HAS_EXTERNAL_DEPENDENCIES'
  | 'NOT_INSPECTED'
  | 'NOT_APPLICABLE'
  | 'NOT_RECORDED';
export interface TerrainSourceDependencyStatus {
  readonly kind: string;
  readonly uri: string;
  readonly status: 'EMBEDDED' | 'PRESENT' | 'MISSING' | 'UNSAFE';
}
export interface TerrainSourcePackageReport {
  readonly completeness: TerrainSourcePackageCompleteness;
  readonly dependencies: readonly TerrainSourceDependencyStatus[];
}
export interface TerrainSourceAssetVersionRef {
  readonly assetVersionId: string;
  readonly versionNumber: number;
  readonly hashSha256: string;
  readonly sizeBytes: number;
  readonly createdByOperation: string;
}
export interface TerrainSourceInspection {
  readonly assetId: string;
  readonly assetName: string;
  readonly format: TerrainSourceFormat;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly content: {
    readonly state: 'OK';
    readonly sizeBytes: number;
    readonly hashSha256: string;
  };
  readonly currentAssetVersion: TerrainSourceAssetVersionRef | null;
  readonly package: TerrainSourcePackageReport;
  readonly warnings: readonly string[];
}
export type TerrainSourcePinState =
  'PINNED_CURRENT' | 'PINNED_OLDER' | 'LEGACY_UNPINNED' | 'NOT_NORMALIZED';
export interface TerrainSourceBindingView {
  readonly referenceId: string;
  readonly worldMapId: string;
  readonly assetId: string;
  readonly assetName: string | null;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly format: TerrainSourceFormat;
  readonly boundAt: string;
  readonly boundHashSha256: string;
  readonly boundContentIsCurrent: boolean;
  readonly currentAssetVersion: TerrainSourceAssetVersionRef | null;
  readonly content: TerrainSourceContentState;
  readonly pin: {
    readonly state: TerrainSourcePinState;
    readonly terrainVersionId: string | null;
    readonly terrainVersionNumber: number | null;
    readonly pinnedAssetVersionId: string | null;
    readonly pinnedAssetVersionNumber: number | null;
  };
  readonly package: TerrainSourcePackageReport;
}
export interface WorldMapTerrainSourcesView {
  readonly worldMapId: string;
  readonly terrainId: string | null;
  readonly currentTerrainVersionId: string | null;
  readonly bindings: readonly TerrainSourceBindingView[];
}
export interface TerrainNormalizeResult {
  readonly operation: 'NORMALIZED' | 'RENORMALIZED';
  readonly terrain: TerrainIntegrationDescriptor;
  readonly validation: TerrainValidationReport;
}
export const SAMPLING_RECIPE_SCHEMA_VERSION = '1.0.0' as const;
export const SAMPLING_RECIPE_DECODER_ID = 'png-gray-lossless' as const;
export const SAMPLING_RECIPE_DECODER_VERSION = '1.0.0' as const;
export const SAMPLING_RECIPE_MIN_DIMENSION = 2;
export const SAMPLING_RECIPE_MAX_DIMENSION = 257;
export const SAMPLING_SAMPLE_SEMANTICS = ['PIXEL_CENTER', 'PIXEL_EDGE'] as const;
export type SamplingSampleSemantics = (typeof SAMPLING_SAMPLE_SEMANTICS)[number];
export const SAMPLING_ROW_AXES = ['+Z', '-Z'] as const;
export type SamplingRowAxis = (typeof SAMPLING_ROW_AXES)[number];
export interface SamplingRecipe {
  readonly recipeSchemaVersion: typeof SAMPLING_RECIPE_SCHEMA_VERSION;
  readonly source: {
    readonly assetId: string;
    readonly assetVersionId: string;
    readonly sha256: string;
    readonly sizeBytes: number;
    readonly format: 'PNG';
    readonly bitDepth: 8 | 16;
    readonly width: number;
    readonly height: number;
  };
  readonly decoder: {
    readonly id: typeof SAMPLING_RECIPE_DECODER_ID;
    readonly version: string;
    readonly interlace: 'NONE';
    readonly endianness: 'BIG';
  };
  readonly grid: {
    readonly sampleSemantics: SamplingSampleSemantics;
    readonly columns: number;
    readonly rows: number;
    readonly spacingX: number;
    readonly spacingZ: number;
    readonly horizontalUnit: 'METER';
    readonly origin: { readonly x: number; readonly z: number };
    readonly columnAxis: '+X';
    readonly rowAxis: SamplingRowAxis;
  };
  readonly elevation: {
    readonly mapping: ElevationMapping;
    readonly outputFrame: 'TERRAIN_LOCAL_Y';
    readonly verticalDatum: 'TERRAIN_LOCAL_ZERO';
    readonly placementElevationApplied: false;
  };
  readonly noData: { readonly policy: 'NONE' };
}
export interface SamplingRecipeAuthoring {
  readonly sampleSemantics: SamplingSampleSemantics;
  readonly spacingX: number;
  readonly spacingZ: number;
  readonly origin: { readonly x: number; readonly z: number };
  readonly rowAxis: SamplingRowAxis;
  readonly elevationMapping: ElevationMapping;
  readonly expectedSource?: {
    readonly assetId: string;
    readonly assetVersionId: string;
    readonly sha256: string;
    readonly sizeBytes: number;
  };
}
export const TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION = '1.0.0' as const;
export interface TerrainPlacementSnapshot {
  readonly snapshotId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly snapshotSchemaVersion: typeof TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION;
  readonly placement: TerrainPlacement;
  readonly capturedAsDefaultIdentity: boolean;
  readonly snapshotHash: string;
  readonly capturedAt: string;
}
export type TerrainViewMode = 'CURRENT_LIVE' | 'HISTORICAL_VERSION';
export const TERRAIN_HISTORICAL_BLOCKERS = [
  'HISTORICAL_SNAPSHOT_MISSING',
  'SAMPLING_RECIPE_MISSING',
  'SOURCE_VERSION_GONE',
  'SOURCE_RECORD_MISMATCH',
  'HISTORICAL_INTEGRITY_FAILED',
] as const;
export type TerrainHistoricalBlocker = (typeof TERRAIN_HISTORICAL_BLOCKERS)[number];
export interface TerrainVersionHistoricalFlags {
  readonly placementSnapshot: 'RECORDED' | 'MISSING';
  readonly samplingRecipe: 'RECORDED' | 'MISSING' | 'NOT_APPLICABLE';
}
export interface TerrainHistoricalSourceState {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly format: TerrainSourceFormat;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly availability: 'AVAILABLE' | 'SOURCE_VERSION_GONE' | 'SOURCE_RECORD_MISMATCH';
}
export type TerrainHistoricalPlacement =
  | { readonly status: 'RECORDED'; readonly snapshot: TerrainPlacementSnapshot }
  | { readonly status: 'MISSING'; readonly blocker: 'HISTORICAL_SNAPSHOT_MISSING' }
  | {
      readonly status: 'INTEGRITY_FAILED';
      readonly blocker: 'HISTORICAL_INTEGRITY_FAILED';
      readonly errorCode: string;
    };
export type TerrainHistoricalSamplingRecipe =
  | {
      readonly status: 'RECORDED';
      readonly recipe: SamplingRecipe;
      readonly recipeId: string;
      readonly parametersId: string;
      readonly recipeSchemaVersion: string;
      readonly createdAt: string;
    }
  | { readonly status: 'MISSING'; readonly blocker: 'SAMPLING_RECIPE_MISSING' }
  | { readonly status: 'NOT_APPLICABLE' }
  | {
      readonly status: 'INTEGRITY_FAILED';
      readonly blocker: 'HISTORICAL_INTEGRITY_FAILED';
      readonly errorCode: string;
    };
export interface TerrainVersionHistoricalView {
  readonly viewMode: 'HISTORICAL_VERSION';
  readonly terrainId: string;
  readonly terrainVersion: TerrainVersion;
  readonly sources: readonly TerrainHistoricalSourceState[];
  readonly placement: TerrainHistoricalPlacement;
  readonly samplingRecipe: TerrainHistoricalSamplingRecipe;
  readonly readiness: {
    readonly geometryInputsReady: boolean;
    readonly placementReady: boolean;
    readonly historicalAppearanceReady: boolean;
    readonly blockers: readonly TerrainHistoricalBlocker[];
  };
}

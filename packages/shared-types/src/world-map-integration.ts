// ============================================================================
// Pre-M14: World Map integration contracts (future 3D renderer reservation)
//
// Stable contracts that let a FUTURE 3D map renderer and the M14 UI attach to the
// ONE canonical World Map data model without redesigning it:
//   - coordinate frames + terrain placement (map frame ↔ terrain frame)
//   - terrain source provenance pinned to an Asset VERSION
//   - terrain version identity (old references stay valid after a source is replaced)
//   - map feature resolution (B09: Place IS the MapFeature, MapFeatureId = PlaceId)
//   - location → map transform
//   - renderer load / capability / validation shapes
//   - Portfolio work ↔ World Map association
//
// BOUNDARY: contracts only. No renderer, no mesh, no terrain editing, no 3D preview.
// The capability values below state truthfully that 3D viewing and 3D terrain
// editing are NOT_IMPLEMENTED; nothing may report them as READY until a real
// 3D engine exists.
// ============================================================================

import type { ElevationMapping, PlaceType, WorldMap } from './index';

export const WORLD_MAP_INTEGRATION_CONTRACT_VERSION = '1.0.0' as const;

// ---- Coordinate frames ----------------------------------------------------------

/** The World Map frame: LOGICAL_2D, x = east, y = north, meters (B01). */
export const WORLD_MAP_FRAME_ID = 'WORLD_MAP_LOGICAL_2D' as const;
/** The terrain frame: B07 canonical, right-handed, Y-up, meters. */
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
  /** Positive direction of each axis. */
  readonly axes: readonly CoordinateAxisDefinition[];
  /** Axis that carries elevation. */
  readonly elevationAxis: 'y' | 'z';
}

/**
 * World Map frame. Horizontal x (east) / y (north); an optional SpatialPosition.z is
 * elevation in meters (B01: "3D extension points reserved (z optional)").
 */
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

/**
 * Terrain frame (B07 canonical: meters, Y-up). Horizontal x (east) / z (north-south),
 * elevation y. Right-handed with x = east and y = up means +z points SOUTH (the glTF 2.0
 * convention), so a point north of the terrain origin has a NEGATIVE terrain z.
 */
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

/** A point in the World Map frame (meters). elevation is null when unknown. */
export interface MapFramePoint {
  readonly x: number;
  readonly y: number;
  readonly elevation: number | null;
}

/** A point in the terrain frame (meters). y (elevation) is null when unknown. */
export interface TerrainFramePoint {
  readonly x: number;
  readonly y: number | null;
  readonly z: number;
}

/** Axis-aligned bounds in the terrain frame (same shape as B07 TerrainCanonicalBounds). */
export interface TerrainFrameBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export const TERRAIN_PLACEMENT_CONTRACT_VERSION = '1.0.0' as const;

/**
 * Transform metadata: where a terrain sits on its World Map.
 *
 * map → terrain:  translate by -origin, rotate by -rotationDegrees, divide by scale,
 *                 then terrain.x = east, terrain.z = -north, terrain.y = elevation.
 * terrain → map:  the exact inverse.
 *
 * Stored per terrain (t_terrain.placement_json). No stored value = the identity
 * placement (origin 0/0/0, rotation 0, scale 1).
 */
export interface TerrainPlacement {
  readonly contractVersion: typeof TERRAIN_PLACEMENT_CONTRACT_VERSION;
  /** Map-frame position of the terrain-frame origin; elevation in meters. */
  readonly origin: { readonly x: number; readonly y: number; readonly elevation: number };
  /** Rotation of the terrain frame about the up axis, degrees, counter-clockwise seen from above. */
  readonly rotationDegrees: number;
  /** Map meters per terrain meter (> 0). */
  readonly scale: number;
}

// ---- Terrain sources, versions --------------------------------------------------

/** Supported future terrain source formats (identical to the B06 adapter ids). */
export const TERRAIN_SOURCE_FORMATS = ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'HEIGHTMAP'] as const;
export type TerrainSourceFormat = (typeof TERRAIN_SOURCE_FORMATS)[number];

/**
 * Provenance of one terrain source: which Asset VERSION a terrain version was derived
 * from. The pinned asset version keeps its own storage path and hash, so replacing the
 * Asset later never changes what this record points to.
 *
 * Legacy terrains (normalized before version pinning existed, or imported from a B14
 * package) have no version rows: their sources are reported with terrainVersionId,
 * assetVersionId, fileSize and sourceVersion = null (validation: SOURCE_NOT_PINNED).
 */
export interface TerrainSourceProvenance {
  /** Provenance row id (t_terrain_version_source.id; legacy: t_terrain_source.id). */
  readonly terrainSourceId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly format: TerrainSourceFormat;
  /** SHA-256 of the source content at normalization time. */
  readonly fileHash: string;
  readonly fileSize: number | null;
  /** Version number of the pinned asset version (null when not pinned). */
  readonly sourceVersion: number | null;
  readonly normalizationVersion: string;
  readonly createdAt: string;
}

/** Immutable identity of one normalization result of a terrain. */
export interface TerrainVersion {
  readonly terrainVersionId: string;
  readonly terrainId: string;
  /** 1-based, increasing per terrain. */
  readonly versionNumber: number;
  readonly normalizationVersion: string;
  /** SHA-256 over the sources' (type, format, content hash), sorted. ID-free. */
  readonly sourceFingerprint: string;
  readonly canonicalBounds: TerrainFrameBounds | null;
  readonly sources: readonly TerrainSourceProvenance[];
  readonly createdAt: string;
  /** CR-02a: which historical records exist for this version. */
  readonly historical?: TerrainVersionHistoricalFlags;
}

export const TERRAIN_STATUSES = ['PENDING', 'NORMALIZED', 'FAILED'] as const;
export type TerrainIntegrationStatus = (typeof TERRAIN_STATUSES)[number];

/** Everything a renderer may know about a terrain — metadata only, never mesh data. */
export interface TerrainIntegrationDescriptor {
  readonly terrainId: string;
  readonly worldMapId: string;
  readonly status: TerrainIntegrationStatus;
  readonly normalizationVersion: string;
  readonly canonicalBounds: TerrainFrameBounds | null;
  readonly elevationMapping: ElevationMapping | null;
  /** null only when the stored placement no longer validates (validation: PLACEMENT_INVALID). */
  readonly placement: TerrainPlacement | null;
  /** true when no placement is stored and the identity placement applies. */
  readonly placementIsDefault: boolean;
  /** Latest version; null for legacy terrains and terrains that never normalized. */
  readonly currentVersion: TerrainVersion | null;
  /** Every version, oldest first. Older versions stay readable after replacement. */
  readonly versions: readonly TerrainVersion[];
  /** Sources of the current version (legacy terrains: the unpinned t_terrain_source rows). */
  readonly sources: readonly TerrainSourceProvenance[];
}

// ---- Capability states, validation -----------------------------------------------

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

/** Machine-readable detail of a validation issue, grouped by code. */
export const TERRAIN_VALIDATION_REASONS = [
  // UNSUPPORTED_STATE
  'TERRAIN_NOT_NORMALIZED',
  'TERRAIN_NORMALIZATION_FAILED',
  'SOURCE_NOT_PINNED',
  'PLACEMENT_INVALID',
  // MISSING_ASSET
  'ASSET_GONE',
  'ASSET_VERSION_GONE',
  'ASSET_FILE_MISSING',
  // INVALID_SOURCE
  'UNSUPPORTED_FORMAT',
  'PINNED_CONTENT_MISMATCH',
  // VERSION_CONFLICT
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

/**
 * How well a terrain's sources are protected against replacement:
 * PINNED = every current source is pinned to an asset version (old bytes stay addressable);
 * LEGACY_UNPINNED = at least one source has no pin (normalized before pinning existed, or
 * imported from a B14 package) — NOT version-protected; NO_SOURCES = nothing to protect.
 */
export const TERRAIN_SOURCE_PROTECTIONS = ['PINNED', 'LEGACY_UNPINNED', 'NO_SOURCES'] as const;
export type TerrainSourceProtection = (typeof TERRAIN_SOURCE_PROTECTIONS)[number];

/**
 * Terrain data state of a World Map:
 * NOT_CONFIGURED = no normalized terrain; READY = normalized and no ERROR issue;
 * ERROR = at least one ERROR issue. Never NOT_IMPLEMENTED (that value is reserved for
 * features that do not exist, see WorldMapRendererCapabilities).
 */
export interface TerrainValidationReport {
  readonly worldMapId: string;
  readonly terrainId: string | null;
  readonly state: Exclude<MapCapabilityState, 'NOT_IMPLEMENTED'>;
  readonly sourceProtection: TerrainSourceProtection;
  /**
   * true when the source FILES were re-read and their size + SHA-256 verified
   * (terrain-validate); false for record-level checks only (renderer-load).
   */
  readonly contentVerified: boolean;
  readonly issues: readonly TerrainValidationIssue[];
}

/**
 * What a renderer can do today.
 *
 * `view3d` is the ONLY widened 3D value: 'READY' means exactly "the application can display a read-only
 * terrain preview for a World Map" (CR-06c, DEC-09b). It does not claim 3D editing, model sources, GIS,
 * B14 portability or that every terrain is previewable (per-terrain readiness stays in `terrainData`,
 * `validation` and the preview's own states). Main is the single authority for the value.
 * `terrainEditing3d` is fixed to NOT_IMPLEMENTED: there is no 3D editing.
 */
export interface WorldMapRendererCapabilities {
  readonly map2d: 'READY';
  readonly terrainData: Exclude<MapCapabilityState, 'NOT_IMPLEMENTED'>;
  readonly view3d: 'NOT_IMPLEMENTED' | 'READY';
  readonly terrainEditing3d: 'NOT_IMPLEMENTED';
  /** Source formats the import/validation pipeline accepts (B06 adapters). */
  readonly supportedTerrainSourceFormats: readonly TerrainSourceFormat[];
}

/** Renderer "load" result for one World Map. */
export interface WorldMapRendererLoad {
  readonly contractVersion: typeof WORLD_MAP_INTEGRATION_CONTRACT_VERSION;
  readonly worldMap: WorldMap;
  readonly mapFrame: CoordinateFrameDefinition;
  readonly terrainFrame: CoordinateFrameDefinition;
  readonly terrain: TerrainIntegrationDescriptor | null;
  readonly capabilities: WorldMapRendererCapabilities;
  readonly validation: TerrainValidationReport;
  /** Portfolio work (t_story id) the map belongs to, null when unlinked. */
  readonly workId: string | null;
}

// ---- Map features (B09: Place IS the MapFeature) -------------------------------------

/** Feature type = the Place type (B09). */
export type MapFeatureType = PlaceType;

/** Position reference of a feature in the World Map frame. */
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
  /** Canonical id of the related entity (region, location, terrain, terrain region, waypoint, scene). */
  readonly targetId: string;
  /** Owning id where useful (route of a waypoint), else null. */
  readonly ownerId: string | null;
  readonly label: string | null;
}

/** Selection result: a feature id resolved to its canonical entities. */
export interface MapFeatureResolution {
  readonly featureId: string;
  readonly featureType: MapFeatureType;
  readonly worldMapId: string;
  readonly name: string;
  /** The canonical entity behind the feature (B09: always a Place). */
  readonly canonical: { readonly entity: 'PLACE'; readonly placeId: string };
  readonly position: MapFeaturePositionRef;
  /** Position in the terrain frame when the map has a terrain with a valid placement. */
  readonly terrainPoint: TerrainFramePoint | null;
  readonly relations: readonly MapFeatureRelation[];
}

// ---- Location → map transform -----------------------------------------------------

export const LOCATION_MAP_ANCHOR_SOURCES = ['PLACE', 'SPATIAL_AREA'] as const;
export type LocationMapAnchorSource = (typeof LOCATION_MAP_ANCHOR_SOURCES)[number];

/**
 * One way a Location is anchored on a map. Both existing paths are reported:
 * Place.location_id (B09) and Location.spatial_area_id (B02); neither is hidden or
 * ranked (decision D-1 stays open).
 */
export interface LocationMapAnchor {
  readonly source: LocationMapAnchorSource;
  /** placeId or spatialAreaId. */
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

// ---- Portfolio work ↔ World Map ---------------------------------------------------------

/** A World Map belongs to at most one Portfolio work (t_story); a work may own many maps. */
export interface WorldMapWorkLink {
  readonly worldMapId: string;
  readonly workId: string;
  readonly linkedAt: string;
}

// ---- Asset side: which terrains depend on an Asset ------------------------------------------

/**
 * One terrain version that pinned a version of an Asset. Lets the Asset Engine side
 * identify, for a 3D source: the original Asset, the exact asset version, and the terrain
 * (and World Map) bound to it.
 */
export interface TerrainAssetUsage {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sourceVersion: number;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly terrainVersionNumber: number;
  /** true when this is the terrain's latest version. */
  readonly isCurrentTerrainVersion: boolean;
}

// ---- Terrain source binding bridge (Pre-M14) ---------------------------------------------
//
// Imported project Asset → exact AssetVersion → B06 source binding → B07 metadata
// normalization → TerrainVersion. Metadata only: nothing here converts geometry.

/** State of a source file re-read from the project (size + SHA-256 against the record). */
export type TerrainSourceContentState = 'OK' | 'MISSING' | 'CORRUPTED';

/**
 * Whether a stored original is a complete package. GLTF / GLB / OBJ may reference sibling
 * files; NOT_RECORDED = imported before the G-05 pipeline recorded dependencies.
 */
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

/** An exact Asset version (null on a legacy Asset that never recorded one). */
export interface TerrainSourceAssetVersionRef {
  readonly assetVersionId: string;
  readonly versionNumber: number;
  readonly hashSha256: string;
  readonly sizeBytes: number;
  readonly createdByOperation: string;
}

/** source-inspect: can this project Asset be bound as a terrain source? (read-only) */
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
  /** The version a normalization would pin now (null: a legacy Asset; pinning records one). */
  readonly currentAssetVersion: TerrainSourceAssetVersionRef | null;
  readonly package: TerrainSourcePackageReport;
  /** B06 validation warnings (e.g. unresolved external resources), Chinese-free codes. */
  readonly warnings: readonly string[];
}

/**
 * How a bound source relates to the current terrain version:
 * PINNED_CURRENT  the current TerrainVersion pins the Asset's current version
 * PINNED_OLDER    the terrain still pins an OLDER version (the Asset was replaced; never auto-updated)
 * LEGACY_UNPINNED the terrain was normalized before pinning existed (not version-protected)
 * NOT_NORMALIZED  not part of the current terrain (no terrain yet, or bound after normalization)
 */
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
  /** SHA-256 of the content when it was bound. */
  readonly boundHashSha256: string;
  /** false when the Asset was replaced after binding (re-bind before normalizing). */
  readonly boundContentIsCurrent: boolean;
  readonly currentAssetVersion: TerrainSourceAssetVersionRef | null;
  /** The Asset's current file, re-read from the project. */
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

/** source-list: every current binding of a World Map with its pin state. */
export interface WorldMapTerrainSourcesView {
  readonly worldMapId: string;
  readonly terrainId: string | null;
  readonly currentTerrainVersionId: string | null;
  readonly bindings: readonly TerrainSourceBindingView[];
}

/** terrain-normalize result: metadata normalization only (no geometry, no preview). */
export interface TerrainNormalizeResult {
  readonly operation: 'NORMALIZED' | 'RENORMALIZED';
  readonly terrain: TerrainIntegrationDescriptor;
  /** Content-verified validation of the result. */
  readonly validation: TerrainValidationReport;
}

// ============================================================================
// Pre-M14 CR-02a: SamplingRecipe v1 and historical Placement snapshots
//
// Both records are immutable children of ONE exact TerrainVersion. Together with the pinned
// AssetVersion sources they let a consumer reconstruct, for a recorded version, (a) the geometry
// INPUTS (exact source bytes + sampling parameters + elevation mapping) and (b) the Placement
// that was in force when that version was created. Neither is ever read from live mutable state
// when an old version is requested.
//
// BOUNDARY: contracts and storage only. No PNG decoder, no mesh, no renderer, no terrain editor.
// Versions created before CR-02a have neither child; they are reported as MISSING, never guessed.
// ============================================================================

export const SAMPLING_RECIPE_SCHEMA_VERSION = '1.0.0' as const;
/** The only decoder contract this recipe version names (lossless grayscale PNG, no resampling). */
export const SAMPLING_RECIPE_DECODER_ID = 'png-gray-lossless' as const;
/** Decoder CONTRACT version: bump when the same bytes could decode to different samples. */
export const SAMPLING_RECIPE_DECODER_VERSION = '1.0.0' as const;
/** Grid size this recipe version can promise to render (the independent Terrain Builder's limit). */
export const SAMPLING_RECIPE_MIN_DIMENSION = 2;
export const SAMPLING_RECIPE_MAX_DIMENSION = 257;

export const SAMPLING_SAMPLE_SEMANTICS = ['PIXEL_CENTER', 'PIXEL_EDGE'] as const;
export type SamplingSampleSemantics = (typeof SAMPLING_SAMPLE_SEMANTICS)[number];
/** '+Z': source row index grows toward terrain +Z (south), row 0 = north edge. '-Z': the opposite. */
export const SAMPLING_ROW_AXES = ['+Z', '-Z'] as const;
export type SamplingRowAxis = (typeof SAMPLING_ROW_AXES)[number];

/**
 * Immutable sampling recipe of one heightmap TerrainVersion (stored canonically; the stored
 * `recipeId` is the SHA-256 of the canonical JSON of exactly this object).
 *
 * Geometry: `grid.origin` is ALWAYS the terrain-local position of source vertex (column 0, row 0).
 * Source column c → x = origin.x + c·spacingX. Source row r → z = origin.z + r·spacingZ for
 * rowAxis '+Z' and z = origin.z − r·spacingZ for '-Z'. Spacings are strictly positive.
 * Elevation: h = ElevationMapping(sample), a height in terrain-local meters above the terrain's
 * own zero. Placement.origin.elevation is NOT part of it (applied exactly once, by Placement).
 */
export interface SamplingRecipe {
  readonly recipeSchemaVersion: typeof SAMPLING_RECIPE_SCHEMA_VERSION;
  readonly source: {
    readonly assetId: string;
    /** Exact pinned AssetVersion; never "current". */
    readonly assetVersionId: string;
    /** Lower-case hex SHA-256 of that version's bytes. */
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
    /** Adam7 is unsupported in this recipe version. */
    readonly interlace: 'NONE';
    /** PNG 16-bit samples are big-endian (never confuse with little-endian R16). */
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
    /** Snapshot of the mapping used for this recipe (later edits of the live mapping never alter it). */
    readonly mapping: ElevationMapping;
    readonly outputFrame: 'TERRAIN_LOCAL_Y';
    readonly verticalDatum: 'TERRAIN_LOCAL_ZERO';
    readonly placementElevationApplied: false;
  };
  readonly noData: { readonly policy: 'NONE' };
}

/**
 * What a caller supplies when it creates a new heightmap TerrainVersion. The source identity,
 * decoder contract and grid size are NOT supplied: Main takes them from the pinned source of the
 * version being created, so a recipe can never name another asset, version or project.
 */
export interface SamplingRecipeAuthoring {
  readonly sampleSemantics: SamplingSampleSemantics;
  readonly spacingX: number;
  readonly spacingZ: number;
  readonly origin: { readonly x: number; readonly z: number };
  readonly rowAxis: SamplingRowAxis;
  readonly elevationMapping: ElevationMapping;
  /** Optional assertion: when present it must equal the pinned source, else the creation fails. */
  readonly expectedSource?: {
    readonly assetId: string;
    readonly assetVersionId: string;
    readonly sha256: string;
    readonly sizeBytes: number;
  };
}

export const TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION = '1.0.0' as const;

/**
 * The Placement in force at the creation of one TerrainVersion. A row exists for every version
 * created since CR-02a; `capturedAsDefaultIdentity` tells an EXPLICIT identity (no placement was
 * stored, identity applied) from a stored one. A version with no row has no historical Placement.
 */
export interface TerrainPlacementSnapshot {
  readonly snapshotId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly snapshotSchemaVersion: typeof TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION;
  readonly placement: TerrainPlacement;
  readonly capturedAsDefaultIdentity: boolean;
  /** SHA-256 over the canonical placement values; verified on every read. */
  readonly snapshotHash: string;
  readonly capturedAt: string;
}

export type TerrainViewMode = 'CURRENT_LIVE' | 'HISTORICAL_VERSION';

/** Why a historical reconstruction (or part of it) is not available. */
export const TERRAIN_HISTORICAL_BLOCKERS = [
  'HISTORICAL_SNAPSHOT_MISSING',
  'SAMPLING_RECIPE_MISSING',
  'SOURCE_VERSION_GONE',
  'SOURCE_RECORD_MISMATCH',
  'HISTORICAL_INTEGRITY_FAILED',
] as const;
export type TerrainHistoricalBlocker = (typeof TERRAIN_HISTORICAL_BLOCKERS)[number];

/** Per-version availability flags carried on TerrainVersion (cheap, no payload). */
export interface TerrainVersionHistoricalFlags {
  readonly placementSnapshot: 'RECORDED' | 'MISSING';
  /** NOT_APPLICABLE: the version has no heightmap source. */
  readonly samplingRecipe: 'RECORDED' | 'MISSING' | 'NOT_APPLICABLE';
}

export interface TerrainHistoricalSourceState {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly format: TerrainSourceFormat;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  /**
   * Record-level check of the pinned AssetVersion (exists, belongs to the asset, asset not purged,
   * hash and size equal the pin). Bytes are verified when read through the exact-version byte API.
   */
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
      /** Hash of the recipe without project-local source ids (survives id remapping). */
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

/**
 * Read-only description of ONE exact TerrainVersion. It reads the selected version's own source
 * pins, its stored recipe and its stored Placement snapshot — never the live Placement, the live
 * ElevationMapping or the current AssetVersion — and never moves the current-version pointer.
 * Availability of this descriptor is NOT renderer readiness: see `readiness`.
 */
export interface TerrainVersionHistoricalView {
  readonly viewMode: 'HISTORICAL_VERSION';
  readonly terrainId: string;
  readonly terrainVersion: TerrainVersion;
  readonly sources: readonly TerrainHistoricalSourceState[];
  readonly placement: TerrainHistoricalPlacement;
  readonly samplingRecipe: TerrainHistoricalSamplingRecipe;
  readonly readiness: {
    /** Recipe recorded and valid, heightmap source record available. */
    readonly geometryInputsReady: boolean;
    readonly placementReady: boolean;
    /** Geometry inputs AND Placement both reconstructable from stored data. */
    readonly historicalAppearanceReady: boolean;
    readonly blockers: readonly TerrainHistoricalBlocker[];
  };
}

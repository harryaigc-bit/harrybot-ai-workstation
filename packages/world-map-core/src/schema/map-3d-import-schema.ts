/**
 * Map 3D Import Schema — M08-B06
 *
 * Pure schema/contract definitions for 3D model and heightmap source import.
 * Defines supported source formats, source types, binding roles, MIME/extension
 * tables, and the normalized source descriptor handed off to B07.
 *
 * Flow: source Asset → format adapter → validation → normalized source
 * descriptor → B07 Terrain Normalization handoff.
 *
 * BOUNDARY: Schema/Contract ONLY.
 * No repository, no service, no IPC, no Renderer, no file system.
 * No terrain mesh generation, no terrain editing, no LOD/chunking,
 * no passability, no MapScale mutation (B04 owns scale).
 */

// ---- Source Formats / Types ----

/**
 * Source formats recognized by B06 adapters.
 * PNG is accepted only as a single-channel grayscale heightmap raster.
 */
export const MAP_3D_SOURCE_FORMATS = ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'PNG'] as const;

export type Map3DSourceFormat = (typeof MAP_3D_SOURCE_FORMATS)[number];

/**
 * Source type classification.
 * MODEL: polygonal 3D model (GLB/GLTF/OBJ/FBX/STL)
 * HEIGHTMAP: 2D raster whose samples encode elevation (PNG grayscale)
 */
export const MAP_3D_SOURCE_TYPES = ['MODEL', 'HEIGHTMAP'] as const;

export type Map3DSourceType = (typeof MAP_3D_SOURCE_TYPES)[number];

/** Adapter identifiers — one adapter per supported source format family */
export const MAP_3D_ADAPTER_IDS = ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'HEIGHTMAP'] as const;

export type Map3DAdapterId = (typeof MAP_3D_ADAPTER_IDS)[number];

export function isMap3DSourceFormat(value: string): value is Map3DSourceFormat {
  return (MAP_3D_SOURCE_FORMATS as readonly string[]).includes(value);
}

export function isMap3DSourceType(value: string): value is Map3DSourceType {
  return (MAP_3D_SOURCE_TYPES as readonly string[]).includes(value);
}

export function isMap3DAdapterId(value: string): value is Map3DAdapterId {
  return (MAP_3D_ADAPTER_IDS as readonly string[]).includes(value);
}

// ---- WorldMap↔Asset Binding Roles (B06) ----

/**
 * AssetReference roles for B06 source bindings.
 * Stored in t_asset_reference with domainType/targetType = WORLD_MAP (same as B05),
 * so existing WorldMap lifecycle remapping applies unchanged.
 *
 * MODEL_3D_SOURCE: the original 3D model source of a WorldMap (at most 1 per WorldMap)
 * HEIGHTMAP_SOURCE: the original heightmap source of a WorldMap (at most 1 per WorldMap)
 */
export const WORLD_MAP_3D_SOURCE_ROLES = ['MODEL_3D_SOURCE', 'HEIGHTMAP_SOURCE'] as const;

export type WorldMap3DSourceRole = (typeof WORLD_MAP_3D_SOURCE_ROLES)[number];

export function isWorldMap3DSourceRole(value: string): value is WorldMap3DSourceRole {
  return (WORLD_MAP_3D_SOURCE_ROLES as readonly string[]).includes(value);
}

/** Map a source type to its binding role */
export function roleForMap3DSourceType(sourceType: Map3DSourceType): WorldMap3DSourceRole {
  return sourceType === 'MODEL' ? 'MODEL_3D_SOURCE' : 'HEIGHTMAP_SOURCE';
}

/**
 * Context key for AssetReference storing the persisted B06 source record.
 * The persisted record never contains IDs (asset/world map/project); those
 * live in the AssetReference columns so lifecycle remapping stays correct.
 */
export const ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE = 'map3dSource' as const;

// ---- Descriptor / Handoff Constants ----

/** Schema version of the normalized source descriptor */
export const MAP_3D_DESCRIPTOR_SCHEMA_VERSION = '1.0.0' as const;

/** Downstream stage that consumes the descriptor */
export const MAP_3D_HANDOFF_TARGET = 'B07_TERRAIN_NORMALIZATION' as const;

/** Handoff status: B06 never normalizes; B07 owns the transition out of PENDING */
export const MAP_3D_HANDOFF_STATUS_PENDING = 'PENDING_NORMALIZATION' as const;

// ---- Limits ----

/** Maximum source size read by B06 adapters (256 MiB) */
export const MAP_3D_SOURCE_MAX_BYTES = 256 * 1024 * 1024;

/** Heightmap dimension bounds (inclusive) */
export const HEIGHTMAP_MIN_DIMENSION = 2;
export const HEIGHTMAP_MAX_DIMENSION = 16384;

/** Heightmap bit depths accepted for single-channel grayscale PNG */
export const HEIGHTMAP_SUPPORTED_BIT_DEPTHS = [8, 16] as const;

export type HeightmapBitDepth = (typeof HEIGHTMAP_SUPPORTED_BIT_DEPTHS)[number];

// ---- MIME / Extension Tables ----

/**
 * Specific MIME types per adapter. A specific MIME claiming a different
 * format than the content signature is a conflict and is rejected.
 */
export const MAP_3D_SPECIFIC_MIME_TYPES: Readonly<Record<Map3DAdapterId, readonly string[]>> = {
  GLB: ['model/gltf-binary'],
  GLTF: ['model/gltf+json'],
  OBJ: ['model/obj', 'application/x-tgif'],
  FBX: ['application/vnd.autodesk.fbx', 'model/vnd.autodesk.fbx', 'model/fbx', 'model/x-fbx'],
  STL: [
    'model/stl',
    'model/x.stl-binary',
    'model/x.stl-ascii',
    'application/sla',
    'application/vnd.ms-pki.stl',
  ],
  HEIGHTMAP: ['image/png'],
};

/**
 * Generic MIME types per adapter. Accepted only when the content signature
 * identifies the format; always reported as a MIME_GENERIC warning.
 */
export const MAP_3D_GENERIC_MIME_TYPES: Readonly<Record<Map3DAdapterId, readonly string[]>> = {
  GLB: ['application/octet-stream'],
  GLTF: ['application/json'],
  OBJ: ['text/plain', 'application/octet-stream'],
  FBX: ['application/octet-stream'],
  STL: ['application/octet-stream', 'text/plain'],
  HEIGHTMAP: [],
};

/** File extensions per adapter (lower-case, with leading dot) */
export const MAP_3D_EXTENSIONS: Readonly<Record<Map3DAdapterId, readonly string[]>> = {
  GLB: ['.glb'],
  GLTF: ['.gltf'],
  OBJ: ['.obj'],
  FBX: ['.fbx'],
  STL: ['.stl'],
  HEIGHTMAP: ['.png'],
};

// ---- Validation Warnings ----

/** Non-fatal validation findings recorded on the descriptor */
export const MAP_3D_WARNING_CODES = [
  'MIME_GENERIC',
  'EXTENSION_MISSING',
  'EXTENSION_UNRECOGNIZED',
  'EXTERNAL_RESOURCE_UNRESOLVED',
  'EXTENSIONS_REQUIRED',
  'BOUNDS_UNAVAILABLE',
  'OBJ_UNKNOWN_STATEMENT',
  'STL_BINARY_HEADER_SOLID',
  'FBX_LEGACY_VERSION',
  'FBX_EXTERNAL_REFERENCES_IGNORED',
  'HEIGHTMAP_INTERLACED',
  'TRAILING_DATA',
] as const;

export type Map3DWarningCode = (typeof MAP_3D_WARNING_CODES)[number];

export interface Map3DValidationWarning {
  readonly code: Map3DWarningCode;
  readonly message: string;
}

export type Map3DValidationStatus = 'VALID' | 'VALID_WITH_WARNINGS';

export interface Map3DValidationSummary {
  readonly status: Map3DValidationStatus;
  readonly warnings: readonly Map3DValidationWarning[];
}

// ---- Descriptor Facts ----

/** Axis-aligned bounds. `space` states how far the numbers can be trusted. */
export interface Map3DSourceBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  /**
   * SOURCE_VERTICES: computed from every vertex in the file (OBJ/STL)
   * MESH_LOCAL_UNTRANSFORMED: union of glTF POSITION accessor min/max,
   *   node transforms NOT applied
   */
  readonly space: 'SOURCE_VERTICES' | 'MESH_LOCAL_UNTRANSFORMED';
}

/**
 * Source unit as declared by the format or file. Metadata only —
 * B06 never writes WorldMap scale (B04) and never infers real-world scale.
 */
export interface Map3DSourceUnit {
  /** e.g. METER, CENTIMETER, INCH, CUSTOM, UNSPECIFIED */
  readonly name: string;
  /** Meters per one source unit, or null when the source does not say */
  readonly metersPerSourceUnit: number | null;
  /** FORMAT_SPEC: fixed by format specification; FILE_METADATA: read from file */
  readonly basis: 'FORMAT_SPEC' | 'FILE_METADATA' | 'UNSPECIFIED';
}

export interface Map3DSourceAxis {
  readonly upAxis: 'X' | 'Y' | 'Z' | null;
  readonly upAxisSign: 1 | -1 | null;
  readonly basis: 'FORMAT_SPEC' | 'FILE_METADATA' | 'UNSPECIFIED';
}

/** Model structure summary. null = not reliably readable for this format. */
export interface Map3DModelSummary {
  readonly encoding: 'BINARY' | 'TEXT';
  readonly meshCount: number | null;
  readonly primitiveCount: number | null;
  readonly vertexCount: number | null;
  readonly triangleCount: number | null;
  readonly materialCount: number | null;
  readonly nodeCount: number | null;
  /** External resources referenced but NOT resolved (B06 never follows them) */
  readonly externalResourceCount: number;
}

export interface Map3DHeightmapSummary {
  readonly rasterFormat: 'PNG';
  readonly width: number;
  readonly height: number;
  readonly bitDepth: HeightmapBitDepth;
  readonly channels: 1;
  readonly colorModel: 'GRAYSCALE';
  readonly interlaced: boolean;
  readonly sampleCount: number;
}

/** Scalar metadata only (no paths, no filenames, no IDs) */
export type Map3DMetadataValue = string | number | boolean | null;

/**
 * Provenance of the original source. The original Asset is read-only:
 * B06 records its content hash so B07+ can prove derived data came from it.
 */
export interface Map3DSourceProvenance {
  readonly origin: 'ORIGINAL_SOURCE';
  readonly immutable: true;
  readonly sourceHashSha256: string;
  readonly sourceSizeBytes: number;
  readonly sourceMimeType: string;
}

/** B06 → B07 handoff marker. B06 never creates a Terrain; terrainId stays null. */
export interface Map3DHandoff {
  readonly target: typeof MAP_3D_HANDOFF_TARGET;
  readonly status: typeof MAP_3D_HANDOFF_STATUS_PENDING;
  readonly terrainId: null;
}

/**
 * Normalized source descriptor — the stable B06 → B07 contract.
 *
 * Deterministic: the same Asset bytes + metadata always produce an identical
 * descriptor (no timestamps, no random values).
 * Identity: sourceAssetId only. Never a physical path or filename.
 */
export interface Map3DNormalizedSourceDescriptor {
  readonly schemaVersion: typeof MAP_3D_DESCRIPTOR_SCHEMA_VERSION;
  readonly sourceAssetId: string;
  readonly sourceFormat: Map3DSourceFormat;
  readonly sourceType: Map3DSourceType;
  readonly adapterId: Map3DAdapterId;
  readonly provenance: Map3DSourceProvenance;
  readonly unit: Map3DSourceUnit;
  readonly axis: Map3DSourceAxis;
  readonly bounds: Map3DSourceBounds | null;
  readonly model: Map3DModelSummary | null;
  readonly heightmap: Map3DHeightmapSummary | null;
  readonly validation: Map3DValidationSummary;
  readonly metadata: Readonly<Record<string, Map3DMetadataValue>>;
  readonly handoff: Map3DHandoff;
}

/**
 * Persisted form stored in AssetReference.context under
 * ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE. Identical to the descriptor
 * minus sourceAssetId, which is rehydrated from t_asset_reference.asset_id.
 */
export type Map3DPersistedSourceRecord = Omit<Map3DNormalizedSourceDescriptor, 'sourceAssetId'>;

/** Strip identity fields for persistence */
export function toMap3DPersistedSourceRecord(
  descriptor: Map3DNormalizedSourceDescriptor,
): Map3DPersistedSourceRecord {
  return {
    schemaVersion: descriptor.schemaVersion,
    sourceFormat: descriptor.sourceFormat,
    sourceType: descriptor.sourceType,
    adapterId: descriptor.adapterId,
    provenance: descriptor.provenance,
    unit: descriptor.unit,
    axis: descriptor.axis,
    bounds: descriptor.bounds,
    model: descriptor.model,
    heightmap: descriptor.heightmap,
    validation: descriptor.validation,
    metadata: descriptor.metadata,
    handoff: descriptor.handoff,
  };
}

/** Rehydrate a descriptor from its persisted record and the reference's asset_id */
export function fromMap3DPersistedSourceRecord(
  record: Map3DPersistedSourceRecord,
  sourceAssetId: string,
): Map3DNormalizedSourceDescriptor {
  return {
    schemaVersion: record.schemaVersion,
    sourceAssetId,
    sourceFormat: record.sourceFormat,
    sourceType: record.sourceType,
    adapterId: record.adapterId,
    provenance: record.provenance,
    unit: record.unit,
    axis: record.axis,
    bounds: record.bounds,
    model: record.model,
    heightmap: record.heightmap,
    validation: record.validation,
    metadata: record.metadata,
    handoff: record.handoff,
  };
}

/**
 * Structural check of a persisted record read back from the database.
 * Guards against corrupted or foreign context JSON.
 */
export function isMap3DPersistedSourceRecord(value: unknown): value is Map3DPersistedSourceRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  const provenance = r['provenance'] as Record<string, unknown> | null | undefined;
  const handoff = r['handoff'] as Record<string, unknown> | null | undefined;
  const validation = r['validation'] as Record<string, unknown> | null | undefined;
  return (
    r['schemaVersion'] === MAP_3D_DESCRIPTOR_SCHEMA_VERSION &&
    typeof r['sourceFormat'] === 'string' &&
    isMap3DSourceFormat(r['sourceFormat']) &&
    typeof r['sourceType'] === 'string' &&
    isMap3DSourceType(r['sourceType']) &&
    typeof r['adapterId'] === 'string' &&
    isMap3DAdapterId(r['adapterId']) &&
    !('sourceAssetId' in r) &&
    typeof provenance === 'object' &&
    provenance !== null &&
    typeof provenance['sourceHashSha256'] === 'string' &&
    typeof handoff === 'object' &&
    handoff !== null &&
    handoff['target'] === MAP_3D_HANDOFF_TARGET &&
    typeof validation === 'object' &&
    validation !== null &&
    Array.isArray(validation['warnings'])
  );
}

export const MAP_3D_SOURCE_FORMATS = ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'PNG'] as const;
export type Map3DSourceFormat = (typeof MAP_3D_SOURCE_FORMATS)[number];
export const MAP_3D_SOURCE_TYPES = ['MODEL', 'HEIGHTMAP'] as const;
export type Map3DSourceType = (typeof MAP_3D_SOURCE_TYPES)[number];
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
export const WORLD_MAP_3D_SOURCE_ROLES = ['MODEL_3D_SOURCE', 'HEIGHTMAP_SOURCE'] as const;
export type WorldMap3DSourceRole = (typeof WORLD_MAP_3D_SOURCE_ROLES)[number];
export function isWorldMap3DSourceRole(value: string): value is WorldMap3DSourceRole {
  return (WORLD_MAP_3D_SOURCE_ROLES as readonly string[]).includes(value);
}
export function roleForMap3DSourceType(sourceType: Map3DSourceType): WorldMap3DSourceRole {
  return sourceType === 'MODEL' ? 'MODEL_3D_SOURCE' : 'HEIGHTMAP_SOURCE';
}
export const ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE = 'map3dSource' as const;
export const MAP_3D_DESCRIPTOR_SCHEMA_VERSION = '1.0.0' as const;
export const MAP_3D_HANDOFF_TARGET = 'B07_TERRAIN_NORMALIZATION' as const;
export const MAP_3D_HANDOFF_STATUS_PENDING = 'PENDING_NORMALIZATION' as const;
export const MAP_3D_SOURCE_MAX_BYTES = 256 * 1024 * 1024;
export const HEIGHTMAP_MIN_DIMENSION = 2;
export const HEIGHTMAP_MAX_DIMENSION = 16384;
export const HEIGHTMAP_SUPPORTED_BIT_DEPTHS = [8, 16] as const;
export type HeightmapBitDepth = (typeof HEIGHTMAP_SUPPORTED_BIT_DEPTHS)[number];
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
export const MAP_3D_GENERIC_MIME_TYPES: Readonly<Record<Map3DAdapterId, readonly string[]>> = {
  GLB: ['application/octet-stream'],
  GLTF: ['application/json'],
  OBJ: ['text/plain', 'application/octet-stream'],
  FBX: ['application/octet-stream'],
  STL: ['application/octet-stream', 'text/plain'],
  HEIGHTMAP: [],
};
export const MAP_3D_EXTENSIONS: Readonly<Record<Map3DAdapterId, readonly string[]>> = {
  GLB: ['.glb'],
  GLTF: ['.gltf'],
  OBJ: ['.obj'],
  FBX: ['.fbx'],
  STL: ['.stl'],
  HEIGHTMAP: ['.png'],
};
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
export interface Map3DSourceBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly space: 'SOURCE_VERTICES' | 'MESH_LOCAL_UNTRANSFORMED';
}
export interface Map3DSourceUnit {
  readonly name: string;
  readonly metersPerSourceUnit: number | null;
  readonly basis: 'FORMAT_SPEC' | 'FILE_METADATA' | 'UNSPECIFIED';
}
export interface Map3DSourceAxis {
  readonly upAxis: 'X' | 'Y' | 'Z' | null;
  readonly upAxisSign: 1 | -1 | null;
  readonly basis: 'FORMAT_SPEC' | 'FILE_METADATA' | 'UNSPECIFIED';
}
export interface Map3DModelSummary {
  readonly encoding: 'BINARY' | 'TEXT';
  readonly meshCount: number | null;
  readonly primitiveCount: number | null;
  readonly vertexCount: number | null;
  readonly triangleCount: number | null;
  readonly materialCount: number | null;
  readonly nodeCount: number | null;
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
export type Map3DMetadataValue = string | number | boolean | null;
export interface Map3DSourceProvenance {
  readonly origin: 'ORIGINAL_SOURCE';
  readonly immutable: true;
  readonly sourceHashSha256: string;
  readonly sourceSizeBytes: number;
  readonly sourceMimeType: string;
}
export interface Map3DHandoff {
  readonly target: typeof MAP_3D_HANDOFF_TARGET;
  readonly status: typeof MAP_3D_HANDOFF_STATUS_PENDING;
  readonly terrainId: null;
}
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
export type Map3DPersistedSourceRecord = Omit<Map3DNormalizedSourceDescriptor, 'sourceAssetId'>;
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

/** Phase 2A only: wire-shaped contracts, no arrays shared with renderers. */
export const WORLD_MAP_V2_SCHEMA = '2.0.0' as const;
export const TERRAIN_TILE_SIZE = 256;
export const TERRAIN_V2_LIMITS = Object.freeze({
  maxSamples: 1_048_576,
  maxBlocks: 64,
  maxCommandSamples: 16_384,
  maxHistorySamples: 65_536,
  maxAbsIndex: 1_000_000,
  maxAbsCoordinate: 1_000_000_000,
  minSpacing: 0.0001,
  maxSpacing: 1_000_000,
});

export type TerrainV2ErrorCode =
  | 'INVALID_CONTRACT'
  | 'INVALID_COORDINATE'
  | 'ALLOCATION_LIMIT'
  | 'OUTSIDE'
  | 'NO_DATA'
  | 'PENDING'
  | 'INVALID_COMMAND'
  | 'INVALID_PATCH'
  | 'REVISION_CONFLICT'
  | 'SCOPE_MISMATCH'
  | 'HISTORY_LIMIT'
  | 'SESSION_CLOSED';
export interface TerrainV2Issue {
  readonly code: TerrainV2ErrorCode;
  readonly message: string;
}
export type TerrainV2Result<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: TerrainV2Issue };
export interface TerrainIdentity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly documentId: string;
}
/** Cells [min,max); samples [min,max]. Global integer lattice, not meters. */
export interface TerrainIndexBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
export interface TerrainSampleIndex {
  readonly x: number;
  readonly y: number;
}
export interface TerrainCoordinates {
  readonly frame: 'EAST_NORTH_UP';
  readonly unit: 'METER';
  readonly originEast: number;
  readonly originNorth: number;
  readonly spacingEast: number;
  readonly spacingNorth: number;
}
export interface BlankTerrainInput {
  readonly schemaVersion: typeof WORLD_MAP_V2_SCHEMA;
  readonly identity: TerrainIdentity;
  readonly regionId: string;
  readonly coordinates: TerrainCoordinates;
  readonly bounds: TerrainIndexBounds;
  readonly baseElevation: number;
  /** Explicit holes, copied and validated before allocating blocks. */
  readonly noData?: readonly TerrainSampleIndex[];
}
export interface TerrainDescriptor {
  readonly schemaVersion: typeof WORLD_MAP_V2_SCHEMA;
  readonly identity: TerrainIdentity;
  readonly regionId: string;
  readonly coordinates: TerrainCoordinates;
  readonly bounds: TerrainIndexBounds;
  readonly baseRevision: 0;
  readonly draftRevision: number;
  readonly ownerTileIds: readonly string[];
  readonly sampleCount: number;
  readonly allocatedBytes: number;
}
export type TerrainHeightResult =
  | { readonly status: 'VALID'; readonly elevation: number }
  | { readonly status: 'PENDING'; readonly pageId: string }
  | { readonly status: 'OUTSIDE' | 'NO_DATA' | 'INVALID_COORDINATE' };
export interface TerrainReader {
  describe(): TerrainDescriptor;
  readSample(x: number, y: number): TerrainHeightResult;
}
export interface TerrainSampleValue {
  readonly valid: boolean;
  readonly elevation: number;
}
export interface TerrainSampleChange extends TerrainSampleIndex {
  readonly before: TerrainSampleValue;
  readonly after: TerrainSampleValue;
}
export interface TerrainPatch {
  readonly schemaVersion: typeof WORLD_MAP_V2_SCHEMA;
  readonly identity: TerrainIdentity;
  readonly changes: readonly TerrainSampleChange[];
}
export interface TerrainCommand {
  readonly schemaVersion: typeof WORLD_MAP_V2_SCHEMA;
  readonly identity: TerrainIdentity;
  readonly kind: 'SET_ELEVATION' | 'OFFSET_ELEVATION';
  /** Unique lattice vertices, not interpolated world positions. */
  readonly samples: readonly TerrainSampleIndex[];
  readonly elevation: number;
}
export interface TerrainDirtySet {
  readonly sampleBounds: TerrainIndexBounds | null;
  /** Half-open affected cells, including a conservative derivative halo. */
  readonly cellBounds: TerrainIndexBounds | null;
  readonly ownerTileIds: readonly string[];
  readonly renderTileIds: readonly string[];
}
export interface TerrainEditReceipt {
  readonly draftRevision: number;
  readonly patch: TerrainPatch;
  readonly dirty: TerrainDirtySet;
}
export interface TerrainSessionToken extends TerrainIdentity {
  readonly schemaVersion: typeof WORLD_MAP_V2_SCHEMA;
  readonly sessionId: string;
  /** Fresh incarnation, even if a caller reuses its logical session ID. */
  readonly sessionEpoch: string;
  readonly expectedRevision: number;
}

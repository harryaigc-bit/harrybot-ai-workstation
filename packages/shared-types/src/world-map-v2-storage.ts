import type {
  BlankTerrainInput,
  TerrainReader,
  TerrainEditReceipt,
  TerrainV2Result,
  TerrainIndexBounds,
  TerrainSampleValue,
} from './world-map-v2';
import type { WorldMapScene } from './world-map-v2-scene';

export interface EditableTerrainDocument extends TerrainReader {
  applyPatch(
    input: unknown,
    expectedRevision: number,
    direction?: string,
  ): TerrainV2Result<TerrainEditReceipt>;
}
export interface TerrainGenerationProvenance {
  readonly algorithm: 'value-noise-v1';
  readonly seed: string;
  readonly amplitude: number;
  readonly wavelength: number;
  readonly baseElevation: number;
}
export interface TerrainContinuation {
  readonly sourceDraftRevision: number;
  readonly anchorBounds: TerrainIndexBounds;
  readonly boundary: readonly (TerrainSampleValue & { readonly x: number; readonly y: number })[];
  readonly mode: 'FLAT' | 'NATURAL';
  readonly parameters: TerrainGenerationProvenance;
}
export interface SparseTerrainLayout {
  readonly tileSize: 256;
  readonly pageIds: readonly string[];
  readonly logicalSampleCount: number;
  readonly provenance?: TerrainGenerationProvenance;
  readonly continuation?: TerrainContinuation;
}

/** Canonical row-major 5-byte samples: Float32 little-endian then validity byte. */
export interface TerrainSnapshot {
  readonly scene?: WorldMapScene;
  readonly snapshotVersion: '2.1.0' | '2.2.0';
  readonly terrain: BlankTerrainInput;
  readonly samples: Uint8Array;
  /** 2.2 packs complete unique-owner 256² pages in pageIds order. */
  readonly sparse?: SparseTerrainLayout;
}
export interface WorldMapSaveRequest {
  readonly operationId: string;
  readonly expectedHead: number;
  readonly sessionEpoch: string;
  readonly snapshot: TerrainSnapshot;
}
export interface WorldMapSaveAck {
  readonly operationId: string;
  readonly revision: number;
  readonly contentHash: string;
}
export interface WorldMapSavedRevision extends WorldMapSaveAck {
  readonly parentRevision: number;
  readonly createdAt: string;
}
/** Issued and retained by Main; renderer input cannot mint or extend authority. */
export interface WorldMapStorageAuthority {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly documentId: string;
  readonly sessionEpoch: string;
  readonly writable: boolean;
  readonly active: () => boolean;
}

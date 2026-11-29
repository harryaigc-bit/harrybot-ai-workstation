export type SceneCategory =
  'TERRAIN' | 'WATER' | 'ROADS' | 'BUILDINGS' | 'VEGETATION' | 'OBSTACLES' | 'FURNITURE';
export type SceneObjectKind =
  | 'ROAD'
  | 'RIVER'
  | 'LAKE'
  | 'BUILDING'
  | 'FLOOR'
  | 'ROOM'
  | 'FURNITURE'
  | 'TREE'
  | 'FENCE'
  | 'OBSTACLE'
  | 'MODEL';
export interface ScenePoint {
  east: number;
  north: number;
}
export interface SceneTransform extends ScenePoint {
  up: number;
  rotation: number;
  scale: number;
}
export interface SceneLayer {
  id: string;
  name: string;
  category: SceneCategory;
  visible: boolean;
  locked: boolean;
  order: number;
}
export interface SceneGeometry {
  type: 'BOX' | 'PATH' | 'POLYGON' | 'MODEL';
  points: readonly ScenePoint[];
  width: number;
  depth: number;
  height: number;
  curved: boolean;
  /** Exact imported dependency, never a mutable latest-asset reference. */
  assetVersionId?: string;
}
export interface SceneObject {
  id: string;
  name: string;
  kind: SceneObjectKind;
  layerId: string;
  parentId: string | null;
  transform: SceneTransform;
  anchor: 'FOLLOW_TERRAIN' | 'FIXED_WORLD';
  geometry: SceneGeometry;
  color: string;
}
export interface SceneAsset {
  versionId: string;
  format: 'GLB' | 'GLTF' | 'OBJ';
  bytes: Uint8Array;
}
export interface WorldMapScene {
  /** Append-only provenance of accepted generation batches; content remains independently editable. */
  generation?: readonly {
    schemaVersion: '2.5.0';
    requestId: string;
    provider: 'OFFLINE_DETERMINISTIC';
    model: 'offline-scene-v1';
    seed: string;
    prompt: string;
    liveProviderStatus: 'NOT_CONFIGURED';
  }[];
  schemaVersion: '2.3.0';
  layers: readonly SceneLayer[];
  objects: readonly SceneObject[];
  assets: readonly SceneAsset[];
  displayUnit: 'METER' | 'KILOMETER' | 'ABSTRACT';
  abstractUnitsPerMeter: number;
}

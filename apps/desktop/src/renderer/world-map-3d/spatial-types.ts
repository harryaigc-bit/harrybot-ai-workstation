/**
 * CR-07 engine-level display contracts for spatial objects. Module-local (like the terrain/model
 * contracts): the engine knows shapes, sizes and composed world transforms in the WorldMap frame, never
 * business entities. The host converts the shared draft into these and routes the edit callbacks back.
 *
 * Frames: object data is in the WORLD MAP frame (x east, y north, z up, meters). The engine converts to
 * its display frame (X east, Y up, Z = -north) with the same session display origin as the terrain.
 */

export type SpatialShape = 'BOX' | 'CYLINDER' | 'CONE' | 'ROOM_SHELL' | 'PATH';
export type SpatialTool = 'select' | 'rotate' | 'scale';

export interface SpatialDisplayObject {
  readonly id: string;
  /** Hierarchy depth (0 = directly under the map). Picking prefers the most specific object. */
  readonly depth: number;
  readonly shape: SpatialShape;
  readonly color: string;
  readonly opacity: number;
  /** Meters in the object's local map-frame axes: east extent, north extent, height. */
  readonly size: readonly [number, number, number];
  /** Local plan points of a PATH object (map-frame x east, y north). */
  readonly pathPoints?: readonly { readonly x: number; readonly y: number }[];
  readonly pathWidth?: number;
  /** Composed WORLD rigid transform in the map frame: row-major 3x3 rotation + translation. */
  readonly world: {
    readonly r: readonly number[];
    readonly t: readonly [number, number, number];
  };
  /** World yaw in degrees (about up), used to start rotate drags. */
  readonly worldYaw: number;
}

export interface SpatialDisplayOrigin {
  readonly east: number;
  readonly north: number;
  readonly elevation: number;
}

/** Edit intents reported by direct manipulation, in WORLD MAP frame values. */
export interface SpatialEditHandlers {
  select(id: string | null): void;
  /** Components that are not given keep their world value. */
  move(id: string, world: { x?: number; y?: number; z?: number }): void;
  rotate(id: string, worldYawDegrees: number): void;
  scale(id: string, size: { x: number; y: number; z: number }): void;
}

export interface SpatialDiagnostics {
  readonly objects: number;
  readonly meshes: number;
  /** Per-object geometries owned by the layer (river ribbons). Shared unit geometries are not counted. */
  readonly ownedGeometries: number;
  readonly materials: number;
  readonly selectedId: string | null;
}

/** What the host needs to show and edit spatial objects in the viewport (framework-free, no business types). */
export interface SpatialHostSnapshot {
  readonly objects: readonly SpatialDisplayObject[];
  readonly selectedId: string | null;
  readonly tool: SpatialTool;
  /** False while the draft is read-only, saving or not loaded. */
  readonly editable: boolean;
}

/** The single draft the viewport shows, owned elsewhere. The snapshot reference changes only on change. */
export interface SpatialHostBinding {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SpatialHostSnapshot;
  readonly handlers: SpatialEditHandlers;
}

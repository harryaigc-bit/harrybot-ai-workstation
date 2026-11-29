/** Internal display contract only. All quantities use the SAME local display unit. */
export interface TerrainGridLayout {
  readonly width: number;
  readonly height: number;
  readonly spacingX: number;
  readonly spacingZ: number;
  readonly origin: readonly [number, number, number];
  readonly unit: 'local-display-unit';
}
export interface TerrainHeightGrid extends TerrainGridLayout {
  /** Row-major: row*width+column. Sample is relative Y elevation, before origin.y. */
  readonly samples: Float32Array;
}
export interface R16HeightInput extends TerrainGridLayout {
  readonly encoding: 'r16-uint';
  readonly byteOrder: 'little-endian';
  readonly bytes: ArrayBuffer;
  readonly heightScale: number;
  readonly heightOffset: number;
}
export interface TerrainBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly center: readonly [number, number, number];
  readonly width: number;
  readonly height: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  /** Sample values before origin.y; world/display Y bounds are min[1]/max[1]. */
  readonly minElevation: number;
  readonly maxElevation: number;
}
export interface TerrainStatus {
  readonly state: 'idle' | 'ready' | 'failed';
  readonly bounds: TerrainBounds | null;
  readonly error: string | null;
}
export const MAX_TERRAIN_GRID_DIMENSION = 257;

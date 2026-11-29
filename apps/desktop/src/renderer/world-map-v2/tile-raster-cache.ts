import type { TerrainReader } from '@hairuibo/shared-types';
import type { TileProjection } from './tile-projection';
import { rasterTriangle } from './triangle-raster';

export type TerrainRasterMode = 'contour' | 'hillshade';
interface RasterTile {
  source: TileProjection;
  left: number;
  top: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}
export interface RasterMetrics {
  rasterizedTiles: number;
  reusedTiles: number;
  triangles: number;
  rasterMs: number;
  compositeMs: number;
}

/** Raster pixels are derived display data; unchanged tile buffers retain their cache. */
export class TileRasterCache {
  private readonly tiles = new Map<string, RasterTile>();
  private key = '';
  metrics: RasterMetrics = {
    rasterizedTiles: 0,
    reusedTiles: 0,
    triangles: 0,
    rasterMs: 0,
    compositeMs: 0,
  };
  draw(
    reader: TerrainReader,
    tiles: ReadonlyMap<string, TileProjection>,
    width: number,
    height: number,
    mode: TerrainRasterMode,
  ): Uint8ClampedArray {
    const { bounds: b, coordinates: c } = reader.describe();
    const key = JSON.stringify([b, c, width, height, mode]);
    if (key !== this.key) this.tiles.clear();
    this.key = key;
    for (const id of this.tiles.keys()) if (!tiles.has(id)) this.tiles.delete(id);
    const started = performance.now();
    let rasterizedTiles = 0,
      reusedTiles = 0,
      triangles = 0;
    const screen = (tile: TileProjection, id: number): [number, number] => [
      ((((tile.positions[id * 3] ?? 0) + tile.displayOrigin.east) / c.spacingEast - b.minX) /
        (b.maxX - b.minX)) *
        width,
      ((b.maxY + ((tile.positions[id * 3 + 2] ?? 0) - tile.displayOrigin.north) / c.spacingNorth) /
        (b.maxY - b.minY)) *
        height,
    ];
    for (const [id, tile] of tiles) {
      const cached = this.tiles.get(id),
        old = cached?.source;
      if (
        cached &&
        old &&
        old.positions === tile.positions &&
        old.normals === tile.normals &&
        old.colors === tile.colors &&
        old.indices === tile.indices &&
        old.displayOrigin.east === tile.displayOrigin.east &&
        old.displayOrigin.north === tile.displayOrigin.north
      ) {
        cached.source = tile;
        reusedTiles++;
        continue;
      }
      rasterizedTiles++;
      triangles += tile.indices.length / 3;
      const a = screen(tile, 0),
        z = screen(tile, tile.positions.length / 3 - 1);
      const left = Math.max(0, Math.floor(Math.min(a[0], z[0]))),
        top = Math.max(0, Math.floor(Math.min(a[1], z[1]))),
        tileWidth = Math.max(0, Math.min(width, Math.ceil(Math.max(a[0], z[0]))) - left),
        tileHeight = Math.max(0, Math.min(height, Math.ceil(Math.max(a[1], z[1]))) - top);
      const pixels = new Uint8ClampedArray(tileWidth * tileHeight * 4);
      const count = tile.positions.length / 3;
      const points = new Float64Array(count * 2),
        shades = new Float64Array(count * 3);
      for (let vertex = 0; vertex < count; vertex++) {
        const point = screen(tile, vertex);
        points[vertex * 2] = point[0] - left;
        points[vertex * 2 + 1] = point[1] - top;
        const shade =
          mode === 'hillshade'
            ? Math.max(
                0.18,
                (tile.normals[vertex * 3] ?? 0) * -0.4 +
                  (tile.normals[vertex * 3 + 1] ?? 0) * 0.8 +
                  (tile.normals[vertex * 3 + 2] ?? 0) * 0.4,
              )
            : 0.85;
        for (let k = 0; k < 3; k++)
          shades[vertex * 3 + k] = (tile.colors[vertex * 3 + k] ?? 0) * 255 * shade;
      }
      const vertices = [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        colors = [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ];
      for (let i = 0; i < tile.indices.length; i += 3) {
        for (let corner = 0; corner < 3; corner++) {
          const vertex = tile.indices[i + corner] ?? 0,
            point = vertices[corner],
            color = colors[corner];
          if (!point || !color) continue;
          point[0] = points[vertex * 2] ?? 0;
          point[1] = points[vertex * 2 + 1] ?? 0;
          for (let k = 0; k < 3; k++) color[k] = shades[vertex * 3 + k] ?? 0;
        }
        rasterTriangle(pixels, tileWidth, tileHeight, vertices, colors);
      }
      this.tiles.set(id, { source: tile, left, top, width: tileWidth, height: tileHeight, pixels });
    }
    const compositing = performance.now();
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 21;
      pixels[i + 1] = 28;
      pixels[i + 2] = 37;
      pixels[i + 3] = 255;
    }
    // Keep map order at shared edges and leave missing triangles as background.
    for (const id of tiles.keys()) {
      const tile = this.tiles.get(id);
      if (!tile) continue;
      for (let y = 0; y < tile.height; y++)
        for (let x = 0; x < tile.width; x++) {
          const source = (y * tile.width + x) * 4;
          if (tile.pixels[source + 3] !== 255) continue;
          const target = ((tile.top + y) * width + tile.left + x) * 4;
          pixels[target] = tile.pixels[source] ?? 0;
          pixels[target + 1] = tile.pixels[source + 1] ?? 0;
          pixels[target + 2] = tile.pixels[source + 2] ?? 0;
        }
    }
    this.metrics = {
      rasterizedTiles,
      reusedTiles,
      triangles,
      rasterMs: compositing - started,
      compositeMs: performance.now() - compositing,
    };
    return pixels;
  }
}

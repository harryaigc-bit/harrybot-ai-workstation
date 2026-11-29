import { expect, it } from 'vitest';
import type { TerrainReader } from '@hairuibo/shared-types';
import { createFixture } from './fixtures';
import {
  buildTile,
  projectionTag,
  renderTileIds,
  snapshotTile,
  type TileProjection,
} from './tile-projection';
import { TileRasterCache, type TerrainRasterMode } from './tile-raster-cache';
import { rasterTriangle } from './triangle-raster';

function fullRaster(
  reader: TerrainReader,
  tiles: ReadonlyMap<string, TileProjection>,
  width: number,
  height: number,
  mode: TerrainRasterMode,
): Uint8ClampedArray {
  const { bounds: b, coordinates: c } = reader.describe();
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([21, 28, 37, 255], i);
  for (const tile of tiles.values()) {
    for (let i = 0; i < tile.indices.length; i += 3) {
      const ids = [tile.indices[i] ?? 0, tile.indices[i + 1] ?? 0, tile.indices[i + 2] ?? 0];
      const points = ids.map((id) => [
        ((((tile.positions[id * 3] ?? 0) + tile.displayOrigin.east) / c.spacingEast - b.minX) /
          (b.maxX - b.minX)) *
          width,
        ((b.maxY +
          ((tile.positions[id * 3 + 2] ?? 0) - tile.displayOrigin.north) / c.spacingNorth) /
          (b.maxY - b.minY)) *
          height,
      ]);
      const colors = ids.map((id) => {
        const shade =
          mode === 'hillshade'
            ? Math.max(
                0.18,
                (tile.normals[id * 3] ?? 0) * -0.4 +
                  (tile.normals[id * 3 + 1] ?? 0) * 0.8 +
                  (tile.normals[id * 3 + 2] ?? 0) * 0.4,
              )
            : 0.85;
        return [0, 1, 2].map((k) => (tile.colors[id * 3 + k] ?? 0) * 255 * shade);
      });
      rasterTriangle(pixels, width, height, points, colors);
    }
  }
  return pixels;
}

it('matches full raster pixels across tile borders and holes and rerasterizes only changed tiles', () => {
  const session = createFixture('boundaries');
  const reader = session.terrain;
  const tiles = new Map(
    renderTileIds(reader).map((id) => [
      id,
      buildTile(snapshotTile(reader, projectionTag(session.state().token), id)),
    ]),
  );
  const cache = new TileRasterCache();
  for (const [width, height, mode] of [
    [79, 61, 'hillshade'],
    [80, 64, 'contour'],
  ] as const) {
    expect(cache.draw(reader, tiles, width, height, mode)).toEqual(
      fullRaster(reader, tiles, width, height, mode),
    );
    expect(cache.metrics.rasterizedTiles).toBe(4);
    const key = [...tiles.keys()][0];
    if (!key) throw new Error('tile missing');
    const tile = tiles.get(key);
    if (!tile) throw new Error('tile missing');
    tiles.set(key, { ...tile, colors: tile.colors.map(() => 0.8) });
    expect(cache.draw(reader, tiles, width, height, mode)).toEqual(
      fullRaster(reader, tiles, width, height, mode),
    );
    expect(cache.metrics.rasterizedTiles).toBe(1);
    expect(cache.metrics.reusedTiles).toBe(3);
    expect(cache.metrics.triangles).toBe(tile.indices.length / 3);
    tiles.delete(key);
    expect(cache.draw(reader, tiles, width, height, mode)).toEqual(
      fullRaster(reader, tiles, width, height, mode),
    );
    expect(cache.metrics.rasterizedTiles).toBe(0);
    tiles.set(key, tile);
  }
});

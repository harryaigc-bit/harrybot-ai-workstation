import { expect, it } from 'vitest';
import { TileRasterCache } from './tile-raster-cache';
import { createFixture } from './fixtures';
import { buildTile, snapshotTile, projectionTag } from './tile-projection';

it('revision-only retagging preserves exact raster pixels while changed buffers rebuild', () => {
  const session = createFixture('slope'),
    tag = projectionTag(session.state().token);
  const tile = buildTile(snapshotTile(session.terrain, tag, '0,0'));
  const cache = new TileRasterCache();
  const original = cache.draw(session.terrain, new Map([['0,0', tile]]), 32, 32, 'hillshade');
  const retagged = { ...tile, tag: { ...tag, draftRevision: tag.draftRevision + 1 } };
  expect(cache.draw(session.terrain, new Map([['0,0', retagged]]), 32, 32, 'hillshade')).toEqual(
    original,
  );
  expect(cache.metrics.reusedTiles).toBe(1);
  expect(cache.metrics.rasterizedTiles).toBe(0);
  const changed = { ...retagged, normals: Float32Array.from(tile.normals) };
  changed.normals.fill(0);
  expect(cache.draw(session.terrain, new Map([['0,0', changed]]), 32, 32, 'hillshade')).not.toEqual(
    original,
  );
  expect(cache.metrics.rasterizedTiles).toBe(1);
});

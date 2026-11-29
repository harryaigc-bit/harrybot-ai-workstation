import { expect, it } from 'vitest';
import type { TerrainDirtySet, TerrainReader } from '@hairuibo/shared-types';
import { ContourRangeCache } from './contour-range-cache';
import { autoContours } from './contour-settings';
import { createFixture } from './fixtures';

it('rescans dirty tiles while keeping the exact global contour range as extrema disappear', () => {
  const descriptor = createFixture('flat').terrain.describe();
  const values = new Map<string, number>([
    ['600,600', -700],
    ['12,12', 900],
  ]);
  let reads = 0;
  const reader: TerrainReader = {
    describe: () => ({ ...descriptor, bounds: { minX: 0, minY: 0, maxX: 768, maxY: 768 } }),
    readSample: (x, y) => {
      reads++;
      return { status: 'VALID', elevation: values.get(`${x},${y}`) ?? 0 };
    },
  };
  const dirty: TerrainDirtySet = {
    sampleBounds: { minX: 12, minY: 12, maxX: 12, maxY: 12 },
    cellBounds: { minX: 11, minY: 11, maxX: 13, maxY: 13 },
    ownerTileIds: ['0,0'],
    renderTileIds: ['0,0'],
  };
  const cache = new ContourRangeCache();
  expect(cache.resolve(reader)).toEqual(autoContours(reader));
  values.delete('12,12');
  reads = 0;
  const next = cache.resolve(reader, dirty);
  expect(reads).toBe(257 * 257);
  expect(next).toEqual(autoContours(reader));
  values.set('12,12', 100_000);
  expect(cache.resolve(reader, dirty)).toEqual(autoContours(reader));
  reads = 0;
  cache.resolve(reader, { ...dirty, renderTileIds: [] });
  expect(reads).toBe(0);
});

it('handles NoData-only tiles, negative indices and descriptor changes', () => {
  const session = createFixture('boundaries');
  const cache = new ContourRangeCache();
  expect(cache.resolve(session.terrain)).toEqual(autoContours(session.terrain));
  const empty: TerrainReader = {
    describe: () => ({
      ...session.terrain.describe(),
      bounds: { minX: -2, minY: -2, maxX: 2, maxY: 2 },
    }),
    readSample: () => ({ status: 'NO_DATA' }),
  };
  expect(
    cache.resolve(empty, {
      sampleBounds: null,
      cellBounds: null,
      ownerTileIds: [],
      renderTileIds: [],
    }),
  ).toEqual(autoContours(empty));
});

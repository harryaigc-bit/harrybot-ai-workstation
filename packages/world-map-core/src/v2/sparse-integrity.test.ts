import { describe, expect, it } from 'vitest';
import { SparseTerrain } from './sparse-terrain';
import { SPARSE_LIMITS } from './sparse-validation';
import { MemoryTerrainPageBacking, TerrainPageCache } from './sparse-pages';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain, restoreTerrain, sameTerrainContent } from './terrain-snapshot';
import { planTerrainCommand } from './terrain-commands';
import { blank, command, value } from './fixtures.test-support';

describe('sparse authoritative memory and snapshot integrity', () => {
  it('keeps the original dense allocation guard and explicitly permits larger sparse worlds', () => {
    const input = blank({ bounds: { minX: 0, minY: 0, maxX: 1024, maxY: 1024 } });
    expect(createBlankTerrain(input).ok).toBe(false);
    const doc = value(SparseTerrain.create(input));
    expect(doc.describe().sampleCount).toBe(1_050_625);
    expect(doc.stats().backingPages).toBe(25);
    expect(doc.readSample(1024, 1024)).toEqual({ status: 'VALID', elevation: 0 });
    expect(doc.stats().residentPages).toBe(1);
  });
  it('enforces exact 128 backing pages while retaining only eight mutable resident pages', () => {
    const doc = value(
      SparseTerrain.create(blank({ bounds: { minX: 0, minY: 0, maxX: 32767, maxY: 1 } })),
    );
    for (let x = 0; x < 32768; x += 256) expect(doc.readSample(x, 0).status).toBe('VALID');
    expect(doc.stats()).toMatchObject({
      backingPages: 128,
      backingBytes: 41_943_040,
      residentPages: 8,
      residentBytes: 2_621_440,
    });
    expect(doc.stats().evictions).toBeGreaterThan(0);
    expect(
      SparseTerrain.create(blank({ bounds: { minX: 0, minY: 0, maxX: 32768, maxY: 1 } })).ok,
    ).toBe(false);
  });
  it('retains private truth and detaches every captured metadata/sample buffer', () => {
    const doc = value(SparseTerrain.create(blank()));
    expect(Object.keys(doc)).toEqual([]);
    const a = captureTerrain(doc),
      b = captureTerrain(doc);
    a.samples.fill(0);
    Object.assign(a.terrain.bounds, { maxX: 9 });
    if (a.sparse) Object.assign(a.sparse, { pageIds: ['bad'] });
    expect(sameTerrainContent(captureTerrain(doc), b)).toBe(true);
  });
  it.each(['validity', 'nan', 'outside', 'negativezero'])(
    'rejects corrupt %s bytes before restoring authority',
    (mode) => {
      const input = captureTerrain(value(SparseTerrain.create(blank())));
      if (mode === 'validity') input.samples[4] = 2;
      if (mode === 'nan') new DataView(input.samples.buffer).setFloat32(0, NaN, true);
      if (mode === 'outside') input.samples[19] = 1;
      if (mode === 'negativezero') {
        new DataView(input.samples.buffer).setFloat32(0, -0, true);
        input.samples[4] = 0;
      }
      expect(restoreTerrain(input).ok).toBe(false);
    },
  );
  it('canonicalizes unknown metadata, rejects duplicate pages and ignores huge unknown payloads', () => {
    const input = captureTerrain(value(SparseTerrain.create(blank())));
    const unknown = {
      ...input,
      sparse: {
        ...input.sparse,
        rendererPath: '../bad',
        extra: { recursive: 'x'.repeat(900_000) },
      },
    };
    expect(sameTerrainContent(captureTerrain(value(restoreTerrain(unknown))), input)).toBe(true);
    for (const sparse of [
      { ...input.sparse, pageIds: ['../escape'] },
      { ...input.sparse, logicalSampleCount: 1 },
      { ...input.sparse, tileSize: 128 },
    ])
      expect(restoreTerrain({ ...input, sparse }).ok).toBe(false);
  });
  it('applies and reverses sparse patches exactly; rejected stale/partial patches change nothing', () => {
    const doc = value(SparseTerrain.create(blank({ noData: [{ x: 1, y: 1 }] }))),
      before = captureTerrain(doc);
    const patch = value(planTerrainCommand(doc, command(1, 1, 7)));
    value(doc.applyPatch(patch, 0));
    expect(doc.readSample(1, 1)).toEqual({ status: 'VALID', elevation: 7 });
    expect(doc.applyPatch(patch, 0).ok).toBe(false);
    value(doc.applyPatch(patch, 1, 'BACKWARD'));
    expect(sameTerrainContent(captureTerrain(doc), before)).toBe(true);
    expect(
      doc.applyPatch({ ...patch, changes: [...patch.changes, { ...patch.changes[0], x: 9 }] }, 2)
        .ok,
    ).toBe(false);
    expect(sameTerrainContent(captureTerrain(doc), before)).toBe(true);
  });
  it('backing commits are bounded, atomic, immutable and LRU reloads exact original bytes', () => {
    const backing = new MemoryTerrainPageBacking(),
      bytes = new Uint8Array(SPARSE_LIMITS.pageBytes);
    bytes[0] = 9;
    backing.commit(new Map([['0,0', bytes]]));
    bytes[0] = 1;
    const read = backing.read('0,0');
    expect(read?.[0]).toBe(9);
    if (read) read[0] = 0;
    expect(backing.read('0,0')?.[0]).toBe(9);
    expect(() =>
      backing.commit(
        new Map([
          ['1,0', bytes],
          ['2,0', new Uint8Array(1)],
        ]),
      ),
    ).toThrow('INVALID_PAGE');
    expect(backing.ids()).toEqual(['0,0']);
    backing.commit(new Map([['1,0', bytes]]));
    const cache = new TerrainPageCache(backing, 1);
    cache.get('0,0');
    cache.get('1,0');
    expect(cache.get('0,0')[0]).toBe(9);
    expect(cache.stats().residentPages).toBe(1);
    expect(() => new TerrainPageCache(backing, 9)).toThrow('RESIDENT_PAGE_BUDGET');
  });
});

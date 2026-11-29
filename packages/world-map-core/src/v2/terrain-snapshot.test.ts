import { describe, expect, it } from 'vitest';
import { createBlankTerrain } from './terrain-document';
import {
  captureTerrain,
  restoreTerrain,
  sameTerrainContent,
  validateTerrainSnapshot,
} from './terrain-snapshot';
import type { BlankTerrainInput } from '@hairuibo/shared-types';
const blank: BlankTerrainInput = {
  schemaVersion: '2.0.0',
  identity: {
    projectId: '00000000-0000-4000-8000-000000000001',
    worldMapId: '00000000-0000-4000-8000-000000000002',
    documentId: '00000000-0000-4000-8000-000000000003',
  },
  regionId: '00000000-0000-4000-8000-000000000004',
  coordinates: {
    frame: 'EAST_NORTH_UP',
    unit: 'METER',
    originEast: 17.1,
    originNorth: -23.3,
    spacingEast: 0.25,
    spacingNorth: 0.5,
  },
  bounds: { minX: -2, minY: -2, maxX: 3, maxY: 3 },
  baseElevation: -0,
  noData: [{ x: 0, y: 0 }],
};
function document() {
  const r = createBlankTerrain(blank);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}
describe('exact versioned terrain snapshots', () => {
  it('detaches Buffer subclass data before validation returns', () => {
    const snap = captureTerrain(document()),
      buffer = Buffer.from(snap.samples);
    const valid = validateTerrainSnapshot({ ...snap, samples: buffer });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      buffer.fill(255);
      expect(valid.value.samples).toEqual(snap.samples);
    }
  });
  it('canonicalizes identity and metadata rather than persisting caller-owned capability fields', () => {
    const made = createBlankTerrain({
      ...blank,
      identity: { ...blank.identity, active: () => true, arbitraryPath: '../../secret' },
    });
    if (!made.ok) throw new Error(made.error.message);
    expect(Object.keys(captureTerrain(made.value).terrain.identity).sort()).toEqual([
      'documentId',
      'projectId',
      'worldMapId',
    ]);
  });
  it('restores signed zero and NoData without conflating them and retains coordinates', () => {
    const doc = document(),
      snapshot = captureTerrain(doc),
      loaded = restoreTerrain(snapshot);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(
      Object.is(
        loaded.value.readSample(-1, -1).status === 'VALID' &&
          (loaded.value.readSample(-1, -1) as { elevation: number }).elevation,
        -0,
      ),
    ).toBe(true);
    expect(loaded.value.readSample(0, 0)).toEqual({ status: 'NO_DATA' });
    expect(sameTerrainContent(captureTerrain(loaded.value), snapshot)).toBe(true);
  });
  it('restores arbitrary sample counts beyond command budget, including positive outside edge', () => {
    const r = createBlankTerrain({
      ...blank,
      bounds: { minX: 0, minY: 0, maxX: 256, maxY: 256 },
      noData: [],
      baseElevation: 0.1,
    });
    if (!r.ok) throw new Error('fixture');
    const snap = captureTerrain(r.value),
      restored = restoreTerrain(snap, 99);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.value.describe().draftRevision).toBe(99);
      expect(restored.value.readSample(256, 256)).toEqual({
        status: 'VALID',
        elevation: Math.fround(0.1),
      });
    }
  });
  it('detaches all byte arrays and rejects corrupt versions, dimensions, lengths, heights and masks', () => {
    const doc = document(),
      s = captureTerrain(doc),
      before = s.samples.slice();
    s.samples.fill(255);
    expect(captureTerrain(doc).samples).toEqual(before);
    const good = captureTerrain(doc);
    for (const altered of [
      { ...good, snapshotVersion: '9' },
      { ...good, samples: good.samples.slice(1) },
      { ...good, terrain: { ...good.terrain, bounds: { minX: 0, minY: 0, maxX: 1e9, maxY: 1e9 } } },
    ])
      expect(restoreTerrain(altered).ok).toBe(false);
    for (const byte of [2, 255]) {
      const bad = captureTerrain(doc);
      bad.samples[4] = byte;
      expect(restoreTerrain(bad).ok).toBe(false);
    }
    const nan = captureTerrain(doc);
    new DataView(nan.samples.buffer).setFloat32(0, NaN, true);
    expect(restoreTerrain(nan).ok).toBe(false);
    const bad = captureTerrain(doc);
    bad.samples[4] = 0;
    expect(restoreTerrain(bad).ok).toBe(false);
  });
});

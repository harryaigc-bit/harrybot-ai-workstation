import { describe, expect, it } from 'vitest';
import type {
  EditableTerrainDocument,
  TerrainPatch,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import {
  captureTerrain,
  createBlankTerrain,
  emptyScene,
  restoreTerrain,
  SparseTerrain,
} from '@hairuibo/world-map-core';
import {
  blank,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { UnifiedDirtyTracker } from './unified-dirty';

function snapshot(format: 'dense' | 'sparse'): TerrainSnapshot {
  const input = blank({
    bounds: { minX: -1, minY: -1, maxX: 256, maxY: 1 },
    noData: [{ x: -1, y: -1 }],
  });
  return captureTerrain(
    format === 'dense' ? value(createBlankTerrain(input)) : value(SparseTerrain.create(input)),
  );
}
function change(
  document: EditableTerrainDocument,
  x: number,
  y: number,
  valid: boolean,
  elevation = 0,
): TerrainPatch {
  const old = document.readSample(x, y);
  if (old.status !== 'VALID' && old.status !== 'NO_DATA')
    throw new Error('Expected available sample');
  const patch: TerrainPatch = {
    schemaVersion: '2.0.0',
    identity,
    changes: [
      {
        x,
        y,
        before: {
          valid: old.status === 'VALID',
          elevation: old.status === 'VALID' ? old.elevation : 0,
        },
        after: { valid, elevation: Math.fround(elevation) },
      },
    ],
  };
  value(document.applyPatch(patch, document.describe().draftRevision));
  return patch;
}

describe('exact unified saved-content dirtiness across storage layouts', () => {
  it.each([
    ['dense', 'dense'],
    ['dense', 'sparse'],
    ['sparse', 'dense'],
    ['sparse', 'sparse'],
  ] as const)(
    'tracks repeated NoData, signed zero and Float32 patches with saved %s and current %s',
    (savedFormat, currentFormat) => {
      const saved = snapshot(savedFormat),
        current = snapshot(currentFormat);
      const document = value(restoreTerrain(current));
      const tracker = new UnifiedDirtyTracker(saved, current);
      expect(tracker.dirty).toBe(false);
      const edit = (x: number, y: number, valid: boolean, elevation = 0) => {
        const patch = change(document, x, y, valid, elevation);
        tracker.update(patch, document);
        expect(tracker.dirty).toBe(new UnifiedDirtyTracker(saved, captureTerrain(document)).dirty);
      };
      edit(-1, -1, true);
      expect(tracker.dirty).toBe(true);
      edit(-1, -1, false);
      expect(tracker.dirty).toBe(false);
      edit(256, 1, true, -0);
      const negativeZero = document.readSample(256, 1);
      expect(negativeZero.status === 'VALID' && Object.is(negativeZero.elevation, -0)).toBe(true);
      expect(tracker.dirty).toBe(true);
      edit(0, 0, true, Math.fround(1 / 3));
      edit(256, 1, true, 0);
      expect(tracker.dirty).toBe(true);
      edit(0, 0, true, 0);
      expect(tracker.dirty).toBe(false);
      // Repeated differences at one bit must not accumulate an incorrect count.
      for (let index = 0; index < 16; index++) {
        edit(-1, 0, true, index + 1);
        expect(tracker.dirty).toBe(true);
      }
      edit(-1, 0, true, 0);
      expect(tracker.dirty).toBe(false);
    },
  );

  it.each(['dense', 'sparse'] as const)(
    'compares saved %s subarray offsets and reconstructs exact state after full restore',
    (format) => {
      const base = snapshot(format);
      const padded = new Uint8Array(base.samples.byteLength + 23);
      padded.set(base.samples, 11);
      const saved = { ...base, samples: padded.subarray(11, 11 + base.samples.byteLength) };
      const document = value(restoreTerrain(base));
      let tracker = new UnifiedDirtyTracker(saved, base);
      expect(tracker.dirty).toBe(false);
      tracker.update(change(document, 255, 0, true, -0.1), document);
      expect(tracker.dirty).toBe(true);
      const changed = captureTerrain(document);
      tracker = new UnifiedDirtyTracker(saved, changed);
      expect(tracker.dirty).toBe(true);
      tracker.update(change(document, 255, 0, true, 0), document);
      expect(tracker.dirty).toBe(false);
      expect(new UnifiedDirtyTracker(saved, saved).dirty).toBe(false);
    },
  );

  it('retains structural or scene differences even when all changed samples return to saved values', () => {
    const saved = snapshot('dense');
    const scene = {
      ...emptyScene(),
      assets: [
        {
          versionId: crypto.randomUUID(),
          format: 'OBJ' as const,
          bytes: new Uint8Array([1, 2, 3]),
        },
      ],
    };
    for (const current of [
      { ...saved, scene },
      {
        ...saved,
        terrain: {
          ...saved.terrain,
          coordinates: { ...saved.terrain.coordinates, spacingEast: 2 },
        },
      },
      { ...saved, terrain: { ...saved.terrain, regionId: crypto.randomUUID() } },
    ]) {
      const tracker = new UnifiedDirtyTracker(saved, current);
      const document = value(restoreTerrain(current));
      tracker.update(change(document, 0, 0, true, 5), document);
      tracker.update(change(document, 0, 0, true, 0), document);
      expect(tracker.dirty).toBe(true);
    }
    expect(new UnifiedDirtyTracker(saved, snapshot('sparse')).dirty).toBe(false);
  });
});

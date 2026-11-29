import { describe, expect, it } from 'vitest';
import { SparseTerrain } from './sparse-terrain';
import { captureTerrain, restoreTerrain, sameTerrainContent } from './terrain-snapshot';
import { planTerrainCommand } from './terrain-commands';
import { blank, command, value } from './fixtures.test-support';

describe('bounded authoritative sparse terrain', () => {
  it('evicts mutable pages without losing edits, negative ownership or far outer-edge values', () => {
    const doc = value(
      SparseTerrain.create(blank({ bounds: { minX: -256, minY: -256, maxX: 1536, maxY: 768 } }), {
        residentPages: 2,
      }),
    );
    for (const [x, y] of [
      [-256, -256],
      [0, 0],
      [256, 256],
      [1536, 768],
    ] as const) {
      value(
        doc.applyPatch(
          value(planTerrainCommand(doc, command(x, y, x + y))),
          doc.describe().draftRevision,
        ),
      );
    }
    expect(doc.stats().residentPages).toBeLessThanOrEqual(2);
    for (const [x, y] of [
      [-256, -256],
      [0, 0],
      [256, 256],
      [1536, 768],
    ] as const) {
      expect(doc.readSample(x, y)).toEqual({ status: 'VALID', elevation: x + y });
    }
    const snapshot = captureTerrain(doc);
    expect(snapshot.snapshotVersion).toBe('2.2.0');
    expect(sameTerrainContent(captureTerrain(value(restoreTerrain(snapshot))), snapshot)).toBe(
      true,
    );
  });
  it('rejects page/logical budgets and malformed snapshot layouts before allocation', () => {
    expect(
      SparseTerrain.create(blank({ bounds: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 } })).ok,
    ).toBe(false);
    const snap = captureTerrain(value(SparseTerrain.create(blank())));
    expect(
      restoreTerrain({ ...snap, sparse: { ...snap.sparse, pageIds: ['0,0', '0,0'] } }).ok,
    ).toBe(false);
    expect(restoreTerrain({ ...snap, samples: new Uint8Array(1) }).ok).toBe(false);
  });
});

import { expect, it } from 'vitest';
import { AsyncPagedTerrain } from './async-paged-terrain';
import { createAsyncPageTestStore } from './async-paged-terrain-test-support';
import { blank, identity, value } from './fixtures.test-support';
import { restoreTerrain } from './terrain-snapshot';

it('copies exact four-corner/negative/NoData derivative windows with one resident owner', async () => {
  const doc = value(
    await AsyncPagedTerrain.create(
      blank({
        bounds: { minX: -256, minY: -256, maxX: 512, maxY: 512 },
        baseElevation: 3.25,
        noData: [{ x: 256, y: 256 }],
      }),
      { ...identity, sessionEpoch: crypto.randomUUID() },
      createAsyncPageTestStore(),
      { residentPages: 1 },
    ),
  );
  await doc.ensureSamples([{ x: -1, y: -1 }]);
  value(
    doc.applyPatch(
      {
        schemaVersion: '2.0.0',
        identity,
        changes: [
          {
            x: -1,
            y: -1,
            before: { valid: true, elevation: 3.25 },
            after: { valid: true, elevation: -0 },
          },
        ],
      },
      0,
    ),
  );
  const expected = value(restoreTerrain(await doc.snapshotAsync())),
    b = { minX: -1, minY: -1, maxX: 257, maxY: 257 };
  const result = await doc.readWindow(b),
    heights = new Float32Array(259 * 259),
    valid = new Uint8Array(259 * 259);
  for (let y = -1; y <= 257; y++)
    for (let x = -1; x <= 257; x++) {
      const sample = expected.readSample(x, y),
        i = (y + 1) * 259 + x + 1;
      if (sample.status === 'VALID') {
        heights[i] = sample.elevation;
        valid[i] = 1;
      }
    }
  expect(result.heights).toEqual(heights);
  expect(result.valid).toEqual(valid);
  expect(Object.is(result.heights[0], -0)).toBe(true);
  expect(doc.stats().residentPages).toBeLessThanOrEqual(1);
  expect(doc.describe().draftRevision).toBe(1);
  result.heights.fill(99);
  result.valid.fill(0);
  await doc.ensureSamples([{ x: -1, y: -1 }]);
  expect(doc.readSample(-1, -1)).toEqual({ status: 'VALID', elevation: -0 });
});
it('rejects unbounded windows and cancellation and leaves outside coverage explicitly invalid', async () => {
  const doc = value(
    await AsyncPagedTerrain.create(
      blank(),
      { ...identity, sessionEpoch: crypto.randomUUID() },
      createAsyncPageTestStore(),
    ),
  );
  await expect(doc.readWindow({ minX: 0, minY: 0, maxX: 259, maxY: 1 })).rejects.toThrow('BUDGET');
  await expect(doc.readWindow({ minX: NaN, minY: 0, maxX: 0, maxY: 1 })).rejects.toThrow('BUDGET');
  const abort = new AbortController();
  abort.abort();
  await expect(
    doc.readWindow({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, abort.signal),
  ).rejects.toThrow('ABORT');
  const outside = await doc.readWindow({ minX: 999, minY: 999, maxX: 1000, maxY: 1000 });
  expect(outside.valid).toEqual(new Uint8Array(4));
  expect(doc.stats().loads).toBe(0);
});

import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from './async-paged-terrain';
import { blank, identity, value } from './fixtures.test-support';
import { planTerrainCommand } from './terrain-commands';
import { command } from './fixtures.test-support';
import { createAsyncPageTestStore } from './async-paged-terrain-test-support';

const scope = { ...identity, sessionEpoch: '00000000-0000-4000-8000-000000000099' };

describe('portable asynchronous authoritative paging', () => {
  it('reports PENDING and preserves negative-owner and outer-edge edits across evictions', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: -256, minY: -256, maxX: 1536, maxY: 768 },
        }),
        scope,
        store,
        { residentPages: 2 },
      ),
    );
    expect(doc.readSample(-256, -256)).toEqual({ status: 'PENDING', pageId: '-1,-1' });
    let revision = 0;
    for (const [x, y] of [
      [-256, -256],
      [0, 0],
      [256, 256],
      [1536, 768],
    ]) {
      await doc.ensureSamples([{ x: x!, y: y! }]);
      const patch = value(planTerrainCommand(doc, command(x!, y!, x! + y!)));
      revision = value(doc.applyPatch(patch, revision)).draftRevision;
      expect(doc.stats().residentPages).toBeLessThanOrEqual(2);
    }
    await doc.flush();
    const reopened = value(await AsyncPagedTerrain.open(scope, store, { residentPages: 2 }));
    expect(reopened.describe().draftRevision).toBe(revision);
    for (const [x, y] of [
      [-256, -256],
      [0, 0],
      [256, 256],
      [1536, 768],
    ]) {
      await reopened.ensureSamples([{ x: x!, y: y! }]);
      expect(reopened.readSample(x!, y!)).toEqual({ status: 'VALID', elevation: x! + y! });
    }
    expect(reopened.stats().residentBytes).toBeLessThanOrEqual(655_360);
  });
  it('applies exact inverse patches after release/reload and keeps disk generation separate', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(await AsyncPagedTerrain.create(blank({ baseElevation: 1.5 }), scope, store));
    expect(doc.stats().storageGeneration).toBe(1);
    expect(doc.describe().draftRevision).toBe(0);
    await doc.ensurePages(['0,0']);
    const patch = value(planTerrainCommand(doc, command(0, 0, 4.25)));
    value(doc.applyPatch(patch, 0));
    await doc.flush();
    doc.releasePages(['0,0']);
    expect(doc.applyPatch(patch, 1, 'BACKWARD')).toMatchObject({
      ok: false,
      error: { code: 'PENDING' },
    });
    await doc.ensurePages(['0,0']);
    value(doc.applyPatch(patch, 1, 'BACKWARD'));
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 1.5 });
    value(doc.applyPatch(patch, 2, 'FORWARD'));
    await doc.flush();
    expect(doc.describe().draftRevision).toBe(3);
    expect(doc.stats().storageGeneration).toBe(3);
  });
  it('roundtrips a bounded explicit snapshot without retaining whole backing arrays', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: -1, minY: -1, maxX: 1024, maxY: 256 },
          noData: [{ x: -1, y: -1 }],
          baseElevation: Math.fround(-0.1),
        }),
        scope,
        store,
        { residentPages: 1 },
      ),
    );
    const snapshot = await doc.snapshotAsync();
    const copy = value(
      await AsyncPagedTerrain.fromSnapshotAsync(snapshot, scope, createAsyncPageTestStore(), {
        residentPages: 1,
      }),
    );
    await copy.ensureSamples([{ x: -1, y: -1 }]);
    expect(copy.readSample(-1, -1)).toEqual({ status: 'NO_DATA' });
    await copy.ensureSamples([{ x: 1024, y: 256 }]);
    expect(copy.readSample(1024, 256)).toEqual({ status: 'VALID', elevation: Math.fround(-0.1) });
    const restored = (await copy.snapshotAsync()).samples;
    expect(restored.length).toBe(snapshot.samples.length);
    expect(restored.every((byte, index) => byte === snapshot.samples[index])).toBe(true);
    expect(copy.stats().residentPages).toBeLessThanOrEqual(1);
  });
  it('rejects stale changes, canceled loads, and oversized resident requests', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: 0, minY: 0, maxX: 512, maxY: 256 },
        }),
        scope,
        store,
        { residentPages: 1 },
      ),
    );
    await expect(doc.ensurePages(['0,0', '1,0'])).rejects.toThrow('RESIDENT');
    const controller = new AbortController();
    controller.abort();
    await expect(doc.ensurePages(['0,0'], controller.signal)).rejects.toThrow('ABORTED');
    expect(doc.stats().residentPages).toBe(0);
    await doc.ensurePages(['0,0']);
    const patch = value(planTerrainCommand(doc, command(0, 0, 7)));
    value(doc.applyPatch(patch, 0));
    expect(doc.applyPatch(patch, 0)).toMatchObject({
      ok: false,
      error: { code: 'REVISION_CONFLICT' },
    });
    expect(() => doc.releasePages(['0,0'])).toThrow('DIRTY');
    expect(() => doc.close()).toThrow('DIRTY');
    doc.close(true);
    await expect(doc.ensurePages(['0,0'])).rejects.toThrow('CLOSED');
  });
});

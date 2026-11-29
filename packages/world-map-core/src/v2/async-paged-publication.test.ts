import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from './async-paged-terrain';
import { blank, identity, value } from './fixtures.test-support';
import { createAsyncPageTestStore } from './async-paged-terrain-test-support';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain } from './terrain-snapshot';

const scope = { ...identity, sessionEpoch: '00000000-0000-4000-8000-000000000099' };
describe('atomic paged complete-document publication', () => {
  it('publishes exact samples and metadata, shrink and extension-only revisions with bounded residency', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({ bounds: { minX: -256, minY: -256, maxX: 768, maxY: 512 } }),
        scope,
        store,
        { residentPages: 1 },
      ),
    );
    const smaller = captureTerrain(
      value(createBlankTerrain(blank({ baseElevation: -0.25, noData: [{ x: 0, y: 0 }] }))),
    );
    await doc.publishSnapshot(smaller, 1, { scene: 'preserved' });
    expect(doc.describe().draftRevision).toBe(1);
    expect(doc.extension()).toEqual({ scene: 'preserved' });
    expect(doc.stats().residentPages).toBe(0);
    await doc.ensureSamples([{ x: 0, y: 0 }]);
    expect(doc.readSample(0, 0)).toEqual({ status: 'NO_DATA' });
    await doc.ensureSamples([{ x: 1, y: 0 }]);
    expect(doc.readSample(1, 0)).toEqual({ status: 'VALID', elevation: -0.25 });
    await doc.publishExtension({ scene: 'new' }, 1, 2);
    await doc.flush();
    const reopened = value(await AsyncPagedTerrain.open(scope, store));
    expect(reopened.extension()).toEqual({ scene: 'new' });
    expect(reopened.describe().draftRevision).toBe(2);
    expect(reopened.describe().bounds).toEqual(smaller.terrain.bounds);
  });
  it('prevalidates scope, stale revisions, invalid samples and abort without publishing partial state', async () => {
    const doc = value(await AsyncPagedTerrain.create(blank(), scope, createAsyncPageTestStore()));
    const snapshot = await doc.snapshotAsync(),
      before = doc.stats().storageGeneration;
    const abort = new AbortController();
    abort.abort();
    await expect(doc.publishSnapshot(snapshot, 1, {}, abort.signal)).rejects.toThrow('ABORT');
    const corrupt = structuredClone(snapshot);
    corrupt.samples[4] = 2;
    await expect(doc.publishSnapshot(corrupt, 1, {})).rejects.toThrow();
    await expect(
      doc.publishSnapshot(
        {
          ...snapshot,
          terrain: {
            ...snapshot.terrain,
            identity: { ...identity, projectId: crypto.randomUUID() },
          },
        },
        1,
        {},
      ),
    ).rejects.toThrow('SCOPE');
    await expect(doc.publishExtension({}, 12)).rejects.toThrow('REVISION');
    expect(doc.stats().storageGeneration).toBe(before);
    expect(doc.describe().draftRevision).toBe(0);
  });
  it('retains the last authority when storage publication fails', async () => {
    const store = createAsyncPageTestStore();
    const doc = value(await AsyncPagedTerrain.create(blank(), scope, store));
    const before = await doc.snapshotAsync();
    store.commit = async () => {
      throw new Error('DISK_QUOTA');
    };
    await expect(doc.publishSnapshot(before, 1, { scene: 'not published' })).rejects.toThrow(
      'QUOTA',
    );
    expect(doc.describe().draftRevision).toBe(0);
    expect(doc.extension()).toEqual({});
    expect((await doc.snapshotAsync()).samples).toEqual(before.samples);
  });
});

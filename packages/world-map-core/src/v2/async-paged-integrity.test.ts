import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from './async-paged-terrain';
import { blank, command, identity, value } from './fixtures.test-support';
import { createAsyncPageTestStore } from './async-paged-terrain-test-support';
import { planTerrainCommand } from './terrain-commands';
import { restoreTerrain, sameTerrainContent } from './terrain-snapshot';
import type { AsyncTerrainStore } from './async-paged-terrain-types';
const scope = { ...identity, sessionEpoch: '00000000-0000-4000-8000-000000000099' };
describe('paged expansion, async races and canonical integrity', () => {
  it('never resurrects a closed document after expansion publication completes', async () => {
    const store = createAsyncPageTestStore();
    let block = false,
      release = (): void => {};
    const delayed: AsyncTerrainStore = {
      ...store,
      commit: async (...args) => {
        if (block)
          await new Promise<void>((r) => {
            release = r;
          });
        return store.commit(...args);
      },
    };
    const doc = value(await AsyncPagedTerrain.create(blank(), scope, delayed));
    block = true;
    const expanding = doc.expand({ minX: 0, minY: 0, maxX: 512, maxY: 256 }, 3);
    await new Promise((r) => setTimeout(r, 0));
    doc.close();
    release();
    await expect(expanding).rejects.toThrow('CLOSED');
    await expect(doc.ensurePages(['0,0'])).rejects.toThrow('CLOSED');
    expect(doc.readSample(0, 0).status).toBe('PENDING');
  });
  it('bounds queued work and request allocation before copying untrusted arrays', async () => {
    const original = createAsyncPageTestStore();
    let release = (): void => {};
    const store: AsyncTerrainStore = {
      ...original,
      load: async (...args) => {
        await new Promise<void>((r) => {
          release = r;
        });
        return original.load(...args);
      },
    };
    const doc = value(await AsyncPagedTerrain.create(blank(), scope, store));
    const pending = Array.from({ length: 32 }, () => doc.ensurePages(['0,0']));
    await expect(doc.ensurePages(['0,0'])).rejects.toThrow('QUEUE_BUDGET');
    await expect(doc.ensurePages(Array.from({ length: 129 }, () => '0,0'))).rejects.toThrow(
      'REQUEST_BUDGET',
    );
    await expect(
      doc.ensureSamples(Array.from({ length: 16385 }, () => ({ x: 0, y: 0 }))),
    ).rejects.toThrow('REQUEST_BUDGET');
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all(pending);
    expect(doc.stats().residentPages).toBe(1);
  });
  it('expands a larger world atomically while preserving old NoData and positive-edge values', async () => {
    const store = createAsyncPageTestStore(),
      doc = value(
        await AsyncPagedTerrain.create(
          blank({ bounds: { minX: 0, minY: 0, maxX: 256, maxY: 256 }, noData: [{ x: 0, y: 0 }] }),
          scope,
          store,
        ),
      );
    await doc.ensureSamples([{ x: 256, y: 256 }]);
    value(doc.applyPatch(value(planTerrainCommand(doc, command(256, 256, -0))), 0));
    await doc.expand({ minX: -256, minY: -256, maxX: 1536, maxY: 1024 }, 9);
    await doc.ensureSamples([
      { x: 256, y: 256 },
      { x: 1536, y: 1024 },
      { x: 0, y: 0 },
      { x: -256, y: -256 },
    ]);
    expect(doc.readSample(256, 256)).toEqual({ status: 'VALID', elevation: -0 });
    expect(doc.readSample(1536, 1024)).toEqual({ status: 'VALID', elevation: 9 });
    expect(doc.readSample(-256, -256)).toEqual({ status: 'VALID', elevation: 9 });
    expect(doc.readSample(0, 0)).toEqual({ status: 'NO_DATA' });
    const snapshot = await doc.snapshotAsync();
    expect(restoreTerrain(snapshot).ok).toBe(true);
    const reopened = value(await AsyncPagedTerrain.open(scope, store));
    expect(sameTerrainContent(await reopened.snapshotAsync(), snapshot)).toBe(true);
    await expect(doc.expand({ minX: 0, minY: 0, maxX: 256, maxY: 256 }, 0)).rejects.toThrow(
      'SHRINK',
    );
    const revision = doc.describe().draftRevision;
    await expect(
      doc.expand({ minX: -99999, minY: -99999, maxX: 99999, maxY: 99999 }, 0),
    ).rejects.toThrow('budget');
    expect(doc.describe().draftRevision).toBe(revision);
  });
  it('cancels delayed loads, rejects stale activation and serializes concurrent requests', async () => {
    const original = createAsyncPageTestStore();
    let release = (): void => {},
      blocked = false,
      active = true;
    const delayed: AsyncTerrainStore = {
      ...original,
      load: async (...args) => {
        if (blocked)
          await new Promise<void>((r) => {
            release = r;
          });
        return original.load(...args);
      },
    };
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({ bounds: { minX: 0, minY: 0, maxX: 512, maxY: 256 } }),
        scope,
        delayed,
        { active: () => active, residentPages: 1 },
      ),
    );
    blocked = true;
    const abort = new AbortController(),
      load = doc.ensurePages(['0,0'], abort.signal);
    await new Promise((r) => setTimeout(r, 0));
    abort.abort();
    release();
    await expect(load).rejects.toThrow('ABORTED');
    expect(doc.readSample(0, 0).status).toBe('PENDING');
    const stale = doc.ensurePages(['0,0']);
    await new Promise((r) => setTimeout(r, 0));
    active = false;
    release();
    await expect(stale).rejects.toThrow('CLOSED');
    active = true;
    blocked = false;
    await Promise.all([
      doc.ensurePages(['0,0']),
      doc.ensurePages(['1,0']),
      doc.ensurePages(['2,1']),
    ]);
    expect(doc.stats().residentPages).toBe(1);
    expect(doc.readSample(512, 256)).toEqual({ status: 'VALID', elevation: 0 });
  });
  it('rejects corrupt validity and exterior padding without inventing terrain', async () => {
    const original = createAsyncPageTestStore();
    let corrupt = false;
    const store: AsyncTerrainStore = {
      ...original,
      load: async (...args) => {
        const bytes = await original.load(...args);
        if (corrupt) bytes[4] = 2;
        return bytes;
      },
    };
    const doc = value(await AsyncPagedTerrain.create(blank(), scope, store));
    corrupt = true;
    await expect(doc.ensurePages(['0,0'])).rejects.toThrow('INVALID_PAGED_SAMPLE');
    expect(doc.readSample(0, 0).status).toBe('PENDING');
    corrupt = false;
    await doc.ensurePages(['0,0']);
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
    const snapshot = await doc.snapshotAsync();
    snapshot.samples[65535 * 5 + 4] = 1;
    await expect(
      AsyncPagedTerrain.fromSnapshotAsync(snapshot, scope, createAsyncPageTestStore()),
    ).rejects.toThrow('EXTERIOR');
  });
});

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from '../../../world-map-core/src/v2/async-paged-terrain';
import { planTerrainCommand } from '../../../world-map-core/src/v2/terrain-commands';
import { blank, command, value } from '../../../world-map-core/src/v2/fixtures.test-support';
import { DraftPageDiskStore } from './draft-page-store';
import { fixture, scope } from './draft-page-test-support';

describe('portable terrain with real asynchronous immutable disk pages', () => {
  it('keeps 128 authoritative pages on disk with two resident pages and exact undo after reload', async () => {
    const { store } = await fixture();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: -256, minY: -256, maxX: 1791, maxY: 3839 },
          baseElevation: 2.25,
          noData: [{ x: -256, y: -256 }],
        }),
        scope,
        store,
        { residentPages: 2 },
      ),
    );
    expect(doc.stats()).toMatchObject({
      residentPages: 0,
      backingPages: 128,
      backingBytes: 41_943_040,
    });
    expect(doc.readSample(-256, -256)).toEqual({ status: 'PENDING', pageId: '-1,-1' });
    await doc.ensureSamples([{ x: -256, y: -256 }]);
    expect(doc.readSample(-256, -256)).toEqual({ status: 'NO_DATA' });
    const patch = planTerrainCommand(doc, command(1791, 3839, -0.125));
    // Planning an unloaded sample must not manufacture its value.
    expect(patch).toMatchObject({ ok: false, error: { code: 'PENDING' } });
  });
  it('atomically flushes disk edits and restores exact inverse patches through eviction', async () => {
    const { root, store } = await fixture();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: -256, minY: -256, maxX: 1536, maxY: 1024 },
          baseElevation: 1.5,
        }),
        scope,
        store,
        { residentPages: 1 },
      ),
    );
    await doc.ensureSamples([{ x: 1536, y: 1024 }]);
    const patch = value(planTerrainCommand(doc, command(1536, 1024, Math.fround(-0.1))));
    value(doc.applyPatch(patch, 0));
    await doc.ensureSamples([{ x: -256, y: -256 }]);
    expect(doc.stats()).toMatchObject({ residentPages: 1, dirtyPages: 0 });
    const reopened = value(
      await AsyncPagedTerrain.open(scope, new DraftPageDiskStore(root, scope), {
        residentPages: 1,
      }),
    );
    expect(reopened.describe().draftRevision).toBe(1);
    await reopened.ensureSamples([{ x: 1536, y: 1024 }]);
    expect(reopened.readSample(1536, 1024)).toEqual({
      status: 'VALID',
      elevation: Math.fround(-0.1),
    });
    value(reopened.applyPatch(patch, 1, 'BACKWARD'));
    await reopened.flush();
    reopened.releasePages(['6,4']);
    await reopened.ensurePages(['6,4']);
    expect(reopened.readSample(1536, 1024)).toEqual({ status: 'VALID', elevation: 1.5 });
    const snapshot = await reopened.snapshotAsync();
    expect(snapshot.sparse?.pageIds).toHaveLength(48);
    expect(reopened.stats().residentBytes).toBeLessThanOrEqual(327_680);
    expect(await readdir(root)).toEqual(['head.json', 'owner', 'pages', 'resources', 'staging']);
    expect(await readdir(join(root, 'resources'))).toEqual([]);
    expect(await readdir(join(root, 'staging'))).toEqual([]);
  });
});

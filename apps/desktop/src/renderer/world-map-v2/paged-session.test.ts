import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import {
  blank,
  command,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { PagedDocumentSession } from './paged-session';
import { snapshotPagedTile } from './async-paged-projection';
import { buildTile, snapshotTile, projectionTag } from './tile-projection';
import { restoreTerrain } from '@hairuibo/world-map-core';

const epoch = '00000000-0000-4000-8000-000000000099';
async function fixture(capacity = 1) {
  const terrain = value(
    await AsyncPagedTerrain.create(
      blank({
        bounds: { minX: -256, minY: -256, maxX: 768, maxY: 768 },
        noData: [{ x: 255, y: 255 }],
      }),
      { ...identity, sessionEpoch: epoch },
      createAsyncPageTestStore(),
      { residentPages: capacity },
    ),
  );
  let saved = 0,
    fail = false;
  const session = new PagedDocumentSession(terrain, epoch, {
    connect: async () => true,
    request: async () => {
      if (fail) throw new Error('SAVE_FAILED');
      return { revision: ++saved };
    },
  });
  return {
    terrain,
    session,
    failSave: () => {
      fail = true;
    },
    saveCount: () => saved,
  };
}
describe('paged authority, history and derived projections', () => {
  it('exposes read-only terrain and rejects unmanaged structural changes without reporting clean', async () => {
    const { terrain, session } = await fixture();
    expect('expand' in session.terrain).toBe(false);
    expect('applyPatch' in session.terrain).toBe(false);
    expect(
      () =>
        new PagedDocumentSession(terrain, crypto.randomUUID(), {
          connect: async () => true,
          request: async () => null,
        }),
    ).toThrow('SCOPE');
    await terrain.expand({ minX: -256, minY: -256, maxX: 1024, maxY: 768 }, 0);
    expect(session.state().dirty).toBe(true);
    await expect(session.apply(session.token(), command(0, 0, 4))).rejects.toThrow('UNMANAGED');
    await expect(session.save()).rejects.toThrow('UNMANAGED');
    await session.close();
  });
  it('keeps exact undo/redo across unloaded regions and distinguishes paging from manual Save', async () => {
    const { terrain, session, saveCount } = await fixture();
    value(await session.apply(session.token(), command(-256, -256, -0.1)));
    await terrain.flush();
    terrain.releasePages(['-1,-1']);
    expect(saveCount()).toBe(0);
    expect(session.state().dirty).toBe(true);
    value(await session.history(true));
    expect(terrain.readSample(-256, -256)).toEqual({ status: 'VALID', elevation: 0 });
    expect(session.state().dirty).toBe(false);
    value(await session.history(false));
    expect(terrain.readSample(-256, -256)).toEqual({
      status: 'VALID',
      elevation: Math.fround(-0.1),
    });
    expect(await session.save()).toBe(1);
    expect(session.state().dirty).toBe(false);
    await terrain.flush();
    terrain.releasePages(['-1,-1']);
    value(await session.history(true));
    expect(session.state().dirty).toBe(true);
    value(await session.history(false));
    expect(session.state().dirty).toBe(false);
    value(await session.history(true));
    value(await session.apply(session.token(), command(-256, -256, 5)));
    expect(session.state().redoDepth).toBe(0);
    await session.close();
  });
  it('retains dirty edits after failed Save and rejects stale scope/revision operations', async () => {
    const { terrain, session, failSave } = await fixture(),
      token = session.token();
    value(await session.apply(token, command(0, 0, 17)));
    await expect(session.apply(token, command(0, 0, 18))).rejects.toThrow('REVISION');
    await expect(
      session.apply({ ...session.token(), projectId: crypto.randomUUID() }, command(0, 0, 18)),
    ).rejects.toThrow('SCOPE');
    failSave();
    await expect(session.save()).rejects.toThrow('SAVE_FAILED');
    expect(session.state().dirty).toBe(true);
    expect(session.state().savedRevision).toBe(0);
    await terrain.ensurePages(['0,0']);
    expect(terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 17 });
    await session.close(true);
  });
  it('streams a nine-owner halo with capacity one and matches exact negative/corner/NoData mesh output', async () => {
    const { terrain, session } = await fixture();
    for (const [x, y, height] of [
      [0, 0, 10],
      [256, 256, 29],
      [-256, -256, -3],
    ] as const)
      value(await session.apply(session.token(), command(x, y, height)));
    const contours = { interval: 5, minimum: -10, maximum: 40 },
      tag = projectionTag(session.token());
    const full = value(restoreTerrain(await terrain.snapshotAsync()));
    for (const id of ['0,0', '-1,-1', '1,1']) {
      const streamed = await snapshotPagedTile(terrain, tag, id, contours),
        expected = snapshotTile(full, tag, id, contours);
      expect(streamed.heights).toEqual(expected.heights);
      expect(streamed.valid).toEqual(expected.valid);
      expect(buildTile(streamed).indices).toEqual(buildTile(expected).indices);
      expect(buildTile(streamed).normals).toEqual(buildTile(expected).normals);
      expect(buildTile(streamed).contours).toEqual(buildTile(expected).contours);
      expect(terrain.stats().residentPages).toBeLessThanOrEqual(1);
    }
    const aborted = new AbortController();
    aborted.abort();
    await expect(snapshotPagedTile(terrain, tag, '0,0', contours, aborted.signal)).rejects.toThrow(
      'cancelled',
    );
    await expect(
      snapshotPagedTile(terrain, { ...tag, sessionEpoch: crypto.randomUUID() }, '0,0', contours),
    ).rejects.toThrow('STALE');
    value(await session.apply(session.token(), command(0, 0, 2)));
    await expect(snapshotPagedTile(terrain, tag, '0,0', contours)).rejects.toThrow('STALE');
    await session.close();
  });
});

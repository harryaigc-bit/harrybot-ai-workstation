import { describe, expect, it } from 'vitest';
import { OrthographicCamera } from 'three';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type { TileProjection, TileSnapshot } from './tile-projection';
import { buildTile } from './tile-projection';
import { PagedDocumentSession } from './paged-session';
import { UnifiedViewport, cameraCoverage, viewportTileIds } from './unified-viewport';
import {
  blank,
  command,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';

async function fixture() {
  const epoch = crypto.randomUUID();
  const terrain = value(
    await AsyncPagedTerrain.create(
      blank({
        bounds: { minX: -512, minY: -512, maxX: 768, maxY: 768 },
      }),
      { ...identity, sessionEpoch: epoch },
      createAsyncPageTestStore(),
      { residentPages: 2 },
    ),
  );
  const session = new PagedDocumentSession(terrain, epoch, {
    connect: async () => true,
    request: async () => ({ revision: 1 }),
  });
  const publications: ReadonlyMap<string, TileProjection>[] = [];
  const jobs: string[] = [];
  const execute = async (snapshot: TileSnapshot) => {
    jobs.push(snapshot.id);
    return buildTile(snapshot);
  };
  const viewport = new UnifiedViewport(
    terrain,
    execute,
    (tiles, tag) => {
      publications.push(tiles);
      viewport.markApplied('two', tag);
      viewport.markApplied('three', tag);
    },
    () => session.token(),
  );
  return { terrain, session, publications, jobs, viewport };
}

describe('bounded world viewport projection', () => {
  it('treats the 2D view as current when 3D is unavailable, including after context loss', async () => {
    const { terrain, session } = await fixture();
    const viewport = new UnifiedViewport(
      terrain,
      async (snapshot) => buildTile(snapshot),
      (_tiles, tag) => viewport.markApplied('two', tag),
      () => session.token(),
      false,
    );
    viewport.setCoverage(['0,0']);
    await viewport.waitForIdle();
    expect(viewport.state()).toMatchObject({ current: true, two: expect.any(Object), three: null });
    viewport.contextLost();
    expect(viewport.state().current).toBe(true);
    viewport.setThreeAvailable(true);
    expect(viewport.state().current).toBe(false);
    viewport.markApplied('three', viewport.state().target);
    expect(viewport.state().current).toBe(true);
    viewport.dispose();
  });

  it('keeps the 2D projection current after a live 3D context is lost', async () => {
    const { viewport } = await fixture();
    viewport.setCoverage(['0,0']);
    await viewport.waitForIdle();
    const tag = viewport.state().target;
    expect(viewport.markApplied('three', tag)).toBe(true);
    expect(viewport.state().current).toBe(true);

    viewport.contextLost();
    viewport.setThreeAvailable(false);
    expect(viewport.state()).toMatchObject({ current: true, three: null });
    viewport.dispose();
  });

  it('covers negative coordinates, all four corners and multiple adjacent regions', async () => {
    const { terrain, viewport } = await fixture();
    expect(viewportTileIds(terrain, { minX: -512, minY: -512, maxX: -511, maxY: -511 })).toEqual([
      '-2,-2',
    ]);
    expect(viewportTileIds(terrain, { minX: 767, minY: -512, maxX: 768, maxY: -511 })).toEqual([
      '2,-2',
    ]);
    expect(viewportTileIds(terrain, { minX: -512, minY: 767, maxX: -511, maxY: 768 })).toEqual([
      '-2,2',
    ]);
    expect(viewportTileIds(terrain, { minX: 767, minY: 767, maxX: 768, maxY: 768 })).toEqual([
      '2,2',
    ]);
    const coverage = viewportTileIds(terrain, { minX: -100, minY: -100, maxX: 300, maxY: 300 });
    expect(new Set(coverage)).toEqual(
      new Set(['-1,-1', '0,-1', '1,-1', '-1,0', '0,0', '1,0', '-1,1', '0,1', '1,1']),
    );
    expect(viewportTileIds(terrain, terrain.describe().bounds)).toHaveLength(16);
    viewport.setCoverage(coverage);
    await viewport.waitForIdle();
    expect(viewport.state().current).toBe(true);
    expect(viewport.tiles.size).toBe(9);
    expect(terrain.stats().residentPages).toBeLessThanOrEqual(2);
    expect(terrain.describe().draftRevision).toBe(0);
    viewport.dispose();
  });

  it('uses the 3D frustum and moves coverage across regions without changing terrain', async () => {
    const { terrain, session, viewport } = await fixture();
    const camera = new OrthographicCamera(-80, 80, 80, -80, 1, 1500);
    camera.position.set(-380, 1000, 380);
    camera.up.set(0, 0, -1);
    camera.lookAt(-380, 0, 380);
    camera.updateMatrixWorld(true);
    expect(cameraCoverage(terrain, camera)).toEqual(['-2,-2']);
    viewport.setCoverage(cameraCoverage(terrain, camera));
    await viewport.waitForIdle();
    camera.position.set(650, 1000, -650);
    camera.lookAt(650, 0, -650);
    camera.updateMatrixWorld(true);
    expect(cameraCoverage(terrain, camera)).toEqual(['2,2']);
    viewport.setCoverage(cameraCoverage(terrain, camera));
    await viewport.waitForIdle();
    expect([...viewport.tiles.keys()]).toEqual(['2,2']);
    expect(session.state().dirty).toBe(false);
    expect(terrain.describe().draftRevision).toBe(0);
    viewport.dispose();
  });

  it('retains the previous map while loading and discards obsolete camera jobs', async () => {
    const { terrain, session } = await fixture();
    const waiting: { snapshot: TileSnapshot; resolve: (projection: TileProjection) => void }[] = [];
    const applied: string[][] = [];
    const viewport = new UnifiedViewport(
      terrain,
      (snapshot) =>
        new Promise((resolve) => {
          waiting.push({ snapshot, resolve });
        }),
      (tiles) => applied.push([...tiles.keys()]),
      () => session.token(),
    );
    viewport.setCoverage(['-2,-2']);
    await until(() => waiting.length === 1);
    waiting[0]!.resolve(buildTile(waiting[0]!.snapshot));
    await viewport.waitForIdle();
    viewport.setCoverage(['0,0']);
    await until(() => waiting.length === 2);
    expect([...viewport.tiles.keys()]).toEqual(['-2,-2']);
    expect(viewport.state().loading).toBe(true);
    viewport.setCoverage(['2,2']);
    waiting[1]!.resolve(buildTile(waiting[1]!.snapshot));
    await until(() => waiting.length === 3);
    expect([...viewport.tiles.keys()]).toEqual(['-2,-2']);
    waiting[2]!.resolve(buildTile(waiting[2]!.snapshot));
    await viewport.waitForIdle();
    expect(applied).toEqual([['-2,-2'], ['2,2']]);
    expect(viewport.state().staleResults).toBe(1);
    viewport.dispose();
  });

  it('invalidates derivative halos and reuses unchanged projections on a new revision', async () => {
    const { viewport, session, jobs, publications } = await fixture();
    viewport.setCoverage(['-1,0', '0,0', '2,2']);
    await viewport.waitForIdle();
    const unchanged = viewport.tiles.get('2,2')!.positions;
    const receipt = value(await session.apply(session.token(), command(0, 20, 30)));
    viewport.invalidate(receipt.dirty);
    expect(publications).toHaveLength(1);
    await viewport.waitForIdle();
    expect(jobs.filter((id) => id === '-1,0')).toHaveLength(2);
    expect(jobs.filter((id) => id === '0,0')).toHaveLength(2);
    expect(jobs.filter((id) => id === '2,2')).toHaveLength(1);
    expect(viewport.tiles.get('2,2')!.positions).toBe(unchanged);
    expect(viewport.state().target.draftRevision).toBe(1);
    expect(viewport.state().current).toBe(true);
    viewport.contextLost();
    expect(viewport.state().current).toBe(false);
    viewport.markApplied('three', viewport.state().target);
    expect(viewport.state().current).toBe(true);
    viewport.dispose();
    expect(viewport.tiles.size).toBe(0);
    expect(viewport.state().current).toBe(false);
  });
});

async function until(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Projection did not reach expected state');
}

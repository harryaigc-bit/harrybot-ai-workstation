import { describe, it, expect } from 'vitest';
import { createFixture } from './fixtures';
import { TerrainEditController } from './edit-controller';
import { buildTile, type TileProjection, type TileSnapshot } from './tile-projection';
import { ProjectionCoordinator } from './projection-coordinator';
import { captureTerrain, createBlankTerrain } from '@hairuibo/world-map-core';
const point = { east: 0, north: 0 };
const flush = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
describe('Phase 2B async convergence and lifecycle', () => {
  it('prunes vanished display tiles on history shrink and restores them on undo', async () => {
    const s = createFixture('flat');
    const q = new ProjectionCoordinator(
      s,
      (snap) => Promise.resolve(buildTile(snap)),
      (_, t) => {
        q.markApplied('two', t);
        q.markApplied('three', t);
      },
    );
    q.invalidate();
    await flush();
    expect(q.tiles.size).toBe(4);
    const small = createBlankTerrain({
      ...s.snapshot().terrain,
      bounds: { minX: 0, minY: 0, maxX: 32, maxY: 32 },
    });
    if (!small.ok) throw new Error('fixture');
    const restored = s.restore(s.state().token, captureTerrain(small.value));
    if (!restored.ok) throw new Error(restored.error.message);
    q.invalidate(restored.value.dirty);
    await flush();
    expect([...q.tiles.keys()]).toEqual(['0,0']);
    expect(q.state().current).toBe(true);
    const undo = s.undo(s.state().token);
    if (!undo.ok || !undo.value) throw new Error('undo');
    q.invalidate(undo.value.dirty);
    await flush();
    expect(q.tiles.size).toBe(4);
    expect(q.state().current).toBe(true);
  });
  it('drops in-flight tile work that no longer belongs to restored bounds', async () => {
    const s = createFixture('flat'),
      jobs: { s: TileSnapshot; resolve: (p: TileProjection) => void }[] = [];
    const q = new ProjectionCoordinator(
      s,
      (snap) => new Promise((resolve) => jobs.push({ s: snap, resolve })),
      (_, t) => {
        q.markApplied('two', t);
        q.markApplied('three', t);
      },
    );
    q.invalidate();
    const old = jobs.shift(),
      small = createBlankTerrain({
        ...s.snapshot().terrain,
        bounds: { minX: 0, minY: 0, maxX: 32, maxY: 32 },
      });
    if (!small.ok) throw new Error('fixture');
    const restored = s.restore(s.state().token, captureTerrain(small.value));
    if (!restored.ok) throw new Error('restore');
    q.invalidate(restored.value.dirty);
    if (old) old.resolve(buildTile(old.s));
    await flush();
    const latest = jobs.shift();
    if (latest) latest.resolve(buildTile(latest.s));
    await flush();
    expect(q.state().current).toBe(true);
    expect([...q.tiles.keys()]).toEqual(['0,0']);
  });
  it('drops stale/cross-session worker replies and converges both views', async () => {
    const s = createFixture('flat'),
      jobs: { s: TileSnapshot; resolve: (p: TileProjection) => void }[] = [];
    const q = new ProjectionCoordinator(
      s,
      (snap) => new Promise((resolve) => jobs.push({ s: snap, resolve })),
      (_, t) => {
        q.markApplied('two', t);
        q.markApplied('three', t);
      },
    );
    q.invalidate();
    const old = jobs.shift();
    expect(old).toBeDefined();
    const c = new TerrainEditController(s, (r) => q.invalidate(r.dirty));
    c.numeric(point, 6);
    if (old) old.resolve(buildTile(old.s));
    await flush();
    expect(q.state().current).toBe(false);
    const wrong = jobs.shift();
    if (wrong) {
      const p = buildTile(wrong.s);
      p.tag.sessionEpoch = 'wrong';
      wrong.resolve(p);
    }
    await flush();
    expect(q.state().current).toBe(false);
    for (let i = 0; i < 8; i++) {
      const job = jobs.shift();
      if (job) job.resolve(buildTile(job.s));
      await flush();
    }
    expect(q.state().current).toBe(true);
    expect(q.state().two?.draftRevision).toBe(1);
    expect(q.state().three).toEqual(q.state().two);
  });
  it('dirty updates preserve unaffected tile buffers, context recovery rebuilds all', async () => {
    const s = createFixture('flat');
    let count = 0;
    const q = new ProjectionCoordinator(
      s,
      (snap) => {
        count++;
        return Promise.resolve(buildTile(snap));
      },
      (_, t) => {
        q.markApplied('two', t);
        q.markApplied('three', t);
      },
    );
    q.invalidate();
    await flush();
    expect(count).toBe(4);
    const old = q.tiles.get('-1,-1');
    new TerrainEditController(s, (r) => q.invalidate(r.dirty)).numeric({ east: 20, north: 20 }, 7);
    await flush();
    expect(count).toBe(5);
    expect(q.tiles.get('-1,-1')).toBe(old);
    q.contextLost();
    expect(q.state().current).toBe(false);
    q.recover();
    await flush();
    expect(count).toBe(9);
    expect(q.state().current).toBe(true);
  });
  it('dispose prevents late results from publishing', async () => {
    const s = createFixture('flat');
    let complete: (() => void) | undefined,
      published = 0;
    const q = new ProjectionCoordinator(
      s,
      (snap) =>
        new Promise((resolve) => {
          complete = () => resolve(buildTile(snap));
        }),
      () => {
        published++;
      },
    );
    q.invalidate();
    q.dispose();
    complete?.();
    await flush();
    expect(q.tiles.size).toBe(0);
    expect(published).toBe(0);
    expect(q.state().current).toBe(false);
  });
  it('marks worker failure as not current and can explicitly recover', async () => {
    const s = createFixture('flat');
    let fail = true;
    const q = new ProjectionCoordinator(
      s,
      (snap) =>
        fail ? Promise.reject(new Error('worker failed')) : Promise.resolve(buildTile(snap)),
      (_, t) => {
        q.markApplied('two', t);
        q.markApplied('three', t);
      },
    );
    q.invalidate();
    await flush();
    expect(q.state().error).toContain('worker failed');
    expect(q.state().current).toBe(false);
    fail = false;
    q.recover();
    await flush();
    expect(q.state().current).toBe(true);
  });
});

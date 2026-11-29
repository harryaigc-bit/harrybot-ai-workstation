import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type { TerrainSessionToken } from '@hairuibo/shared-types';
import { UnifiedViewport } from './unified-viewport';
import { buildTile, type TileProjection, type TileSnapshot } from './tile-projection';
import {
  blank,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';

async function fixture() {
  const epoch = crypto.randomUUID();
  const terrain = value(
    await AsyncPagedTerrain.create(
      blank({
        bounds: { minX: 0, minY: 0, maxX: 1280, maxY: 1280 },
      }),
      { ...identity, sessionEpoch: epoch },
      createAsyncPageTestStore(),
      { residentPages: 1 },
    ),
  );
  const token: TerrainSessionToken = {
    schemaVersion: '2.0.0',
    ...identity,
    sessionEpoch: epoch,
    sessionId: crypto.randomUUID(),
    expectedRevision: 0,
  };
  return { terrain, token };
}

async function until(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Projection did not reach expected state');
}

describe('viewport lifecycle and scope guards', () => {
  it('bounds retained tile cache while streaming through many regions', async () => {
    const { token } = await fixture();
    const terrain = value(
      await AsyncPagedTerrain.create(
        blank({
          bounds: { minX: 0, minY: 0, maxX: 2048, maxY: 2048 },
        }),
        { ...identity, sessionEpoch: token.sessionEpoch },
        createAsyncPageTestStore(),
        { residentPages: 1 },
      ),
    );
    let executions = 0;
    const viewport = new UnifiedViewport(
      terrain,
      async (snapshot) => {
        executions++;
        return {
          tag: snapshot.tag,
          id: snapshot.id,
          displayOrigin: snapshot.displayOrigin,
          positions: new Float32Array(),
          normals: new Float32Array(),
          colors: new Float32Array(),
          indices: new Uint32Array(),
          contours: new Float32Array(),
        };
      },
      () => {},
      () => token,
    );
    for (let batch = 0; batch < 3; batch++) {
      viewport.setCoverage(
        Array.from(
          { length: 16 },
          (_, index) => `${index % 8},${Math.floor(index / 8) + batch * 2}`,
        ),
      );
      await viewport.waitForIdle();
      expect(viewport.state().cachedTiles).toBeLessThanOrEqual(32);
      expect(viewport.tiles.size).toBe(16);
      expect(terrain.stats().residentPages).toBeLessThanOrEqual(1);
    }
    expect(executions).toBe(48);
    expect(viewport.state().cachedTiles).toBe(32);
    viewport.setCoverage(['0,0']);
    await viewport.waitForIdle();
    expect(executions).toBe(49);
    viewport.dispose();
  }, 10_000);

  it.each(['expectedRevision', 'sessionEpoch', 'documentId'] as const)(
    'drops a pending worker result when %s changes',
    async (field) => {
      const fixtureValue = await fixture();
      const terrain = fixtureValue.terrain;
      let token = fixtureValue.token;
      let resolve: ((projection: TileProjection) => void) | undefined;
      let snapshot: TileSnapshot | undefined;
      let publications = 0;
      const viewport = new UnifiedViewport(
        terrain,
        (input) =>
          new Promise((complete) => {
            resolve = complete;
            snapshot = input;
          }),
        () => {
          publications++;
        },
        () => token,
      );
      viewport.setCoverage(['0,0']);
      await until(() => snapshot !== undefined);
      token = {
        ...token,
        [field]: field === 'expectedRevision' ? token.expectedRevision + 1 : crypto.randomUUID(),
      };
      resolve?.(buildTile(snapshot!));
      await viewport.waitForIdle();
      expect(publications).toBe(0);
      expect(viewport.state().error).toContain('STALE');
      expect(viewport.state().staleResults).toBe(1);
      expect(viewport.state().current).toBe(false);
      viewport.dispose();
    },
  );

  it('completes rapid changes to already cached coverage and requires each view to apply', async () => {
    const { terrain, token } = await fixture();
    const publications: string[][] = [];
    const viewport = new UnifiedViewport(
      terrain,
      async (snapshot) => buildTile(snapshot),
      (tiles) => {
        publications.push([...tiles.keys()]);
      },
      () => token,
    );
    viewport.setCoverage(['0,0', '1,0']);
    await viewport.waitForIdle();
    viewport.markApplied('two', viewport.state().target);
    viewport.markApplied('three', viewport.state().target);
    expect(viewport.state().current).toBe(true);
    viewport.setCoverage(['0,0']);
    viewport.setCoverage(['1,0']);
    await viewport.waitForIdle();
    expect(publications.at(-1)).toEqual(['1,0']);
    expect(viewport.state().current).toBe(false);
    viewport.markApplied('two', viewport.state().target);
    viewport.markApplied('three', viewport.state().target);
    expect(viewport.state().current).toBe(true);
    viewport.dispose();
  });

  it('keeps the last map after a worker error, retries coverage and drops disposed work', async () => {
    const { terrain, token } = await fixture();
    let fail = false;
    const viewport = new UnifiedViewport(
      terrain,
      async (snapshot) => {
        if (fail) throw new Error('WORKER_TEST_FAILURE');
        return buildTile(snapshot);
      },
      () => {},
      () => token,
    );
    viewport.setCoverage(['0,0']);
    await viewport.waitForIdle();
    fail = true;
    viewport.setCoverage(['1,0']);
    await viewport.waitForIdle();
    expect([...viewport.tiles.keys()]).toEqual(['0,0']);
    expect(viewport.state().error).toContain('WORKER_TEST_FAILURE');
    fail = false;
    viewport.setCoverage(['1,0']);
    await viewport.waitForIdle();
    expect([...viewport.tiles.keys()]).toEqual(['1,0']);
    viewport.setCoverage(['2,0']);
    viewport.dispose();
    await viewport.waitForIdle();
    expect(viewport.tiles.size).toBe(0);
    expect(viewport.state().loading).toBe(false);
    expect(terrain.describe().draftRevision).toBe(0);
  });

  it('rejects invalid or oversized coverage before scheduling any worker work', async () => {
    const { terrain, token } = await fixture();
    let jobs = 0;
    const viewport = new UnifiedViewport(
      terrain,
      async (snapshot) => {
        jobs++;
        return buildTile(snapshot);
      },
      () => {},
      () => token,
    );
    expect(() => viewport.setCoverage(['0,0,0'])).toThrow('Invalid');
    expect(() => viewport.setCoverage(['-1,0'])).toThrow('outside');
    expect(() =>
      viewport.setCoverage(Array.from({ length: 17 }, (_, index) => `${index},0`)),
    ).toThrow('budget');
    expect(jobs).toBe(0);
    viewport.dispose();
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { SceneObject, TerrainSessionToken, TerrainV2Result } from '@hairuibo/shared-types';
import {
  AsyncPagedTerrain,
  emptyScene,
  makeSceneObject,
  resolveObject,
  restoreTerrain,
  sampleHeight,
} from '@hairuibo/world-map-core';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { fixtureInput } from './fixtures';
import { sceneObjectGeometry } from './scene-geometry';
import { prepareSceneReader } from './async-scene-reader';

function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function setup() {
  const store = createAsyncPageTestStore();
  const scope = { ...fixtureInput().identity, sessionEpoch: crypto.randomUUID() };
  const document = value(
    await AsyncPagedTerrain.create(
      {
        ...fixtureInput(),
        bounds: { minX: -256, minY: -256, maxX: 512, maxY: 256 },
        baseElevation: Math.fround(0.1),
        noData: [{ x: -5, y: -5 }],
      },
      scope,
      store,
      { residentPages: 1 },
    ),
  );
  const token: TerrainSessionToken = {
    schemaVersion: '2.0.0',
    ...scope,
    sessionId: crypto.randomUUID(),
    expectedRevision: 0,
  };
  const object = (kind: SceneObject['kind'], east: number, north: number): SceneObject =>
    makeSceneObject(crypto.randomUUID(), crypto.randomUUID(), kind, { east, north });
  return { document, token, store, object };
}

describe('bounded scene samples from authoritative asynchronous pages', () => {
  it('streams negative and cross-page path edges at capacity one with exact geometry', async () => {
    const { document, token, object } = await setup();
    const road = object('ROAD', -255.5, -1);
    road.geometry = {
      ...road.geometry,
      type: 'PATH',
      width: 3,
      curved: true,
      points: [
        { east: 0, north: 0 },
        { east: 255.5, north: 2 },
        { east: 510, north: 0 },
      ],
    };
    const scene = { ...emptyScene(), objects: [road] };
    const original = value(restoreTerrain(await document.snapshotAsync()));
    const load = vi.spyOn(document, 'ensurePages');
    const reader = await prepareSceneReader(document, scene, token);
    expect(load.mock.calls.every(([ids]) => ids.length === 1)).toBe(true);
    expect(document.stats().residentPages).toBeLessThanOrEqual(1);
    expect(document.describe().draftRevision).toBe(0);
    const resolved = resolveObject(scene, road, reader);
    expect(resolved).toEqual(resolveObject(scene, road, original));
    const actual = sceneObjectGeometry(road, resolved.transform, reader);
    const expected = sceneObjectGeometry(road, resolved.transform, original);
    expect(actual.getAttribute('position').array).toEqual(expected.getAttribute('position').array);
    expect(actual.index?.array).toEqual(expected.index?.array);
    expect(actual.index?.count).toBeGreaterThan(0);
    actual.dispose();
    expected.dispose();
  });

  it('collects parent anchors and exact outer-boundary lattice samples', async () => {
    const { document, token, object } = await setup();
    const parent = object('BUILDING', 512, 256);
    const child = object('ROOM', 2, 3);
    child.parentId = parent.id;
    child.anchor = 'FIXED_WORLD';
    const scene = { ...emptyScene(), objects: [child, parent] };
    const reader = await prepareSceneReader(document, scene, token);
    expect(sampleHeight(reader, 512, 256)).toEqual({
      status: 'VALID',
      elevation: Math.fround(0.1),
    });
    expect(resolveObject(scene, child, reader)).toMatchObject({
      status: 'VALID',
      transform: { east: 514, north: 259 },
    });
    expect(document.stats().residentPages).toBe(1);
  });

  it('uses a resolved parent rotation and scale for child path edges', async () => {
    const { document, token, object } = await setup();
    const parent = object('BUILDING', -120, -80);
    parent.transform = { ...parent.transform, rotation: 37, scale: 1.25 };
    const road = object('ROAD', 4, 5);
    road.parentId = parent.id;
    road.geometry = {
      ...road.geometry,
      type: 'PATH',
      width: 3,
      curved: true,
      points: [
        { east: 0, north: 0 },
        { east: 200, north: 40 },
        { east: 350, north: 0 },
      ],
    };
    const scene = { ...emptyScene(), objects: [road, parent] };
    const original = value(restoreTerrain(await document.snapshotAsync()));
    const reader = await prepareSceneReader(document, scene, token);
    const resolved = resolveObject(scene, road, reader);
    expect(resolved).toEqual(resolveObject(scene, road, original));
    const actual = sceneObjectGeometry(road, resolved.transform, reader);
    const expected = sceneObjectGeometry(road, resolved.transform, original);
    expect(actual.getAttribute('position').array).toEqual(expected.getAttribute('position').array);
    expect(actual.index?.array).toEqual(expected.index?.array);
    expect(actual.index?.count).toBeGreaterThan(0);
    actual.dispose();
    expected.dispose();
  });

  it('keeps NoData exact and unknown samples pending while detaching result and descriptor reads', async () => {
    const { document, token, object } = await setup();
    const tree = object('TREE', -5, -5);
    const reader = await prepareSceneReader(document, { ...emptyScene(), objects: [tree] }, token);
    expect(sampleHeight(reader, -5, -5)).toEqual({ status: 'NO_DATA' });
    expect(reader.readSample(-5, -5)).toEqual({ status: 'NO_DATA' });
    expect(reader.readSample(100, 100)).toEqual({ status: 'PENDING', pageId: '0,0' });
    expect(reader.readSample(513, 0)).toEqual({ status: 'OUTSIDE' });
    expect(reader.readSample(1.5, 0)).toEqual({ status: 'INVALID_COORDINATE' });
    Object.assign(reader.describe().bounds, { maxX: 9999 });
    Object.assign(reader.readSample(-4, -5), { elevation: 999 });
    expect(reader.describe().bounds.maxX).toBe(512);
    expect(reader.readSample(-4, -5)).toEqual({ status: 'VALID', elevation: Math.fround(0.1) });
    expect(Object.keys(reader)).toEqual(['describe', 'readSample']);
    document.close(true);
    expect(reader.readSample(-5, -5)).toEqual({ status: 'NO_DATA' });
  });

  it('rejects wrong scope, stale revision and pre-cancelled work before loading', async () => {
    const { document, token, object } = await setup();
    const scene = { ...emptyScene(), objects: [object('TREE', 0, 0)] };
    const ensure = vi.spyOn(document, 'ensurePages');
    for (const wrong of [
      { ...token, projectId: crypto.randomUUID() },
      { ...token, sessionEpoch: crypto.randomUUID() },
      { ...token, expectedRevision: 1 },
    ])
      await expect(prepareSceneReader(document, scene, wrong)).rejects.toThrow();
    const abort = new AbortController();
    abort.abort();
    await expect(prepareSceneReader(document, scene, token, abort.signal)).rejects.toThrow('ABORT');
    expect(ensure).not.toHaveBeenCalled();
  });

  it('rejects cancelled or stale results after an asynchronous owner load', async () => {
    const { document, token, object, store } = await setup();
    const scene = { ...emptyScene(), objects: [object('TREE', -255, -255)] };
    const abort = new AbortController();
    const load = store.load.bind(store);
    vi.spyOn(store, 'load').mockImplementationOnce(async (...args) => {
      const bytes = await load(...args);
      abort.abort();
      return bytes;
    });
    await expect(prepareSceneReader(document, scene, token, abort.signal)).rejects.toThrow('ABORT');
    const ensure = document.ensurePages.bind(document);
    vi.spyOn(document, 'ensurePages').mockImplementationOnce(async (...args) => {
      await ensure(...args);
      value(
        document.applyPatch(
          {
            schemaVersion: '2.0.0',
            identity: token,
            changes: [
              {
                x: -255,
                y: -255,
                before: { valid: true, elevation: Math.fround(0.1) },
                after: { valid: true, elevation: 9 },
              },
            ],
          },
          0,
        ),
      );
    });
    await expect(prepareSceneReader(document, scene, token)).rejects.toThrow('REVISION');
  });

  it('rejects unbounded scene requests and cyclic hierarchies', async () => {
    const { document, token, object } = await setup();
    const tree = object('TREE', 0, 0);
    await expect(
      prepareSceneReader(
        document,
        {
          ...emptyScene(),
          objects: Array.from({ length: 4097 }, () => tree),
        },
        token,
      ),
    ).rejects.toThrow('BUDGET');
    tree.parentId = tree.id;
    await expect(
      prepareSceneReader(document, { ...emptyScene(), objects: [tree] }, token),
    ).rejects.toThrow('HIERARCHY');
  });

  it('enforces the derived sample budget before loading path owners', async () => {
    const { document, token, object } = await setup();
    let seed = 123;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const objects = Array.from({ length: 24 }, () => {
      const road = object('ROAD', 0, 0);
      road.anchor = 'FIXED_WORLD';
      road.geometry = {
        ...road.geometry,
        width: 3,
        curved: false,
        points: Array.from({ length: 1024 }, () => ({
          east: -250 + next() * 750,
          north: -250 + next() * 500,
        })),
      };
      return road;
    });
    const ensure = vi.spyOn(document, 'ensurePages');
    await expect(prepareSceneReader(document, { ...emptyScene(), objects }, token)).rejects.toThrow(
      'SAMPLE_BUDGET',
    );
    expect(ensure).not.toHaveBeenCalled();
    expect(document.describe().draftRevision).toBe(0);
  });
});

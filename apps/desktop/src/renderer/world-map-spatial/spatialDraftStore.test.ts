import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeWorldMapApi } from '../world-map/testing/fakeWorldMapApi';
import {
  SpatialDraftStore,
  clearParkedSpatialDrafts,
  hasParkedSpatialDraft,
  type SpatialIdentity,
} from './spatialDraftStore';

const A: SpatialIdentity = { projectId: 'proj-a', worldMapId: 'map-a1' };
const A2: SpatialIdentity = { projectId: 'proj-a', worldMapId: 'map-a2' };
const B: SpatialIdentity = { projectId: 'proj-b', worldMapId: 'map-b1' };

let fake: FakeWorldMapApi;
let counter = 0;
const newId = (): string => `test-obj-${String(++counter).padStart(6, '0')}`;
const mk = (): SpatialDraftStore => new SpatialDraftStore(fake.api(), newId);
const flush = (ms = 5): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function ready(
  store: SpatialDraftStore,
  id: SpatialIdentity = A,
  readOnly = false,
): Promise<void> {
  store.bind(id, readOnly);
  for (let i = 0; i < 100 && store.getState().phase !== 'READY'; i++) await flush();
  expect(store.getState().phase).toBe('READY');
}
const must = <T>(r: { ok: boolean; value?: T; issue?: { message: string } }): T => {
  if (!r.ok) throw new Error(r.issue?.message);
  return r.value as T;
};

beforeEach(() => {
  fake = new FakeWorldMapApi();
  clearParkedSpatialDrafts();
});
afterEach(() => clearParkedSpatialDrafts());

describe('SpatialDraftStore: one shared draft with an explicit Save', () => {
  it('loads the saved scene (empty at first), is not dirty and calls the API once', async () => {
    const store = mk();
    await ready(store);
    expect(store.getState()).toMatchObject({
      objects: [],
      dirty: false,
      revision: 0,
      readOnly: false,
    });
    expect(fake.count('loadWorldMapSpatialScene')).toBe(1);
    expect(fake.count('saveWorldMapSpatialScene')).toBe(0);
  });

  it('create/move/rotate/resize/delete mutate the shared draft, mark it dirty and persist NOTHING', async () => {
    const store = mk();
    await ready(store);
    const obstacle = must(store.create('OBSTACLE', { at: { x: 40, y: 50 } }));
    expect(store.getState()).toMatchObject({ dirty: true, selectedId: obstacle });
    expect(store.poseOf(obstacle)!.position).toMatchObject({ x: 40, y: 50 });
    store.moveWorld(obstacle, { x: 60 });
    store.rotateWorld(obstacle, { yaw: 30 });
    store.setSize(obstacle, { x: 8 });
    expect(store.poseOf(obstacle)).toMatchObject({
      position: { x: 60, y: 50 },
      rotation: { yaw: 30 },
    });
    expect(store.getState().objects.find((o) => o.id === obstacle)!.size.x).toBe(8);
    expect(fake.count('saveWorldMapSpatialScene')).toBe(0); // no autosave
    store.remove(obstacle);
    expect(store.getState().objects).toEqual([]);
    expect(store.getState().dirty).toBe(false); // back to the saved (empty) scene
  });

  it('2D-style edits keep z, pitch, roll and height; the 3D-only values are never erased', async () => {
    const store = mk();
    await ready(store);
    const id = must(store.create('OBSTACLE', { at: { x: 1, y: 2, z: 5 } }));
    store.setLocal(id, { rotation: { pitch: 20, roll: -10 } });
    store.moveWorld(id, { x: 30, y: 40 }); // what the 2D drag does
    store.rotateWorld(id, { yaw: 75 }); // what the 2D rotate does
    store.setSize(id, { x: 9, y: 2 }); // 2D footprint resize
    const o = store.getState().objects.find((x) => x.id === id)!;
    expect(o.transform.position.z).toBeCloseTo(5, 5);
    expect(o.transform.rotation.pitch).toBeCloseTo(20, 4);
    expect(o.transform.rotation.roll).toBeCloseTo(-10, 4);
    expect(o.size.z).toBe(3);
  });

  it('builds a building > floor > room > furniture hierarchy; moving the building moves everything, locals stay', async () => {
    const store = mk();
    await ready(store);
    const b = must(store.create('BUILDING', { at: { x: 100, y: 100 } }));
    const f = must(store.create('FLOOR', { parentId: b }));
    const r = must(store.create('ROOM', { parentId: f }));
    const t = must(store.create('FURNITURE', { parentId: r, at: { x: 101, y: 101, z: 0.3 } }));
    const localBefore = store.getState().objects.find((o) => o.id === t)!.transform;
    const worldBefore = store.poseOf(t)!.position;
    store.moveWorld(b, { x: 300, y: 100 });
    expect(store.getState().objects.find((o) => o.id === t)!.transform).toEqual(localBefore);
    expect(store.poseOf(t)!.position.x).toBeCloseTo(worldBefore.x + 200, 4);
    expect(store.poseOf(t)!.position.y).toBeCloseTo(worldBefore.y, 4);
  });

  it('rejects invalid parents, invalid transforms and keeps the draft unchanged', async () => {
    const store = mk();
    await ready(store);
    const b = must(store.create('BUILDING'));
    const before = store.getState().objects;
    expect(store.create('FURNITURE', { parentId: b }).ok).toBe(false); // furniture directly in a building
    expect(store.create('ROOM', { parentId: null }).ok).toBe(false);
    expect(store.setLocal(b, { position: { x: Number.NaN } }).ok).toBe(false);
    expect(store.setSize(b, { x: 0 }).ok).toBe(false);
    expect(store.reparent(b, b).ok).toBe(false);
    expect(store.getState().objects).toEqual(before);
    expect(store.getState().error).not.toBeNull();
  });

  it('explicit Save persists, clears the dirty flag and a new store (reopen) restores the exact scene', async () => {
    const store = mk();
    await ready(store);
    const b = must(store.create('BUILDING', { at: { x: 10, y: 20 } }));
    must(store.create('FLOOR', { parentId: b }));
    expect(await store.save()).toBe(true);
    expect(store.getState()).toMatchObject({ dirty: false, revision: 1, phase: 'READY' });
    expect(fake.count('saveWorldMapSpatialScene')).toBe(1);
    const saved = store.getState().objects;
    const reopened = mk();
    await ready(reopened);
    expect(reopened.getState().objects).toEqual(saved);
    expect(reopened.getState().revision).toBe(1);
  });

  it('discard returns to the saved scene without touching the server', async () => {
    const store = mk();
    await ready(store);
    const id = must(store.create('OBSTACLE'));
    await store.save();
    store.moveWorld(id, { x: 999 });
    store.create('MOUNTAIN');
    expect(store.getState().dirty).toBe(true);
    const saves = fake.count('saveWorldMapSpatialScene');
    store.discard();
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().objects).toHaveLength(1);
    expect(store.poseOf(id)!.position.x).toBe(0);
    expect(fake.count('saveWorldMapSpatialScene')).toBe(saves);
    expect(fake.spatial.get('map-a1')!.objects).toHaveLength(1);
  });

  it('a read-only project refuses every mutation and every save; loading still works', async () => {
    fake.spatial.set('map-a1', { revision: 3, objects: [] });
    const store = mk();
    await ready(store, A, true);
    expect(store.getState().revision).toBe(3);
    expect(store.create('OBSTACLE').ok).toBe(false);
    expect(store.getState().error?.code).toBe('READ_ONLY');
    expect(store.getState().objects).toEqual([]);
    expect(await store.save()).toBe(false);
    expect(fake.count('saveWorldMapSpatialScene')).toBe(0);
  });

  it('Main refusing a save as read-only keeps the draft and marks the store read-only', async () => {
    const store = mk();
    await ready(store);
    must(store.create('OBSTACLE'));
    fake.readOnly = true; // the session turned read-only underneath the page
    expect(await store.save()).toBe(false);
    expect(store.getState()).toMatchObject({ readOnly: true, dirty: true });
    expect(store.getState().objects).toHaveLength(1);
  });

  it('a revision conflict keeps the draft, says so, and reloadFromServer is an explicit way out', async () => {
    const store = mk();
    await ready(store);
    must(store.create('OBSTACLE'));
    fake.spatial.set('map-a1', { revision: 5, objects: [] }); // somebody else saved
    expect(await store.save()).toBe(false);
    expect(store.getState()).toMatchObject({ conflict: true, dirty: true });
    expect(store.getState().error?.code).toBe('HAIRUIBO_WORLDMAP_E_1621');
    await store.reloadFromServer();
    expect(store.getState()).toMatchObject({
      conflict: false,
      dirty: false,
      revision: 5,
      objects: [],
    });
  });
});

describe('SpatialDraftStore: identity isolation', () => {
  it('an unsaved draft is parked (not saved, not discarded) when the map changes and restored on return', async () => {
    const store = mk();
    await ready(store, A);
    const id = must(store.create('OBSTACLE', { at: { x: 7, y: 8 } }));
    await ready(store, A2);
    expect(store.getState().objects).toEqual([]); // nothing of map A2's neighbour leaks in
    expect(store.getState().notice).toMatch(/已暂存/);
    expect(hasParkedSpatialDraft(A)).toBe(true);
    expect(fake.count('saveWorldMapSpatialScene')).toBe(0); // never saved silently
    await ready(store, A);
    expect(store.getState()).toMatchObject({ dirty: true, selectedId: id });
    expect(store.getState().objects).toHaveLength(1);
    expect(hasParkedSpatialDraft(A)).toBe(false);
  });

  it('a draft never reaches another project, even with the same map id', async () => {
    const store = mk();
    await ready(store, A);
    must(store.create('OBSTACLE'));
    const sameMapOtherProject: SpatialIdentity = { projectId: 'proj-b', worldMapId: 'map-a1' };
    await ready(store, sameMapOtherProject);
    expect(store.getState().objects).toEqual([]);
    expect(store.getState().dirty).toBe(false);
    expect(hasParkedSpatialDraft(sameMapOtherProject)).toBe(false);
  });

  it('a pending load of the former project can never populate the new one', async () => {
    let release!: () => void;
    fake.spatialHold = new Promise<void>((r) => (release = r));
    fake.spatial.set('map-a1', { revision: 2, objects: [{ id: 'leak' }] });
    const store = mk();
    store.bind(A);
    await flush(20);
    fake.spatialHold = null;
    store.bind(B); // the identity changed while A's load is still pending
    await ready(store, B);
    release(); // A's reply arrives late
    await flush(20);
    expect(store.getState().identity).toEqual(B);
    expect(store.getState().objects).toEqual([]);
    expect(store.getState().revision).toBe(0);
  });

  it('a save reply that arrives after the identity changed is dropped', async () => {
    const store = mk();
    await ready(store, A);
    must(store.create('OBSTACLE'));
    let release!: () => void;
    fake.spatialHold = new Promise<void>((r) => (release = r));
    const saving = store.save();
    await flush(10);
    fake.spatialHold = null;
    await ready(store, B);
    release();
    expect(await saving).toBe(false);
    expect(store.getState().identity).toEqual(B);
    expect(store.getState().objects).toEqual([]);
    expect(store.getState().notice).not.toBe('已保存空间对象');
  });

  it('closing the project (null identity) clears the view and parks an unsaved draft', async () => {
    const store = mk();
    await ready(store, A);
    must(store.create('OBSTACLE'));
    store.bind(null);
    expect(store.getState()).toMatchObject({ identity: null, objects: [], phase: 'IDLE' });
    expect(hasParkedSpatialDraft(A)).toBe(true);
    await ready(store, A);
    expect(store.getState().objects).toHaveLength(1);
  });

  it('leaving the page (dispose) parks a dirty draft; a read-only reopen drops it visibly instead', async () => {
    const first = mk();
    await ready(first, A);
    must(first.create('OBSTACLE'));
    first.dispose();
    expect(hasParkedSpatialDraft(A)).toBe(true);
    const second = mk();
    second.bind(A, true); // reopened read-only: cannot be saved, so it is not resurrected
    expect(second.getState().notice).toMatch(/只读/);
    expect(hasParkedSpatialDraft(A)).toBe(false);
  });

  it('a snapshot for a different identity is refused (defence in depth)', async () => {
    const api = fake.api();
    const wrong = {
      ...api,
      loadWorldMapSpatialScene: async () => ({
        projectId: 'someone-else',
        worldMapId: 'map-a1',
        revision: 1,
        objects: [],
      }),
    };
    const store = new SpatialDraftStore(wrong, newId);
    store.bind(A);
    await flush(20);
    expect(store.getState()).toMatchObject({ phase: 'ERROR', objects: [] });
    expect(store.getState().error?.code).toBe('IDENTITY_MISMATCH');
  });
});

describe('SpatialDraftStore: selection and tools', () => {
  it('selection follows existing objects only and survives edits; deleting the selected object clears it', async () => {
    const store = mk();
    await ready(store);
    const a = must(store.create('OBSTACLE'));
    const b = must(store.create('MOUNTAIN'));
    store.select(a);
    expect(store.getState().selectedId).toBe(a);
    store.select('does-not-exist');
    expect(store.getState().selectedId).toBe(a);
    store.moveWorld(a, { x: 5 });
    expect(store.getState().selectedId).toBe(a);
    store.remove(a);
    expect(store.getState().selectedId).toBeNull();
    store.select(b);
    expect(store.getState().selectedId).toBe(b);
  });

  it('subscribers are notified on every change and can unsubscribe', async () => {
    const store = mk();
    await ready(store);
    let n = 0;
    const off = store.subscribe(() => n++);
    must(store.create('OBSTACLE'));
    store.setTool('rotate');
    const seen = n;
    expect(seen).toBeGreaterThanOrEqual(2);
    off();
    store.setTool('scale');
    expect(n).toBe(seen);
  });
});

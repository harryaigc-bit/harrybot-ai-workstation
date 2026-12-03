/**
 * The WorldMap V2 editor without a screen: the real engine session (paged terrain, scene editor, history,
 * manual Save to an in-memory revision store) driven through the same operation modules the UI calls.
 *
 * These tests carry the meaningful coverage of the retired V1 spatial-editor / canvas tests to the
 * replacement behaviour: an edit is a draft until the user saves; invalid input is refused and leaves the
 * draft untouched; read-only maps refuse every edit; locked / hidden layers refuse placement; undo and redo
 * walk one history; a saved map reopens exactly; zoom stays inside its limits; disposing releases everything.
 */
import { describe, expect, it, vi } from 'vitest';

// Node environment on purpose (typed arrays must be the engine's own realm); the editor only needs these two.
globalThis.requestAnimationFrame ??= (() => 0) as never;
globalThis.cancelAnimationFrame ??= (() => undefined) as never;

import {
  AsyncPagedTerrain,
  defaultLayers,
  restoreTerrain,
  type AsyncTerrainScope,
} from '@hairuibo/world-map-core';
import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { createAsyncPageTestStore } from '../../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import {
  blank,
  identity,
  value,
} from '../../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { WorldMapDocumentSession } from '../../world-map-v2/document-session';
import type { PagedSaveHost } from '../../world-map-v2/paged-session';
import { promoteWorldSession } from '../../world-map-v2/unified-promotion';
import { encodeUnifiedRecovery } from '../../world-map-v2/unified-metadata';
import { UnifiedWorldSession } from '../../world-map-v2/unified-world-session';
import { WorldEditor } from './WorldEditor';
import type { WorldMapHost } from './host';
import {
  deleteObject,
  duplicateObject,
  placeAt,
  renameObject,
  setBuildingFloors,
  setObjectPosition,
  toggleLayerLock,
  toggleLayerVisible,
} from './ops-scene';
import { discardToSaved, redoOp, saveOp, undoOp } from './ops-history';
import { addDraftPoint, applyDraft, beginDraw, finishDraftOp } from './ops-draw';

const scope: AsyncTerrainScope = {
  ...identity,
  sessionEpoch: '00000000-0000-4000-8000-000000000099',
};
const input = () => blank({ bounds: { minX: 0, minY: 0, maxX: 64, maxY: 64 } });

/** An in-memory revision store speaking the manual-Save protocol (compare-and-set on the head). */
function memoryStore() {
  let head = 0;
  const revisions = new Map<number, TerrainSnapshot>();
  const acks = new Map<string, { revision: number; operationId: string; contentHash: string }>();
  const host: PagedSaveHost = {
    connect: async () => true,
    request: async (raw) => {
      const message = raw as {
        kind: string;
        revision?: number;
        request?: { operationId: string; expectedHead: number; snapshot: TerrainSnapshot };
      };
      if (message.kind === 'LIST') return structuredClone([...acks.values()]);
      if (message.kind === 'LOAD') {
        const snapshot = revisions.get(message.revision ?? head);
        if (!snapshot) throw new Error('MISSING_SAVED_REVISION');
        return structuredClone(snapshot);
      }
      if (message.kind !== 'SAVE' || !message.request) throw new Error('INVALID_SAVE_CAS');
      const prior = acks.get(message.request.operationId);
      if (prior) return structuredClone(prior);
      if (message.request.expectedHead !== head) throw new Error('INVALID_SAVE_CAS');
      revisions.set(++head, structuredClone(message.request.snapshot));
      const ack = {
        revision: head,
        operationId: message.request.operationId,
        contentHash: 'a'.repeat(64),
      };
      acks.set(ack.operationId, ack);
      return ack;
    },
  };
  return { host, head: () => head, revisions };
}

async function headless(options: { readOnly?: boolean } = {}) {
  const store = createAsyncPageTestStore();
  const saving = memoryStore();
  const sessionId = crypto.randomUUID();
  const scene = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  // the same construction the production open path uses (recovery metadata + the store's resources)
  const terrain = value(
    await AsyncPagedTerrain.create(input(), scope, store, {
      residentPages: 8,
      initialExtension: await encodeUnifiedRecovery({
        version: 1,
        sessionId,
        savedRevision: 0,
        scene,
      }),
    }),
  );
  const session = new UnifiedWorldSession(terrain, saving.host, {
    sessionId,
    scene,
    recoveryResources: { scope, resources: store.resources! },
  });
  const host = {
    connect: async () => true,
    request: async () => null,
    paging: async () => null,
    portability: async () => null,
    onPortabilityProgress: () => () => undefined,
    disconnect: async () => true,
  } as unknown as WorldMapHost;
  const ed = WorldEditor.create({
    host,
    info: {
      worldMapId: identity.worldMapId,
      documentId: identity.documentId,
      workId: 'w',
      name: '雾港',
    },
    projectId: identity.projectId,
    readOnly: options.readOnly ?? false,
    session,
    document: terrain,
  });
  return { ed, saving, store, session, terrain };
}

const POINT = { east: 20, north: 20 };
const objects = (ed: WorldEditor) => ed.scene()?.objects ?? [];

describe('an edit is a draft until the user saves', () => {
  it('placing an object makes the draft dirty and writes nothing; Save writes exactly one revision', async () => {
    const { ed, saving } = await headless();
    await placeAt(ed, POINT);
    expect(objects(ed)).toHaveLength(1);
    expect(ed.getState().dirty).toBe(true);
    expect(saving.head()).toBe(0);
    expect(await saveOp(ed)).toBe(true);
    expect(saving.head()).toBe(1);
    expect(ed.getState()).toMatchObject({ dirty: false, savedRevision: 1 });
    // saving again without a change creates no new revision
    expect(await saveOp(ed)).toBe(true);
    expect(saving.head()).toBe(1);
    ed.dispose();
  });

  it('undo and redo walk the one history; undoing back to the saved content clears the dirty flag', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    await saveOp(ed);
    expect(await renameObject(ed, objects(ed)[0]!.id, '渡轮站')).toBe(true);
    expect(ed.getState().dirty).toBe(true);
    expect(await undoOp(ed)).toBe(true);
    expect(objects(ed)[0]!.name).not.toBe('渡轮站');
    expect(ed.getState().dirty).toBe(false);
    expect(await redoOp(ed)).toBe(true);
    expect(objects(ed)[0]!.name).toBe('渡轮站');
    ed.dispose();
  });

  it('discard goes back to the saved scene and drops the unsaved changes', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    await saveOp(ed);
    await placeAt(ed, { east: 30, north: 30 });
    expect(objects(ed)).toHaveLength(2);
    expect(await discardToSaved(ed)).toBe(true);
    expect(objects(ed)).toHaveLength(1);
    expect(ed.getState().dirty).toBe(false);
    ed.dispose();
  });

  it('a saved map reopens with the exact scene and starts clean', async () => {
    const { ed, saving } = await headless();
    await placeAt(ed, POINT);
    await renameObject(ed, objects(ed)[0]!.id, '钥匙交接点');
    await saveOp(ed);
    const saved = saving.revisions.get(1)!;
    const reopened = value(WorldMapDocumentSession.reopen(saved, crypto.randomUUID(), 1));
    const session = await promoteWorldSession(
      reopened,
      reopened.state().token,
      createAsyncPageTestStore(),
      saving.host,
    );
    const again = WorldEditor.create({
      host: {} as WorldMapHost,
      info: {
        worldMapId: identity.worldMapId,
        documentId: identity.documentId,
        workId: 'w',
        name: '雾港',
      },
      projectId: identity.projectId,
      readOnly: false,
      session,
      document: session.authorityForWorkbench(),
    });
    expect(objects(again).map((o) => [o.id, o.name, o.kind])).toEqual(
      objects(ed).map((o) => [o.id, o.name, o.kind]),
    );
    expect(again.getState()).toMatchObject({ dirty: false, savedRevision: 1 });
    expect(value(restoreTerrain(await session.snapshot())).readSample(1, 1).status).toBe('VALID');
    ed.dispose();
    again.dispose();
  });
});

describe('invalid input is refused and leaves the draft untouched', () => {
  it('a position outside the map, a non-number or an empty / overlong name changes nothing', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    const object = objects(ed)[0]!;
    const before = structuredClone(object);
    const revision = ed.getState().revision;
    expect(await setObjectPosition(ed, object.id, 99999, 20)).toBe(false);
    expect(await setObjectPosition(ed, object.id, Number.NaN, 20)).toBe(false);
    expect(await renameObject(ed, object.id, '   ')).toBe(false);
    expect(await renameObject(ed, object.id, 'x'.repeat(81))).toBe(false);
    expect(objects(ed)[0]).toEqual(before);
    expect(ed.getState().revision).toBe(revision);
    expect(ed.getState().status.kind).toBe('invalid');
    ed.dispose();
  });

  it('moving an object changes only east / north; height, rotation and the other axes are preserved', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    const before = objects(ed)[0]!;
    expect(await setObjectPosition(ed, before.id, 30, 12)).toBe(true);
    const after = objects(ed)[0]!;
    expect(after.transform).toEqual({ ...before.transform, east: 30, north: 12 });
    expect(after.geometry).toEqual(before.geometry);
    ed.dispose();
  });

  it('deleting removes the object and one undo brings it back with the same identity', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    const id = objects(ed)[0]!.id;
    expect(await deleteObject(ed, id)).toBe(true);
    expect(objects(ed)).toHaveLength(0);
    await undoOp(ed);
    expect(objects(ed).map((o) => o.id)).toEqual([id]);
    ed.dispose();
  });
});

/** Draws a 30 m square building footprint with the real drawing tool and creates it. */
async function drawBuilding(ed: WorldEditor): Promise<string> {
  expect(await beginDraw(ed, 'draw-fp')).toBe(true);
  for (const [east, north] of [
    [10, 10],
    [40, 10],
    [40, 40],
    [10, 40],
  ] as const)
    await addDraftPoint(ed, { east, north });
  await finishDraftOp(ed);
  expect(await applyDraft(ed)).toBe(true);
  return objects(ed).find((o) => o.kind === 'BUILDING')!.id;
}

describe('a building is one hierarchy: building > floors', () => {
  it('drawing a footprint creates the building with its floors; the draft is unsaved', async () => {
    const { ed, saving } = await headless();
    const id = await drawBuilding(ed);
    const floors = objects(ed).filter((o) => o.kind === 'FLOOR');
    expect(floors.length).toBe(ed.ui.build.floors);
    expect(floors.every((f) => f.parentId === id)).toBe(true);
    expect(ed.getState().dirty).toBe(true);
    expect(saving.head()).toBe(0);
    ed.dispose();
  });

  it('deleting the building removes its whole subtree in one undoable step', async () => {
    const { ed } = await headless();
    const id = await drawBuilding(ed);
    const before = objects(ed)
      .map((o) => o.id)
      .sort();
    expect(before.length).toBeGreaterThan(1);
    expect(await deleteObject(ed, id)).toBe(true);
    expect(objects(ed)).toHaveLength(0);
    await undoOp(ed);
    expect(
      objects(ed)
        .map((o) => o.id)
        .sort(),
    ).toEqual(before);
    ed.dispose();
  });

  it('a duplicate brings floors with new identities and leaves the original untouched', async () => {
    const { ed } = await headless();
    const id = await drawBuilding(ed);
    const original = objects(ed).map((o) => o.id);
    expect(await duplicateObject(ed, id)).toBe(true);
    const all = objects(ed);
    expect(all.length).toBe(original.length * 2);
    const copies = all.filter((o) => !original.includes(o.id));
    expect(copies.some((o) => o.kind === 'BUILDING' && o.name.endsWith('副本'))).toBe(true);
    expect(new Set(all.map((o) => o.id)).size).toBe(all.length);
    ed.dispose();
  });

  it('changing the floor count keeps retained floors and refuses an impossible count', async () => {
    const { ed } = await headless();
    const id = await drawBuilding(ed);
    // the storey height the building was drawn with (height ÷ floors)
    const spacing = ed.ui.build.height / ed.ui.build.floors;
    expect(await setBuildingFloors(ed, id, 2, spacing, true)).toBe(true);
    expect(objects(ed).filter((o) => o.kind === 'FLOOR')).toHaveLength(2);
    const revision = ed.getState().revision;
    expect(await setBuildingFloors(ed, id, 0, spacing, true)).toBe(false);
    expect(await setBuildingFloors(ed, id, 65, spacing, true)).toBe(false);
    expect(ed.getState().revision).toBe(revision);
    ed.dispose();
  });
});

describe('views and history state (what the toolbar shows)', () => {
  it('undo / redo depths start at zero, rise with an edit and move between the stacks', async () => {
    const { ed } = await headless();
    expect(ed.getState()).toMatchObject({ undoDepth: 0, redoDepth: 0 });
    await placeAt(ed, POINT);
    expect(ed.getState()).toMatchObject({ undoDepth: 1, redoDepth: 0 });
    await undoOp(ed);
    expect(ed.getState()).toMatchObject({ undoDepth: 0, redoDepth: 1 });
    await redoOp(ed);
    expect(ed.getState()).toMatchObject({ undoDepth: 1, redoDepth: 0 });
    ed.dispose();
  });

  it('switching between 2D and 3D never touches the draft: same scene, same revision, same history', async () => {
    const { ed, saving } = await headless();
    (ed as unknown as { three: unknown }).three = {
      orbit: { controls: { removeEventListener: vi.fn() } },
      dispose: vi.fn(),
    };
    ed.threeAvailable = true;
    await placeAt(ed, POINT);
    const before = {
      objects: objects(ed).map((o) => o.id),
      revision: ed.getState().revision,
      undo: ed.getState().undoDepth,
      dirty: ed.getState().dirty,
    };
    for (const view of ['2d', '3d', '2d', '3d'] as const) ed.setView(view);
    expect(ed.ui.view).toBe('3d');
    expect({
      objects: objects(ed).map((o) => o.id),
      revision: ed.getState().revision,
      undo: ed.getState().undoDepth,
      dirty: ed.getState().dirty,
    }).toEqual(before);
    expect(saving.head()).toBe(0);
    ed.dispose();
  });

  it('the read-only flag is part of the state the UI reads and never changes by itself', async () => {
    const { ed } = await headless({ readOnly: true });
    expect(ed.readOnly).toBe(true);
    ed.setView('2d');
    expect(ed.readOnly).toBe(true);
    ed.dispose();
  });
});

describe('what may not be edited says why', () => {
  it('a read-only map refuses every edit with the Chinese reason and keeps the draft', async () => {
    const { ed } = await headless({ readOnly: true });
    const revision = ed.getState().revision;
    expect(await renameObject(ed, 'missing', '名称')).toBe(false);
    await placeAt(ed, POINT);
    expect(await saveOp(ed)).toBe(false);
    expect(await undoOp(ed)).toBe(false);
    expect(ed.getState().status.text).toContain('只读');
    expect(ed.getState().revision).toBe(revision);
    expect(objects(ed)).toHaveLength(0);
    ed.dispose();
  });

  it('a locked or hidden layer refuses placement and names the layer', async () => {
    const { ed } = await headless();
    await toggleLayerLock(ed, 'veg');
    await placeAt(ed, POINT);
    expect(objects(ed)).toHaveLength(0);
    expect(ed.getState().status.text).toMatch(/锁定|已拒绝/);
    await toggleLayerLock(ed, 'veg');
    await toggleLayerVisible(ed, 'veg');
    await placeAt(ed, POINT);
    expect(objects(ed)).toHaveLength(0);
    expect(ed.getState().status.text).toMatch(/隐藏|已拒绝/);
    // once the layer is visible and unlocked again the same placement works
    await toggleLayerVisible(ed, 'veg');
    await placeAt(ed, POINT);
    expect(objects(ed)).toHaveLength(1);
    ed.dispose();
  });
});

describe('zoom stays inside its limits (2D stage)', () => {
  function withStage(ed: WorldEditor, width: number) {
    let bounds = { minX: 0, maxX: width, minY: 0, maxY: width };
    const two = {
      bounds: () => bounds,
      setBounds: vi.fn((next: typeof bounds) => (bounds = next)),
    };
    (ed as unknown as { two: unknown }).two = two;
    ed.ui.view = '2d';
    return () => bounds;
  }

  it('zoom in halves the visible width, zoom out restores it', async () => {
    const { ed } = await headless();
    const bounds = withStage(ed, 512);
    ed.zoomBy(2);
    expect(bounds().maxX - bounds().minX).toBe(256);
    ed.zoomBy(0.5);
    expect(bounds().maxX - bounds().minX).toBe(512);
    ed.dispose();
  });

  it('the buttons are unavailable at the limits and the width never leaves 16 – 8192', async () => {
    const { ed } = await headless();
    const bounds = withStage(ed, 16);
    expect(ed.canZoom('in')).toBe(false);
    expect(ed.canZoom('out')).toBe(true);
    ed.zoomBy(1000);
    expect(bounds().maxX - bounds().minX).toBeGreaterThanOrEqual(16);
    const wide = withStage(ed, 8192);
    expect(ed.canZoom('out')).toBe(false);
    expect(ed.canZoom('in')).toBe(true);
    ed.zoomBy(0.001);
    expect(wide().maxX - wide().minX).toBeLessThanOrEqual(8192);
    ed.dispose();
  });

  it('2D-only fallback keeps focus, zoom, editing and Save available without 3D camera calls', async () => {
    const { ed, saving } = await headless();
    let bounds = { minX: 0, maxX: 512, minY: 0, maxY: 320 };
    (ed as unknown as { two: unknown }).two = {
      bounds: () => bounds,
      setBounds: (next: typeof bounds) => (bounds = next),
    };
    ed.threeAvailable = false;
    ed.ui.view = '2d';

    ed.setView('3d');
    expect(ed.getState()).toMatchObject({ view: '2d', threeAvailable: false });
    expect(() => ed.setCameraPreset('top')).not.toThrow();
    expect(() => ed.setTilt(86)).not.toThrow();
    ed.focusWorld(POINT, 60);
    expect(bounds.maxX - bounds.minX).toBeLessThan(512);
    ed.zoomBy(1.25);
    expect(bounds.maxX - bounds.minX).toBeLessThan(512);

    await placeAt(ed, POINT);
    expect(await saveOp(ed)).toBe(true);
    expect(saving.head()).toBe(1);
    ed.dispose();
  });
});

describe('graphics and session ownership', () => {
  it('dispose closes the session, is safe to repeat, and later notifications reach nobody', async () => {
    const { ed, session } = await headless();
    const listener = vi.fn();
    ed.subscribe(listener);
    ed.dispose();
    expect(ed.isDisposed()).toBe(true);
    expect(session.state().closed).toBe(true);
    expect(() => ed.dispose()).not.toThrow();
    ed.notify();
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
  });

  it('retrying a failed render clears the failure, keeps the draft and asks for the view again', async () => {
    const { ed } = await headless();
    await placeAt(ed, POINT);
    const revision = ed.getState().revision;
    ed.ui.failure = '三维视图渲染失败';
    ed.retryRender();
    expect(ed.ui.failure).toBeNull();
    expect(ed.getState().revision).toBe(revision);
    expect(objects(ed)).toHaveLength(1);
    ed.dispose();
  });

  it('the status of a refused or failed Save keeps every change and says it was not saved', async () => {
    const { ed, saving } = await headless();
    await placeAt(ed, POINT);
    const original = saving.host.request;
    saving.host.request = async () => {
      throw new Error('SAVE_FAILED');
    };
    expect(await saveOp(ed)).toBe(false);
    expect(ed.getState().saveError).not.toBeNull();
    expect(ed.getState().dirty).toBe(true);
    expect(ed.getState().status.text).toContain('更改仍未保存');
    saving.host.request = original;
    expect(await saveOp(ed)).toBe(true);
    expect(ed.getState().dirty).toBe(false);
    ed.dispose();
  });
});

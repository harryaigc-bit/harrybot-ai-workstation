/**
 * World Map UI store tests (M08-B16) — run under plain Node against a fake typed API.
 *
 * They prove what the Renderer does over IPC (and what it deliberately does NOT do):
 * loading, selection, search, edit flows, undo/redo, transport/ETA refresh, the import
 * dialog flow with its overwrite confirmation, the explicit Global copy confirmation,
 * previews staying in memory, and that main-process errors are surfaced.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WorldMapStore, clearRetainedBackups } from './worldMapStore';
import type { WorldMapApi } from './worldMapApi';
import { FakeWorldMapApi, MAP, PROJECT } from './testing/fakeWorldMapApi';
import { ScriptedProjectApi, scriptedProject } from './testing/scriptedProjectApi';

function setup(options?: ConstructorParameters<typeof FakeWorldMapApi>[0]) {
  const fake = new FakeWorldMapApi(options);
  const store = new WorldMapStore(fake.api());
  return { fake, store };
}

async function ready(options?: ConstructorParameters<typeof FakeWorldMapApi>[0]) {
  const s = setup(options);
  await s.store.init();
  return s;
}

/** Add two places through the store (each is one undoable edit). */
async function withTwoPlaces(store: WorldMapStore): Promise<void> {
  store.setMode('ADD_PLACE');
  await store.mapClick({ x: 100, y: 100 });
  await store.mapClick({ x: 400, y: 100 });
  store.setMode('VIEW');
}

describe('loading', () => {
  it('starts in LOADING and is READY with maps, transport table and the first map selected', async () => {
    const { fake, store } = setup();
    expect(store.getState().phase).toBe('LOADING');
    await store.init();
    const s = store.getState();
    expect(s.phase).toBe('READY');
    expect(s.projectId).toBe(PROJECT);
    expect(s.maps.map((m) => m.id)).toEqual([MAP]);
    expect(s.activeMapId).toBe(MAP);
    expect(s.transport?.entries.length).toBeGreaterThan(0);
    expect(s.edit?.canUndo).toBe(false);
    expect(fake.count('listWorldMapPlaces')).toBeGreaterThan(0);
  });

  it('without an open project it offers the recent projects (NO_PROJECT) and loads no map data', async () => {
    const { fake, store } = setup({ withProject: false });
    await store.init();
    const s = store.getState();
    expect(s.phase).toBe('NO_PROJECT');
    expect(s.recentProjects).toHaveLength(1);
    expect(fake.count('listWorldMaps')).toBe(0);
  });

  it('opening a recent project through the typed API then loads it', async () => {
    const { fake, store } = setup({ withProject: false });
    await store.init();
    await store.openRecentProject(store.getState().recentProjects[0]!);
    expect(fake.count('openProject')).toBe(1);
    expect(store.getState().phase).toBe('READY');
    expect(store.getState().activeMapId).toBe(MAP);
  });

  it('a project with no map is READY with nothing selected', async () => {
    const { store } = await ready({ withMap: false });
    const s = store.getState();
    expect(s.phase).toBe('READY');
    expect(s.activeMapId).toBeNull();
    expect(s.places).toEqual([]);
  });

  it('surfaces a load failure instead of hanging', async () => {
    const { fake, store } = setup();
    fake.failNext = {
      code: 'HAIRUIBO_PROJECT_E_0001',
      message: 'database unavailable',
      onlyMethods: ['listWorldMaps'],
    };
    await store.init();
    const s = store.getState();
    expect(s.error).toEqual({ code: 'HAIRUIBO_PROJECT_E_0001', message: 'database unavailable' });
    expect(s.phase).not.toBe('LOADING');
  });

  it('reports the read-only project flag', async () => {
    const { store } = await ready({ readOnly: true });
    expect(store.getState().readOnly).toBe(true);
  });
});

describe('maps', () => {
  it('creates a map, selects it and shows a notice', async () => {
    const { store } = await ready();
    await store.createMap('Second realm');
    const s = store.getState();
    expect(s.maps.map((m) => m.name)).toEqual(['Realm', 'Second realm']);
    expect(s.activeMapId).toBe(s.maps[1]!.id);
    expect(s.notice).toContain('Second realm');
  });

  it('selecting a map resets selection, draft, mode and any preview', async () => {
    const { store } = await ready();
    await store.createMap('B');
    store.setMode('DRAW_ROUTE');
    await store.mapClick({ x: 1, y: 1 });
    store.previewPlaceMove('x', { x: 5, y: 5 });
    await store.selectMap(MAP);
    const s = store.getState();
    expect(s.activeMapId).toBe(MAP);
    expect(s.mode).toBe('VIEW');
    expect(s.draft).toEqual([]);
    expect(s.preview).toBeNull();
    expect(s.selection).toEqual({ kind: 'NONE', id: null });
  });
});

describe('search', () => {
  it('shows matches from the typed search call', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    await store.renamePlace(store.getState().places[0]!.id, 'Harbor');
    await store.search('harb');
    expect(store.getState().search.result?.items.map((i) => i.name)).toEqual(['Harbor']);
    expect(fake.last('searchWorldMapPlaces')).toMatchObject({
      projectId: PROJECT,
      worldMapId: MAP,
      query: 'harb',
    });
  });

  it('an empty query clears the result without calling IPC', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    await store.search('new');
    const before = fake.count('searchWorldMapPlaces');
    await store.search('   ');
    expect(store.getState().search.result).toBeNull();
    expect(fake.count('searchWorldMapPlaces')).toBe(before);
  });

  it('shows no results as an empty list, not an error', async () => {
    const { store } = await ready();
    await store.search('zzz');
    expect(store.getState().search.result?.items).toEqual([]);
    expect(store.getState().error).toBeNull();
  });
});

describe('place editing + undo/redo', () => {
  it('clicking the map in ADD_PLACE mode creates one place and re-reads the truth', async () => {
    const { fake, store } = await ready();
    store.setMode('ADD_PLACE');
    await store.mapClick({ x: 12.3456, y: 7.891 });
    const s = store.getState();
    expect(s.places).toHaveLength(1);
    expect(s.places[0]!.position).toEqual({ x: 12.35, y: 7.89 });
    expect(s.edit?.canUndo).toBe(true);
    expect(fake.count('applyWorldMapEdit')).toBe(1);
  });

  it('in VIEW mode a map click does nothing', async () => {
    const { fake, store } = await ready();
    await store.mapClick({ x: 1, y: 1 });
    expect(fake.count('applyWorldMapEdit')).toBe(0);
  });

  it('undo and redo go through the main-process session and refresh the view', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    expect(store.getState().places).toHaveLength(2);
    await store.undo();
    expect(store.getState().places).toHaveLength(1);
    expect(store.getState().edit?.canRedo).toBe(true);
    await store.redo();
    expect(store.getState().places).toHaveLength(2);
    expect(store.getState().edit?.canRedo).toBe(false);
    expect(fake.count('undoWorldMapEdit')).toBe(1);
    expect(fake.count('redoWorldMapEdit')).toBe(1);
  });

  it('undo with nothing to undo is harmless', async () => {
    const { store } = await ready();
    await store.undo();
    expect(store.getState().error).toBeNull();
    expect(store.getState().edit?.canUndo).toBe(false);
  });

  it('renaming and deleting a place are edits; deleting clears the selection', async () => {
    const { store } = await ready();
    await withTwoPlaces(store);
    const id = store.getState().places[0]!.id;
    store.selectPlace(id);
    await store.renamePlace(id, 'Keep');
    expect(store.getState().places[0]!.name).toBe('Keep');
    await store.deletePlace(id);
    expect(store.getState().places.map((p) => p.id)).not.toContain(id);
    expect(store.getState().selection).toEqual({ kind: 'NONE', id: null });
  });
});

describe('drag preview vs commit', () => {
  it('previewing a move many times causes NO IPC edit; releasing causes exactly one', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    const id = store.getState().places[0]!.id;
    const editsBefore = fake.count('applyWorldMapEdit');
    for (let i = 0; i < 25; i++) store.previewPlaceMove(id, { x: 100 + i, y: 100 + i });
    expect(fake.count('applyWorldMapEdit')).toBe(editsBefore);
    expect(store.getState().preview).toEqual({ placeId: id, position: { x: 124, y: 124 } });
    // the stored place has not moved
    expect(store.getState().places[0]!.position).toEqual({ x: 100, y: 100 });

    expect(await store.commitPlaceMove()).toBe(true);
    expect(fake.count('applyWorldMapEdit')).toBe(editsBefore + 1);
    expect(fake.last('applyWorldMapEdit').edit).toMatchObject({
      kind: 'PLACE_UPDATE',
      placeId: id,
      patch: { position: { x: 124, y: 124 } },
    });
    expect(store.getState().places[0]!.position).toEqual({ x: 124, y: 124 });
    expect(store.getState().preview).toBeNull();
  });

  it('cancelling a preview persists nothing; committing without a preview is a no-op', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    const before = fake.count('applyWorldMapEdit');
    store.previewPlaceMove(store.getState().places[0]!.id, { x: 9, y: 9 });
    store.cancelPreview();
    expect(await store.commitPlaceMove()).toBe(false);
    expect(fake.count('applyWorldMapEdit')).toBe(before);
  });

  it('a committed move is one undo step', async () => {
    const { store } = await ready();
    await withTwoPlaces(store);
    const id = store.getState().places[0]!.id;
    store.previewPlaceMove(id, { x: 300, y: 300 });
    await store.commitPlaceMove();
    await store.undo();
    expect(store.getState().places.find((p) => p.id === id)!.position).toEqual({ x: 100, y: 100 });
  });
});

describe('route creation / editing', () => {
  it('drawing accumulates points in memory only; finishing persists ONE hand-drawn route and selects it with its ETA', async () => {
    const { fake, store } = await ready();
    store.setMode('DRAW_ROUTE');
    await store.mapClick({ x: 0, y: 0 });
    await store.mapClick({ x: 300, y: 400 });
    expect(store.getState().draft).toHaveLength(2);
    expect(fake.count('applyWorldMapEdit')).toBe(0);

    expect(await store.finishDraftRoute('Road', 'HORSE')).toBe(true);
    const s = store.getState();
    expect(fake.count('applyWorldMapEdit')).toBe(1);
    expect(fake.last('applyWorldMapEdit').edit).toMatchObject({
      kind: 'ROUTE_CREATE_HAND_DRAWN',
      route: { name: 'Road', transportMode: 'HORSE' },
    });
    expect(s.draft).toEqual([]);
    expect(s.mode).toBe('VIEW');
    expect(s.routes).toHaveLength(1);
    expect(s.selection.kind).toBe('ROUTE');
    expect(s.routeDetail?.route.waypoints).toHaveLength(2);
    // 500 m at 5.5 m/s — the number comes from the (fake) main process, not the store
    expect(s.routes[0]!.eta?.distanceMeters).toBe(500);
    expect(s.routes[0]!.eta?.durationSeconds).toBeCloseTo(500 / 5.5);
  });

  it('refuses to finish a route with fewer than two points and persists nothing', async () => {
    const { fake, store } = await ready();
    store.setMode('DRAW_ROUTE');
    await store.mapClick({ x: 1, y: 1 });
    expect(await store.finishDraftRoute('R', 'WALK')).toBe(false);
    expect(store.getState().error?.code).toBe('UI_DRAFT_TOO_SHORT');
    expect(fake.count('applyWorldMapEdit')).toBe(0);
    store.cancelDraft();
    expect(store.getState().draft).toEqual([]);
  });

  async function withRoute() {
    const s = await ready();
    s.store.setMode('DRAW_ROUTE');
    await s.store.mapClick({ x: 0, y: 0 });
    await s.store.mapClick({ x: 100, y: 0 });
    await s.store.finishDraftRoute('R', 'WALK');
    return s;
  }

  it('adds a waypoint to the selected route in ADD_WAYPOINT mode', async () => {
    const { store } = await withRoute();
    store.setMode('ADD_WAYPOINT');
    await store.mapClick({ x: 200, y: 0 });
    expect(store.getState().routeDetail?.route.waypoints).toHaveLength(3);
    expect(store.getState().routes[0]!.eta?.distanceMeters).toBe(200);
  });

  it('ADD_WAYPOINT without a selected route does nothing', async () => {
    const { fake, store } = await ready();
    store.setMode('ADD_WAYPOINT');
    const before = fake.count('applyWorldMapEdit');
    await store.mapClick({ x: 1, y: 1 });
    expect(fake.count('applyWorldMapEdit')).toBe(before);
  });

  it('reorders and removes waypoints', async () => {
    const { store } = await withRoute();
    const ids = () => store.getState().routeDetail!.route.waypoints.map((w) => w.id);
    const [a, b] = ids();
    const routeId = store.getState().selection.id!;
    expect(await store.moveWaypoint(routeId, a!, 1)).toBe(true);
    expect(ids()).toEqual([b, a]);
    expect(await store.moveWaypoint(routeId, b!, -1)).toBe(false); // already first
    await store.removeWaypoint(a!);
    expect(ids()).toEqual([b]);
  });

  it('plans an automatic route between two places, renames, re-types and deletes routes', async () => {
    const { store } = await ready();
    await withTwoPlaces(store);
    const [p1, p2] = store.getState().places;
    expect(
      await store.planAutoRoute({
        name: 'Auto',
        transportMode: 'CAR',
        from: { placeId: p1!.id },
        to: { placeId: p2!.id },
      }),
    ).toBe(true);
    const id = store.getState().routes[0]!.route.id;
    expect(store.getState().routes[0]!.route.routeType).toBe('AUTO');
    await store.renameRoute(id, 'Highway');
    expect(store.getState().routes[0]!.route.name).toBe('Highway');
    await store.setRouteTransport(id, 'TRAIN');
    expect(store.getState().routes[0]!.eta?.transportMode).toBe('TRAIN');
    await store.convertRouteToHandDrawn(id);
    expect(store.getState().routes[0]!.route.routeType).toBe('HAND_DRAWN');
    await store.deleteRoute(id);
    expect(store.getState().routes).toEqual([]);
    expect(store.getState().routeDetail).toBeNull();
  });

  it('an unreachable auto route shows the main-process error and leaves the map unchanged', async () => {
    const { fake, store } = await ready();
    fake.failNext = {
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'No passable path',
      onlyMethods: ['applyWorldMapEdit'],
    };
    expect(
      await store.planAutoRoute({
        name: 'X',
        transportMode: 'WALK',
        from: { x: 0, y: 0 },
        to: { x: 5, y: 5 },
      }),
    ).toBe(false);
    expect(store.getState().error).toEqual({
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'No passable path',
    });
    expect(store.getState().routes).toEqual([]);
  });

  it('selecting a route loads its detail; selecting a place clears it', async () => {
    const { store } = await withRoute();
    store.selectPlace(null);
    expect(store.getState().routeDetail).toBeNull();
    await store.selectRoute(store.getState().routes[0]!.route.id);
    expect(store.getState().routeDetail).not.toBeNull();
    store.selectPlace('whatever');
    expect(store.getState().routeDetail).toBeNull();
  });

  it('a route is a single undo step', async () => {
    const { store } = await withRoute();
    await store.undo();
    expect(store.getState().routes).toEqual([]);
    expect(store.getState().selection).toEqual({ kind: 'NONE', id: null });
    expect(store.getState().routeDetail).toBeNull();
  });
});

describe('transport / ETA', () => {
  it('shows default and overridden speeds from the main process, and ETA follows a change', async () => {
    const { store } = await ready();
    store.setMode('DRAW_ROUTE');
    await store.mapClick({ x: 0, y: 0 });
    await store.mapClick({ x: 140, y: 0 });
    await store.finishDraftRoute('R', 'WALK');
    const walk = () =>
      store.getState().transport!.entries.find((e) => e.transportMode === 'WALK')!.effective!;
    expect(walk().source).toBe('DEFAULT');
    expect(store.getState().routes[0]!.eta?.durationSeconds).toBeCloseTo(100);

    await store.setTransportSpeed('WALK', 2.8);
    expect(walk().source).toBe('PROJECT_PROFILE');
    expect(store.getState().routes[0]!.eta?.durationSeconds).toBeCloseTo(50);

    await store.resetTransportSpeed('WALK');
    expect(walk().source).toBe('DEFAULT');
    expect(store.getState().routes[0]!.eta?.durationSeconds).toBeCloseTo(100);
  });

  it('an invalid speed is rejected by the main process and surfaced; the table is unchanged', async () => {
    const { store } = await ready();
    await store.setTransportSpeed('CAR', -5);
    expect(store.getState().error?.code).toBe('HAIRUIBO_WORLDMAP_E_1150');
    const car = store
      .getState()
      .transport!.entries.find((e) => e.transportMode === 'CAR')!.effective!;
    expect(car.source).toBe('DEFAULT');
  });
});

describe('autosave state', () => {
  it('reflects the session autosave status after commits and a FAILED status after a failed commit', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    expect(store.getState().edit?.autosave).toMatchObject({ status: 'SAVED', revision: 2 });

    fake.failNext = {
      // Deliberately synthetic, deliberately NOT a registered Hairuibo code: this exercises
      // the renderer's generic/autosave-FAILED fallback for an unknown backend error.
      code: 'HAIRUIBO_TEST_SYNTHETIC_UNKNOWN',
      message: 'disk full',
      onlyMethods: ['applyWorldMapEdit'],
    };
    fake.autosave = { status: 'FAILED', lastSavedAt: null, lastError: 'disk full', revision: 2 };
    store.setMode('ADD_PLACE');
    expect(await store.mapClick({ x: 1, y: 1 })).toBeUndefined();
    expect(store.getState().error?.message).toBe('disk full');
    expect(store.getState().edit?.autosave.status).toBe('FAILED');
    expect(store.getState().places).toHaveLength(2); // nothing was added
  });
});

describe('export / import dialog flow', () => {
  it('exports the active map through the typed API and returns the file for the view to save', async () => {
    const { fake, store } = await ready();
    const file = await store.exportActiveMap();
    expect(file?.fileNameHint).toBe('Realm.hairuibo-map.json');
    expect(fake.last('exportWorldMap')).toEqual({ projectId: PROJECT, worldMapId: MAP });
    expect(store.getState().notice).toContain('Realm.hairuibo-map.json');
  });

  it('a conflict-free import: stage → plan → IMPORT → the new map becomes active', async () => {
    const { fake, store } = await ready();
    await store.stageImport('{"packageFormat":"hairuibo.world-map-package"}');
    const flow = store.getState().importFlow;
    expect(flow.step).toBe('PLAN');
    if (flow.step === 'PLAN') expect(flow.plan.availableActions).toContain('IMPORT');
    expect(fake.count('commitWorldMapImport')).toBe(0); // staging imports nothing

    await store.commitImportDecision({ action: 'IMPORT' });
    const s = store.getState();
    expect(s.importFlow.step).toBe('DONE');
    expect(s.maps.map((m) => m.name)).toContain('Fresh');
    expect(s.maps.find((m) => m.id === s.activeMapId)?.name).toBe('Fresh');
  });

  it('a name conflict can be resolved by rename', async () => {
    const { fake, store } = await ready();
    fake.conflictName = 'Realm';
    await store.stageImport('{"packageFormat":"x"}');
    const flow = store.getState().importFlow;
    expect(flow.step === 'PLAN' && flow.plan.conflicts).toHaveLength(1);
    await store.commitImportDecision({ action: 'RENAME', newName: 'Realm 2' });
    expect(store.getState().maps.map((m) => m.name)).toContain('Realm 2');
    expect(store.getState().maps).toHaveLength(2);
  });

  it('OVERWRITE needs the explicit two-step confirmation: nothing is replaced until the token is used', async () => {
    const { fake, store } = await ready();
    fake.conflictName = 'Realm';
    await store.stageImport('{"packageFormat":"x"}');

    // step 1: request → the dialog shows what would be replaced
    await store.requestOverwrite();
    const flow = store.getState().importFlow;
    expect(flow.step).toBe('CONFIRM_OVERWRITE');
    if (flow.step === 'CONFIRM_OVERWRITE') {
      expect(flow.confirmation.targetName).toBe('Realm');
      expect(flow.confirmation.confirmToken.length).toBeGreaterThan(0);
    }
    expect(fake.count('commitWorldMapImport')).toBe(0);

    // going back discards the confirmation screen without committing
    store.backToPlan();
    expect(store.getState().importFlow.step).toBe('PLAN');
    expect(fake.count('commitWorldMapImport')).toBe(0);

    // step 2: confirm → commit with the token
    await store.requestOverwrite();
    await store.confirmOverwrite();
    expect(fake.count('commitWorldMapImport')).toBe(1);
    expect(fake.last('commitWorldMapImport').decision).toEqual({
      action: 'OVERWRITE',
      confirmToken: fake.overwriteToken,
    });
    expect(store.getState().importFlow.step).toBe('DONE');
  });

  it('committing OVERWRITE without a confirmation token is rejected by the main process and surfaced', async () => {
    const { fake, store } = await ready();
    fake.conflictName = 'Realm';
    await store.stageImport('{"packageFormat":"x"}');
    await store.commitImportDecision({ action: 'OVERWRITE', confirmToken: 'forged' });
    expect(store.getState().error?.code).toBe('HAIRUIBO_WORLDMAP_E_1305');
    expect(store.getState().importFlow.step).toBe('PLAN');
  });

  it('confirmOverwrite and requestOverwrite are no-ops outside their step', async () => {
    const { fake, store } = await ready();
    await store.requestOverwrite();
    await store.confirmOverwrite();
    expect(fake.count('confirmWorldMapOverwrite')).toBe(0);
    expect(fake.count('commitWorldMapImport')).toBe(0);
  });

  it('cancel discards the staging in the main process', async () => {
    const { fake, store } = await ready();
    await store.stageImport('{"packageFormat":"x"}');
    expect(fake.staged.size).toBe(1);
    await store.cancelImport();
    expect(fake.staged.size).toBe(0);
    expect(store.getState().importFlow.step).toBe('IDLE');
    expect(fake.count('commitWorldMapImport')).toBe(0);
  });

  it('an invalid package shows the error and stays IDLE', async () => {
    const { store } = await ready();
    await store.stageImport('not a map package');
    expect(store.getState().error?.code).toBe('HAIRUIBO_WORLDMAP_E_1300');
    expect(store.getState().importFlow.step).toBe('IDLE');
  });

  it('the import result can be dismissed', async () => {
    const { store } = await ready();
    await store.stageImport('{"packageFormat":"x"}');
    await store.commitImportDecision({ action: 'IMPORT' });
    store.dismissImportResult();
    expect(store.getState().importFlow.step).toBe('IDLE');
  });
});

describe('explicit Global copy', () => {
  it('asking to copy a place to Global copies NOTHING until the user confirms', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    const place = store.getState().places[0]!;
    store.askCopyPlaceToGlobal(place.id);
    expect(store.getState().pendingCopy).toEqual({
      kind: 'TO_GLOBAL',
      placeId: place.id,
      placeName: place.name,
    });
    expect(fake.count('copyWorldMapPlaceToGlobal')).toBe(0);

    await store.confirmCopy();
    expect(fake.count('copyWorldMapPlaceToGlobal')).toBe(1);
    expect(fake.last('copyWorldMapPlaceToGlobal')).toMatchObject({
      projectId: PROJECT,
      placeId: place.id,
    });
    expect(store.getState().pendingCopy).toBeNull();
    expect(store.getState().notice).toContain('one-time copy');
    expect(store.getState().lastCopy).not.toBeNull();
  });

  it('cancelling the confirmation copies nothing', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    store.askCopyPlaceToGlobal(store.getState().places[0]!.id);
    store.cancelCopy();
    await store.confirmCopy();
    expect(fake.count('copyWorldMapPlaceToGlobal')).toBe(0);
    expect(store.getState().pendingCopy).toBeNull();
  });

  it('copying a Global template onto the map creates a place only after confirmation', async () => {
    const { fake, store } = await ready();
    await store.loadTemplates();
    expect(store.getState().templates?.map((t) => t.id)).toEqual(['tpl-1']);
    store.askCopyTemplateToMap('tpl-1', {
      kind: 'NEW_PLACE',
      name: 'Hall',
      position: { x: 5, y: 5 },
    });
    expect(store.getState().pendingCopy).toMatchObject({
      kind: 'FROM_GLOBAL',
      templateName: 'Castle Hall',
    });
    expect(fake.count('copyGlobalTemplateToWorldMapPlace')).toBe(0);
    expect(store.getState().places).toHaveLength(0);

    await store.confirmCopy();
    expect(fake.count('copyGlobalTemplateToWorldMapPlace')).toBe(1);
    expect(store.getState().places.map((p) => p.name)).toEqual(['Hall']);
    expect(store.getState().places[0]!.locationProvenance).toBe('COPIED');
  });

  it('tells the user when template reference assets were not carried (not linked in this project)', async () => {
    const { fake, store } = await ready();
    await store.loadTemplates();
    fake.copyExtras = { referenceAssetCount: 1, unresolvedReferenceAssetCount: 2 };
    store.askCopyTemplateToMap('tpl-1', { kind: 'NEW_PLACE' });
    await store.confirmCopy();
    expect(store.getState().notice).toContain('2 template reference asset(s) are not linked');
  });

  it('says nothing extra when every template reference asset was carried', async () => {
    const { fake, store } = await ready();
    await store.loadTemplates();
    fake.copyExtras = { referenceAssetCount: 2, unresolvedReferenceAssetCount: 0 };
    store.askCopyTemplateToMap('tpl-1', { kind: 'NEW_PLACE' });
    await store.confirmCopy();
    expect(store.getState().notice).toBe('Copied onto the map (one-time copy, no sync)');
  });

  it('asking about an unknown place or template does nothing', async () => {
    const { store } = await ready();
    store.askCopyPlaceToGlobal('nope');
    store.askCopyTemplateToMap('nope', { kind: 'NEW_PLACE' });
    expect(store.getState().pendingCopy).toBeNull();
  });

  it('a failed copy is surfaced and leaves no half state', async () => {
    const { fake, store } = await ready();
    await withTwoPlaces(store);
    store.askCopyPlaceToGlobal(store.getState().places[0]!.id);
    fake.failNext = {
      code: 'HAIRUIBO_DBENTRY_E_0100',
      message: 'Global database is read-only',
      onlyMethods: ['copyWorldMapPlaceToGlobal'],
    };
    await store.confirmCopy();
    expect(store.getState().error?.code).toBe('HAIRUIBO_DBENTRY_E_0100');
    expect(store.getState().lastCopy).toBeNull();
    expect(store.getState().pendingCopy).toBeNull();
  });
});

describe('errors', () => {
  it('surfaces a cross-project error from the main process and lets the user dismiss it', async () => {
    const { fake, store } = await ready();
    fake.failNext = {
      code: 'HAIRUIBO_PROJECT_E_0010',
      message: 'Request projectId does not match the open project',
      onlyMethods: ['listWorldMapPlaces'],
    };
    await store.refresh();
    expect(store.getState().error?.code).toBe('HAIRUIBO_PROJECT_E_0010');
    store.dismissError();
    expect(store.getState().error).toBeNull();
  });

  it('a failed edit never leaves busy stuck on', async () => {
    const { fake, store } = await ready();
    fake.failNext = { code: 'HAIRUIBO_WORLDMAP_E_1030', message: 'Place not found' };
    await store.renamePlace('ghost', 'x');
    expect(store.getState().busy).toBe(false);
  });

  it('edits without an active map are ignored (no IPC)', async () => {
    const { fake, store } = await ready({ withMap: false });
    expect(await store.deletePlace('x')).toBe(false);
    expect(fake.count('applyWorldMapEdit')).toBe(0);
  });
});

describe('store protocol', () => {
  let store: WorldMapStore;
  beforeEach(() => {
    store = setup().store;
  });

  it('notifies subscribers on change and stops after unsubscribe', async () => {
    let calls = 0;
    const off = store.subscribe(() => {
      calls++;
    });
    store.setMode('ADD_PLACE');
    expect(calls).toBeGreaterThan(0);
    const seen = calls;
    off();
    store.setMode('VIEW');
    expect(calls).toBe(seen);
  });

  it('getState is referentially stable between changes (useSyncExternalStore safe)', () => {
    expect(store.getState()).toBe(store.getState());
    const before = store.getState();
    store.setMode('DRAW_ROUTE');
    expect(store.getState()).not.toBe(before);
  });
});

describe('limits and the large-file guard (B17)', () => {
  function pickedFile(size: number, text = '{"packageFormat":"x"}') {
    const read = vi.fn(() => Promise.resolve(text));
    return { name: 'map.json', size, text: read, read };
  }

  it('loads the main-process limits at init (the Renderer never invents a number)', async () => {
    const { fake, store } = await ready();
    expect(store.getState().limits).toEqual(fake.limits);
    expect(fake.count('getWorldMapLimits')).toBe(1);
  });

  it('refuses an oversize file WITHOUT reading it into memory', async () => {
    const { fake, store } = await ready();
    const file = pickedFile(fake.limits.maxPackageBytes + 1);
    await store.stageImportFile(file);
    expect(file.read).not.toHaveBeenCalled();
    expect(fake.count('stageWorldMapImport')).toBe(0);
    const error = store.getState().error;
    expect(error?.code).toBe('UI_FILE_TOO_LARGE');
    expect(error?.message).toContain('map.json');
    expect(error?.message).toContain('256 MB');
    expect(store.getState().importFlow.step).toBe('IDLE');
  });

  it('accepts a file exactly at the limit and stages its text', async () => {
    const { fake, store } = await ready();
    const file = pickedFile(fake.limits.maxPackageBytes);
    await store.stageImportFile(file);
    expect(file.read).toHaveBeenCalledTimes(1);
    expect(store.getState().importFlow.step).toBe('PLAN');
  });

  it('fails closed when the limits are not loaded', async () => {
    const { fake, store } = setup();
    const file = pickedFile(10);
    await store.stageImportFile(file);
    expect(store.getState().error?.code).toBe('UI_LIMITS_UNKNOWN');
    expect(file.read).not.toHaveBeenCalled();
    expect(fake.count('stageWorldMapImport')).toBe(0);
  });

  it('shows an error when the picked file cannot be read, and stages nothing', async () => {
    const { fake, store } = await ready();
    const file = pickedFile(10);
    file.read.mockRejectedValueOnce(new Error('NotReadableError'));
    await store.stageImportFile(file);
    expect(store.getState().error?.message).toBe('NotReadableError');
    expect(fake.count('stageWorldMapImport')).toBe(0);
  });

  it('the main process still has the last word: a rejected package shows its error', async () => {
    const { store } = await ready();
    await store.stageImportFile(pickedFile(10, 'not a package'));
    expect(store.getState().error?.code).toBe('HAIRUIBO_WORLDMAP_E_1300');
  });
});

describe('resource release (B17)', () => {
  const resets = (fake: FakeWorldMapApi): Array<{ worldMapId: string }> =>
    fake.calls
      .filter((c) => c.method === 'resetWorldMapEditSession')
      .map((c) => c.request as { worldMapId: string });

  it('switching maps releases the edit session of the map being left', async () => {
    const { fake, store } = await ready();
    await store.createMap('Second');
    // creating (= switching to) the second map released the first
    expect(resets(fake).map((r) => r.worldMapId)).toEqual([MAP]);
    const second = store.getState().activeMapId!;
    await store.selectMap(MAP);
    expect(resets(fake).map((r) => r.worldMapId)).toEqual([MAP, second]);
  });

  it('re-selecting the open map releases nothing', async () => {
    const { fake, store } = await ready();
    await store.selectMap(MAP);
    expect(resets(fake)).toEqual([]);
  });

  it('a failing release never breaks the switch, shows no error, and is reported as a notice', async () => {
    const { fake, store } = await ready();
    await store.createMap('Second');
    fake.failNext = {
      code: 'HAIRUIBO_WORLDMAP_E_1200',
      message: 'cannot reset',
      onlyMethods: ['resetWorldMapEditSession'],
    };
    await store.selectMap(MAP);
    expect(store.getState().activeMapId).toBe(MAP);
    expect(store.getState().error).toBeNull();
    expect(store.getState().notice).toContain('HAIRUIBO_WORLDMAP_E_1200');
    expect(store.getState().notice).toContain('undo history');
  });

  it('dispose releases the open map once and stops notifying listeners; calling it again is harmless', async () => {
    const { fake, store } = await ready();
    let notified = 0;
    store.subscribe(() => {
      notified++;
    });
    await store.dispose();
    expect(resets(fake).map((r) => r.worldMapId)).toEqual([MAP]);
    const seen = notified;
    store.setMode('ADD_PLACE');
    expect(notified).toBe(seen);
    await store.dispose();
    expect(resets(fake)).toHaveLength(2); // idempotent on the main side; the call itself is cheap
  });

  it('dispose without a project does nothing', async () => {
    const { fake, store } = setup({ withProject: false });
    await store.init();
    await store.dispose();
    expect(resets(fake)).toEqual([]);
  });
});

describe('refresh scope (B17)', () => {
  it('ordinary edits re-read places and routes but NOT the read-only terrain regions', async () => {
    const { fake, store } = await ready();
    const terrainReads = fake.count('listWorldMapTerrainRegions');
    const placeReads = fake.count('listWorldMapPlaces');
    store.setMode('ADD_PLACE');
    await store.mapClick({ x: 1, y: 1 });
    await store.mapClick({ x: 2, y: 2 });
    expect(fake.count('listWorldMapPlaces')).toBe(placeReads + 2);
    expect(fake.count('listWorldMapRoutes')).toBeGreaterThanOrEqual(3);
    expect(fake.count('listWorldMapTerrainRegions')).toBe(terrainReads);
  });

  it('a terrain edit, an explicit refresh and a map switch DO re-read the terrain', async () => {
    const { fake, store } = await ready();
    fake.terrainRegions = [
      {
        id: 'r1',
        terrainId: 't',
        name: 'Wall',
        type: 'ZONE',
        extent: { minX: 0, minY: 0, maxX: 5, maxY: 5 },
        passability: 'PASSABLE',
      },
    ];
    await store.applyEdit({
      kind: 'TERRAIN_PASSABILITY_SET',
      regionId: 'r1',
      passability: 'IMPASSABLE',
    });
    expect(store.getState().terrainRegions[0]?.passability).toBe('IMPASSABLE');

    const reads = fake.count('listWorldMapTerrainRegions');
    await store.refresh();
    expect(fake.count('listWorldMapTerrainRegions')).toBe(reads + 1);
    await store.selectMap(MAP);
    expect(fake.count('listWorldMapTerrainRegions')).toBeGreaterThan(reads + 1);
  });

  it('the previously loaded terrain stays on screen while ordinary edits refresh the rest', async () => {
    const { fake, store } = await ready();
    fake.terrainRegions = [
      {
        id: 'r1',
        terrainId: 't',
        name: 'Wall',
        type: 'ZONE',
        extent: { minX: 0, minY: 0, maxX: 5, maxY: 5 },
        passability: 'IMPASSABLE',
      },
    ];
    await store.refresh();
    const loaded = store.getState().terrainRegions;
    store.setMode('ADD_PLACE');
    await store.mapClick({ x: 3, y: 3 });
    expect(store.getState().terrainRegions).toBe(loaded);
  });
});

// ---- CR-06c-B1 P1: cross-project isolation ------------------------------------------------------

describe('P1 cross-project isolation', () => {
  function scripted(
    projects: ReturnType<typeof scriptedProject>[],
    current: string | null,
  ): { api: ScriptedProjectApi; store: WorldMapStore } {
    const api = new ScriptedProjectApi(
      Object.fromEntries(projects.map((p) => [p.projectId, p])),
      current,
    );
    return { api, store: new WorldMapStore(api.api()) };
  }
  /** Nothing of any map may be left in the state. */
  function expectNoMapScopedData(store: WorldMapStore): void {
    const s = store.getState();
    expect(s.maps).toEqual([]);
    expect(s.activeMapId).toBeNull();
    expect(s.places).toEqual([]);
    expect(s.routes).toEqual([]);
    expect(s.terrainRegions).toEqual([]);
    expect(s.selection).toEqual({ kind: 'NONE', id: null });
    expect(s.routeDetail).toBeNull();
    expect(s.edit).toBeNull();
    expect(s.draft).toEqual([]);
    expect(s.preview).toBeNull();
    expect(s.mode).toBe('VIEW');
    expect(s.importFlow).toEqual({ step: 'IDLE' });
    expect(s.pendingBackup).toBeNull();
    expect(s.search).toEqual({ query: '', result: null });
  }
  async function withLocalWork(store: WorldMapStore): Promise<void> {
    store.setMode('DRAW_ROUTE');
    await store.mapClick({ x: 1, y: 1 });
    await store.mapClick({ x: 9, y: 9 });
    store.selectPlace('A-map1-place');
  }

  it('P1-01 project A with maps, places, routes and terrain -> project B without maps', async () => {
    const { api, store } = scripted([scriptedProject('A', 2), scriptedProject('B', 0)], 'A');
    await store.init();
    expect(store.getState()).toMatchObject({
      projectId: 'A',
      activeMapId: 'A-map1',
      mapsLoaded: true,
    });
    expect(store.getState().places).toHaveLength(1);
    expect(store.getState().routes).toHaveLength(1);
    expect(store.getState().terrainRegions).toHaveLength(1);
    await withLocalWork(store);
    expect(store.getState().draft).toHaveLength(2);

    api.current = 'B';
    await store.init();
    expect(store.getState()).toMatchObject({
      phase: 'READY',
      projectId: 'B',
      mapsLoaded: true, // authoritative: B really has no maps
      error: null,
    });
    expectNoMapScopedData(store);
    // the former project's edit session is not "released" under the new project id
    expect(
      api.calls.filter(
        (c) =>
          c.method === 'resetWorldMapEditSession' &&
          (c.request as { projectId: string }).projectId === 'B',
      ),
    ).toEqual([]);
  });

  it('P1-02 project A with map data -> project B with other maps and data loads only B', async () => {
    const { api, store } = scripted([scriptedProject('A', 2), scriptedProject('B', 1)], 'A');
    await store.init();
    await withLocalWork(store);
    api.current = 'B';
    await store.init();
    const s = store.getState();
    expect(s.projectId).toBe('B');
    expect(s.maps.map((m) => m.id)).toEqual(['B-map1']);
    expect(s.activeMapId).toBe('B-map1');
    expect(s.places.map((p) => p.id)).toEqual(['B-map1-place']);
    expect(s.routes.map((r) => r.route.id)).toEqual(['B-map1-route']);
    expect(s.terrainRegions.map((r) => r.id)).toEqual(['B-map1-region']);
    expect(s.draft).toEqual([]);
    expect(s.mode).toBe('VIEW');
    expect(s.selection).toEqual({ kind: 'NONE', id: null });
  });

  it('P1-03 project A closes: the current project becomes null and nothing usable is left', async () => {
    const { api, store } = scripted([scriptedProject('A', 1)], 'A');
    await store.init();
    await withLocalWork(store);
    api.current = null;
    await store.init();
    expect(store.getState()).toMatchObject({
      phase: 'NO_PROJECT',
      projectId: null,
      readOnly: false,
      mapsLoaded: false,
    });
    expect(store.getState().recentProjects.map((p) => p.projectId)).toEqual(['A']);
    expectNoMapScopedData(store);
  });

  it('P1-04 a late reply of project A cannot repopulate the store after the switch to B', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 1)], 'A');
    const lateA = api.hold('listWorldMapPlaces');
    const first = store.init();
    await vi.waitFor(() => expect(api.count('listWorldMapPlaces')).toBe(1));
    api.current = 'B';
    await store.init();
    expect(store.getState().projectId).toBe('B');
    expect(store.getState().places.map((p) => p.id)).toEqual(['B-map1-place']);
    lateA.release();
    await first;
    await new Promise((r) => setTimeout(r, 10));
    const s = store.getState();
    expect(s.projectId).toBe('B');
    expect(s.activeMapId).toBe('B-map1');
    expect(s.places.map((p) => p.id)).toEqual(['B-map1-place']);
    expect(s.routes.map((r) => r.route.id)).toEqual(['B-map1-route']);
    expect(s.phase).toBe('READY');
    expect(s.error).toBeNull();
  });

  it('P1-04b a late FAILURE of project A is not shown as an error of project B', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 1)], 'A');
    const lateA = api.hold('listWorldMapRoutes');
    const first = store.init();
    await vi.waitFor(() => expect(api.count('listWorldMapRoutes')).toBe(1));
    api.current = 'B';
    await store.init();
    lateA.fail(new Error('A went away'));
    await first.catch(() => {});
    await new Promise((r) => setTimeout(r, 10));
    expect(store.getState()).toMatchObject({ projectId: 'B', phase: 'READY', error: null });
    expect(store.getState().routes.map((r) => r.route.id)).toEqual(['B-map1-route']);
  });

  it('P1-05 two overlapping init calls resolving out of order: the newer wins', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 1)], 'A');
    const slowContext = api.hold('getCurrentProjectContext'); // init #1 asks while A is current
    const first = store.init();
    await vi.waitFor(() => expect(api.count('getCurrentProjectContext')).toBe(1));
    api.current = 'B';
    await store.init(); // init #2 completes with B
    slowContext.release(); // init #1 now gets its (stale) answer: project A
    await first;
    await new Promise((r) => setTimeout(r, 10));
    expect(store.getState()).toMatchObject({
      projectId: 'B',
      activeMapId: 'B-map1',
      phase: 'READY',
    });
    expect(store.getState().places.map((p) => p.id)).toEqual(['B-map1-place']);
    expect(api.count('listWorldMaps')).toBe(1); // the older init never went on to read maps
  });

  it('P1-05b the older init holds the map list while the newer one finishes', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 1)], 'A');
    const slowMaps = api.hold('listWorldMaps');
    const first = store.init();
    await vi.waitFor(() => expect(api.count('listWorldMaps')).toBe(1));
    api.current = 'B';
    await store.init();
    slowMaps.release();
    await first;
    await new Promise((r) => setTimeout(r, 10));
    expect(store.getState().projectId).toBe('B');
    expect(store.getState().maps.map((m) => m.id)).toEqual(['B-map1']);
    expect(store.getState().activeMapId).toBe('B-map1');
  });

  it('P1-06 reopening A after B loads only the actual data of A', async () => {
    const { api, store } = scripted([scriptedProject('A', 2), scriptedProject('B', 1)], 'A');
    await store.init();
    await withLocalWork(store);
    api.current = 'B';
    await store.init();
    api.current = 'A';
    await store.init();
    const s = store.getState();
    expect(s.projectId).toBe('A');
    expect(s.maps.map((m) => m.id)).toEqual(['A-map1', 'A-map2']);
    expect(s.activeMapId).toBe('A-map1');
    expect(s.places.map((p) => p.id)).toEqual(['A-map1-place']);
    // local drafts of the first A session do not come back: the project identity changed in between
    expect(s.draft).toEqual([]);
    expect(s.mode).toBe('VIEW');
  });

  it('P1-07 reinitialising the SAME project and map keeps legitimate local drafts', async () => {
    const { api, store } = scripted([scriptedProject('A', 2)], 'A');
    await store.init();
    await withLocalWork(store);
    const before = store.getState();
    const placesReads = api.count('listWorldMapPlaces');
    await store.init();
    const s = store.getState();
    expect(s.phase).toBe('READY');
    expect(s.activeMapId).toBe('A-map1');
    expect(s.mode).toBe('DRAW_ROUTE');
    expect(s.draft).toEqual(before.draft);
    expect(s.selection).toEqual(before.selection);
    expect(api.count('listWorldMapPlaces')).toBeGreaterThan(placesReads); // data was re-read
  });

  it('P1-07b the active map disappears inside the same project: its data goes with it', async () => {
    const { api, store } = scripted([scriptedProject('A', 1)], 'A');
    await store.init();
    await withLocalWork(store);
    api.projects['A'] = scriptedProject('A', 0);
    await store.init();
    expect(store.getState()).toMatchObject({ projectId: 'A', mapsLoaded: true });
    expectNoMapScopedData(store);
  });

  it('P1-08 read-only initialisation, and the flag does not leak across projects', async () => {
    const { api, store } = scripted(
      [scriptedProject('A', 1, { readOnly: true }), scriptedProject('B', 1)],
      'A',
    );
    await store.init();
    expect(store.getState().readOnly).toBe(true);
    api.current = 'B';
    await store.init();
    expect(store.getState().readOnly).toBe(false);
    api.current = 'A';
    await store.init();
    expect(store.getState().readOnly).toBe(true);
    api.current = null;
    await store.init();
    expect(store.getState().readOnly).toBe(false);
  });

  it('P1-09 an unreadable context fails closed: no old state is presented as current', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 0)], 'A');
    await store.init();
    await withLocalWork(store);
    api.contextFails = true;
    await store.init();
    const s = store.getState();
    expect(s).toMatchObject({ phase: 'NO_PROJECT', projectId: null, mapsLoaded: false });
    expect(s.error?.code).toBe('CONTEXT_E');
    expectNoMapScopedData(store);
    // and it recovers on the next readable answer
    api.contextFails = false;
    api.current = 'B';
    await store.init();
    expect(store.getState()).toMatchObject({
      phase: 'READY',
      projectId: 'B',
      mapsLoaded: true,
      error: null,
    });
  });

  it('P1-09b a readable project whose map list is unreadable is NOT "a project with no maps"', async () => {
    const { api, store } = scripted([scriptedProject('A', 1), scriptedProject('B', 2)], 'A');
    await store.init();
    api.current = 'B';
    api.failMaps = true;
    await store.init();
    const s = store.getState();
    expect(s).toMatchObject({ phase: 'READY', projectId: 'B', mapsLoaded: false });
    expect(s.error?.code).toBe('MAPS_E');
    expectNoMapScopedData(store); // nothing of A is shown as B's content
    api.failMaps = false;
    await store.init();
    expect(store.getState()).toMatchObject({
      mapsLoaded: true,
      activeMapId: 'B-map1',
      error: null,
    });
  });

  it('a repeated init of an unchanged project does not storm the main process with map reads', async () => {
    const { api, store } = scripted([scriptedProject('A', 1)], 'A');
    await store.init();
    const reads = api.count('listWorldMaps');
    await store.init();
    await store.init();
    expect(api.count('listWorldMaps')).toBe(reads + 2); // exactly one per call, no cascades
  });
});

describe('CR-08 L3: the backup of an overwritten map', () => {
  // unresolved backups are retained at module level (they outlive a store): isolate every test
  beforeEach(() => clearRetainedBackups());
  afterEach(() => clearRetainedBackups());

  const BACKUP = {
    packageFormat: 'hairuibo.world-map-package',
    content: {
      spatialObjects: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      terrainVersions: [{ id: 't1' }, { id: 't2' }],
    },
  };

  /** Stage a package with a name conflict and drive the two-step overwrite to its end. */
  async function overwrite(fake: FakeWorldMapApi, store: WorldMapStore): Promise<void> {
    fake.conflictName = 'Realm';
    await store.stageImport('{"packageFormat":"x"}');
    await store.requestOverwrite();
    await store.confirmOverwrite();
  }
  async function overwritten() {
    const s = await ready();
    s.fake.overwriteBackup = BACKUP;
    await overwrite(s.fake, s.store);
    return s;
  }

  it('keeps the replaced content as an UNSAVED backup the moment the overwrite commits; nothing is saved by itself', async () => {
    const { fake, store } = await overwritten();
    const s = store.getState();
    expect(s.importFlow.step).toBe('DONE');
    expect(s.pendingBackup).toEqual({
      mapName: 'Realm',
      packageJson: JSON.stringify(BACKUP),
      spatialObjects: 3,
      terrainVersions: 2,
      status: 'UNSAVED',
      fileName: null,
      message: null,
    });
    expect(fake.count('saveWorldMapBackup')).toBe(0);
    expect(s.notice ?? '').not.toContain('Backup saved');
  });

  it('4. no backup exists when nothing was overwritten (import, rename, or an overwrite that replaced nothing)', async () => {
    const a = await ready();
    await a.store.stageImport('{"packageFormat":"x"}');
    await a.store.commitImportDecision({ action: 'IMPORT' });
    expect(a.store.getState().pendingBackup).toBeNull();

    const b = await ready();
    b.fake.conflictName = 'Realm';
    await b.store.stageImport('{"packageFormat":"x"}');
    await b.store.commitImportDecision({ action: 'RENAME', newName: 'Realm 2' });
    expect(b.store.getState().pendingBackup).toBeNull();

    const c = await ready();
    c.fake.overwriteBackup = null;
    await overwrite(c.fake, c.store);
    expect(c.store.getState().importFlow.step).toBe('DONE');
    expect(c.store.getState().pendingBackup).toBeNull();
  });

  it('1. saving sends the backup package text for the active project and records the file name only after Main confirmed', async () => {
    const { fake, store } = await overwritten();
    await store.saveBackup();
    expect(fake.count('saveWorldMapBackup')).toBe(1);
    expect(fake.last('saveWorldMapBackup')).toEqual({
      projectId: PROJECT,
      packageJson: JSON.stringify(BACKUP),
    });
    const s = store.getState();
    expect(s.pendingBackup).toMatchObject({
      status: 'SAVED',
      fileName: fake.backupSave.fileName,
      message: null,
    });
    expect(s.notice).toContain(fake.backupSave.fileName);
  });

  it('2. a cancelled dialog keeps the backup, says it is NOT saved and allows another attempt', async () => {
    const { fake, store } = await overwritten();
    fake.backupSave.outcome = 'CANCELLED';
    await store.saveBackup();
    expect(store.getState().pendingBackup).toMatchObject({ status: 'CANCELLED', fileName: null });
    expect(store.getState().pendingBackup?.message).toContain('NOT been saved');
    expect(store.getState().notice ?? '').not.toContain('Backup saved');

    fake.backupSave.outcome = 'SAVED';
    await store.saveBackup();
    expect(fake.count('saveWorldMapBackup')).toBe(2);
    expect(store.getState().pendingBackup).toMatchObject({ status: 'SAVED' });
  });

  it('3. a failed save keeps the backup, shows why, says it is NOT saved and allows another attempt', async () => {
    const { fake, store } = await overwritten();
    fake.backupSave.outcome = 'FAIL';
    await store.saveBackup();
    const failed = store.getState().pendingBackup;
    expect(failed).toMatchObject({ status: 'FAILED', fileName: null });
    expect(failed?.message).toContain('NOT been saved');
    expect(failed?.packageJson).toBe(JSON.stringify(BACKUP)); // still held in full
    expect(store.getState().notice ?? '').not.toContain('Backup saved');
    expect(store.getState().error).toBeNull(); // shown inside the backup panel, not as a page error

    fake.backupSave.outcome = 'SAVED';
    await store.saveBackup();
    expect(store.getState().pendingBackup).toMatchObject({ status: 'SAVED' });
  });

  it('a second save request while one is running, or after it succeeded, does nothing', async () => {
    const { fake, store } = await overwritten();
    const first = store.saveBackup();
    await store.saveBackup(); // ignored: already SAVING
    await first;
    await store.saveBackup(); // ignored: already SAVED
    expect(fake.count('saveWorldMapBackup')).toBe(1);
  });

  it('the backup survives closing the result dialog and switching maps; only an explicit discard drops it', async () => {
    const { store } = await overwritten();
    store.dismissImportResult();
    expect(store.getState().pendingBackup?.status).toBe('UNSAVED');
    await store.createMap('Another map');
    expect(store.getState().pendingBackup?.status).toBe('UNSAVED');
    store.discardBackup();
    expect(store.getState().pendingBackup).toBeNull();
  });

  it('another overwrite is refused while the previous backup is unsaved; saving or discarding lifts it', async () => {
    const { fake, store } = await overwritten();
    await store.stageImport('{"packageFormat":"x"}');
    const confirmations = fake.count('confirmWorldMapOverwrite');
    await store.requestOverwrite();
    expect(store.getState().error?.code).toBe('UI_BACKUP_PENDING');
    expect(fake.count('confirmWorldMapOverwrite')).toBe(confirmations); // nothing was even asked of Main
    expect(store.getState().importFlow.step).toBe('PLAN');

    await store.saveBackup();
    await store.requestOverwrite();
    expect(fake.count('confirmWorldMapOverwrite')).toBe(confirmations + 1);
    expect(store.getState().importFlow.step).toBe('CONFIRM_OVERWRITE');
  });

  // ---- the backup outlives the page (sidebar navigation), per project --------------------------------------

  /** The user left the World Map page and came back: the old store is disposed, a NEW one is mounted. */
  async function remount(fake: FakeWorldMapApi, old: WorldMapStore): Promise<WorldMapStore> {
    await old.dispose();
    const again = new WorldMapStore(fake.api());
    await again.init();
    return again;
  }

  it('NAVIGATION: leaving the World Map page does not lose an unsaved backup; the overwrite guard still holds afterwards', async () => {
    const { fake, store } = await overwritten();
    const again = await remount(fake, store);
    expect(again.getState().pendingBackup).toEqual({
      mapName: 'Realm',
      packageJson: JSON.stringify(BACKUP),
      spatialObjects: 3,
      terrainVersions: 2,
      status: 'UNSAVED',
      fileName: null,
      message: null,
    });
    await again.stageImport('{"packageFormat":"x"}');
    await again.requestOverwrite();
    expect(again.getState().error?.code).toBe('UI_BACKUP_PENDING');
    expect(again.getState().importFlow.step).toBe('PLAN');
  });

  it('NAVIGATION: a backup whose save was cancelled or failed comes back as such: still unsaved, with the reason', async () => {
    for (const outcome of ['CANCELLED', 'FAIL'] as const) {
      clearRetainedBackups();
      const { fake, store } = await overwritten();
      fake.backupSave.outcome = outcome;
      await store.saveBackup();
      const again = await remount(fake, store);
      expect(again.getState().pendingBackup?.status).toBe(outcome === 'FAIL' ? 'FAILED' : outcome);
      expect(again.getState().pendingBackup?.message).toContain('NOT been saved');
      expect(again.getState().pendingBackup?.packageJson).toBe(JSON.stringify(BACKUP));
    }
  });

  it('PROJECT ISOLATION: another project never sees the backup, in a new store or in the same store; the owner gets it back', async () => {
    const { fake, store } = await overwritten();
    await store.dispose();
    const real = fake.api();
    const context = await real.getCurrentProjectContext();
    let current = context!.projectId;
    const switching = new WorldMapStore({
      ...real,
      getCurrentProjectContext: async () => ({ ...context!, projectId: current }),
    });
    await switching.init();
    expect(switching.getState().pendingBackup?.status).toBe('UNSAVED'); // the owner
    current = 'another-project';
    await switching.init();
    expect(switching.getState().projectId).toBe('another-project');
    expect(switching.getState().pendingBackup).toBeNull(); // never another project's UI
    await switching.dispose();

    const foreign = new WorldMapStore({
      ...real,
      getCurrentProjectContext: async () => ({ ...context!, projectId: 'a-third-project' }),
    });
    await foreign.init();
    expect(foreign.getState().pendingBackup).toBeNull();
    await foreign.dispose();

    current = context!.projectId;
    const back = new WorldMapStore({
      ...real,
      getCurrentProjectContext: async () => ({ ...context!, projectId: current }),
    });
    await back.init();
    expect(back.getState().pendingBackup?.status).toBe('UNSAVED'); // still held for its project
  });

  it('SAVE: a confirmed save releases the retained backup (it does not come back after leaving the page)', async () => {
    const { fake, store } = await overwritten();
    await store.saveBackup();
    expect(store.getState().pendingBackup?.status).toBe('SAVED');
    const again = await remount(fake, store);
    expect(again.getState().pendingBackup).toBeNull();
  });

  it('DISCARD: only an explicit discard ends an unsaved backup for good', async () => {
    const { fake, store } = await overwritten();
    store.discardBackup();
    expect(store.getState().pendingBackup).toBeNull();
    const again = await remount(fake, store);
    expect(again.getState().pendingBackup).toBeNull();
    expect(fake.count('saveWorldMapBackup')).toBe(0);
  });

  it('IN FLIGHT: a save that finishes after the page was left is not lost or misreported', async () => {
    const fake = new FakeWorldMapApi();
    fake.overwriteBackup = BACKUP;
    const real = fake.api();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const store = new WorldMapStore({
      ...real,
      saveWorldMapBackup: async (r: Parameters<WorldMapApi['saveWorldMapBackup']>[0]) => {
        await gate;
        return real.saveWorldMapBackup(r);
      },
    });
    await store.init();
    await overwrite(fake, store);
    const saving = store.saveBackup(); // the dialog is open ...
    await store.dispose(); // ... and the user leaves the page
    const during = new WorldMapStore(fake.api());
    await during.init();
    expect(during.getState().pendingBackup?.status).toBe('UNSAVED'); // an unseen outcome reads as unsaved
    release();
    await saving;
    const after = new WorldMapStore(fake.api());
    await after.init();
    expect(after.getState().pendingBackup).toBeNull(); // it did finish: released
  });

  it('IN FLIGHT: a commit that finishes after the page was left still leaves its backup', async () => {
    const fake = new FakeWorldMapApi();
    fake.overwriteBackup = BACKUP;
    fake.conflictName = 'Realm';
    const real = fake.api();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const store = new WorldMapStore({
      ...real,
      commitWorldMapImport: async (r: Parameters<WorldMapApi['commitWorldMapImport']>[0]) => {
        const done = await real.commitWorldMapImport(r);
        await gate;
        return done;
      },
    });
    await store.init();
    await store.stageImport('{"packageFormat":"x"}');
    await store.requestOverwrite();
    const committing = store.confirmOverwrite(); // the overwrite is being committed ...
    await store.dispose(); // ... and the user leaves the page
    release();
    await committing;
    const again = new WorldMapStore(fake.api());
    await again.init();
    expect(again.getState().pendingBackup).toMatchObject({ status: 'UNSAVED', mapName: 'Realm' });
  });
});

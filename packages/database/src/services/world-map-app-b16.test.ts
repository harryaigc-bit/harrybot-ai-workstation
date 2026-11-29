/**
 * M08-B16 WorldMapAppService (the facade behind the IPC layer), real migrations
 *
 * A. Maps / places / search
 * B. Routes + ETA + passability, terrain view
 * C. Transport speed profile
 * D. Edit requests: every kind, undo / redo, failure and isolation
 * E. Export / import through the facade (JSON text only)
 * F. File-name hint, dispose
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  MAP_EDIT_REQUEST_KINDS,
  MAP_PACKAGE_FORMAT,
  type MapEditRequest,
  type MapEditScope,
} from '@hairuibo/shared-types';
import { WorldMapAppService, exportFileNameHint } from './world-map-app-service';
import {
  createMigratedProjectDb,
  initSqlJsOnce,
  insertPlace,
  insertProject,
  insertTerrainWithRegions,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';

const P = 'proj-1';
const P2 = 'proj-2';
const WM = 'wm-1';
const SCOPE: MapEditScope = { projectId: P, worldMapId: WM };
const BIG = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

describe('M08-B16 WorldMapAppService', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let app: WorldMapAppService;

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    insertWorldMap(db, { id: WM, projectId: P, name: 'Realm', extent: BIG });
    insertWorldMap(db, { id: 'wm-p2', projectId: P2, name: 'Other', extent: BIG });
    app = new WorldMapAppService(db as any);
  });

  // ---- A -------------------------------------------------------------------

  describe('A. maps, places, search', () => {
    it('lists only the project’s maps; get enforces the project', () => {
      expect(app.listWorldMaps(P).map((m) => m.id)).toEqual([WM]);
      expect(app.listWorldMaps(P2).map((m) => m.id)).toEqual(['wm-p2']);
      expect(app.getWorldMap(P, WM).name).toBe('Realm');
      expect(code(() => app.getWorldMap(P, 'wm-p2'))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
    });

    it('creates a map (validated) and exposes it', () => {
      const created = app.createWorldMap({ projectId: P, name: 'New map', extent: BIG });
      expect(app.listWorldMaps(P).map((m) => m.id)).toContain(created.id);
      expect(() =>
        app.createWorldMap({
          projectId: P,
          name: 'Bad',
          extent: { minX: 5, minY: 0, maxX: 1, maxY: 1 },
        }),
      ).toThrow();
    });

    it('lists places of a map and searches them (project scoped)', () => {
      insertPlace(db, { id: 'a', worldMapId: WM, name: 'Harbor Town', type: 'ROAD' });
      insertPlace(db, { id: 'b', worldMapId: WM, name: 'Old Bridge', type: 'BRIDGE' });
      insertPlace(db, { id: 'c', projectId: P2, worldMapId: 'wm-p2', name: 'Harbor Elsewhere' });
      expect(
        app
          .listPlaces(P, WM)
          .map((p) => p.id)
          .sort(),
      ).toEqual(['a', 'b']);
      const found = app.searchPlaces({ projectId: P, query: 'harbor' });
      expect(found.items.map((i) => i.placeId)).toEqual(['a']);
      expect(app.searchPlaces({ projectId: P, types: ['BRIDGE'] }).total).toBe(1);
      expect(code(() => app.listPlaces(P, 'wm-p2'))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. routes, ETA, passability, terrain view', () => {
    it('lists routes with their derived ETA and returns a route detail with its passability report', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 450, minY: 0, maxX: 550, maxY: 800 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const r = app.applyEdit(SCOPE, {
        kind: 'ROUTE_CREATE_HAND_DRAWN',
        route: {
          name: 'Over the wall',
          waypoints: [{ position: { x: 100, y: 500 } }, { position: { x: 900, y: 500 } }],
        },
      });
      expect(r.result).toMatchObject({ kind: 'ROUTE_CREATE', entityKind: 'ROUTE' });
      expect(r.result.passability!.blocked.length).toBeGreaterThan(0);

      const list = app.listRoutes(P, WM);
      expect(list).toHaveLength(1);
      expect(list[0]!.eta).toMatchObject({ distanceMeters: 800, speedSource: 'DEFAULT' });
      const detail = app.getRoute(P, r.result.entityId!);
      expect(detail.route.eta.durationSeconds).toBeCloseTo(800 / 1.4, 9);
      expect(detail.route.waypoints).toHaveLength(2);
      expect(detail.passability.blocked.length).toBeGreaterThan(0);
      expect(code(() => app.getRoute(P2, r.result.entityId!))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
    });

    it('terrain view lists active regions with extent and passability (read only)', () => {
      expect(app.listTerrainRegions(P, WM)).toEqual([]);
      insertTerrainWithRegions(db, {
        regions: [
          { id: 'r1', extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, passability: 'RESTRICTED' },
          { id: 'r2', extent: null, passability: null },
          {
            id: 'r3',
            extent: { minX: 1, minY: 1, maxX: 2, maxY: 2 },
            passability: 'IMPASSABLE',
            deletedAt: '2026-01-01',
          },
        ],
      });
      const view = app.listTerrainRegions(P, WM);
      expect(view.map((v) => [v.id, v.passability, v.extent === null])).toEqual(
        [
          ['r1', 'RESTRICTED', false],
          ['r2', null, true],
        ].sort() as any,
      );
      // another project's map is rejected (the map service hides its existence)
      expect(code(() => app.listTerrainRegions(P, 'wm-p2'))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. transport speed profile', () => {
    it('table / set / reset, and ETA follows', () => {
      const route = app.applyEdit(SCOPE, {
        kind: 'ROUTE_CREATE_HAND_DRAWN',
        route: {
          name: 'R',
          transportMode: 'CAR',
          waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 0, y: 200 } }],
        },
      }).result.entityId!;
      const before = app.listRoutes(P, WM)[0]!.eta.durationSeconds;
      expect(
        app.getTransportTable(P).entries.find((e) => e.transportMode === 'CAR')!.effective!.source,
      ).toBe('DEFAULT');
      app.setTransportSpeed({ projectId: P, transportMode: 'CAR', speedMetersPerSecond: 40 });
      expect(app.listRoutes(P, WM)[0]!.eta.durationSeconds).toBe(5);
      expect(app.getRoute(P, route).route.eta.speedSource).toBe('PROJECT_PROFILE');
      expect(app.resetTransportSpeed(P, 'CAR')).toEqual({ removed: true });
      expect(app.resetTransportSpeed(P, 'CAR')).toEqual({ removed: false });
      expect(app.listRoutes(P, WM)[0]!.eta.durationSeconds).toBe(before);
    });

    it('rejects invalid speeds; other projects keep their own table', () => {
      expect(
        code(() =>
          app.setTransportSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 0 }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_INVALID);
      app.setTransportSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 9 });
      expect(
        app.getTransportTable(P2).entries.find((e) => e.transportMode === 'WALK')!.effective!
          .source,
      ).toBe('DEFAULT');
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. edit requests', () => {
    it('covers every request kind the contract lists', () => {
      expect([...MAP_EDIT_REQUEST_KINDS].sort()).toEqual(
        [
          'MAP_SETTINGS_UPDATE',
          'PLACE_CREATE',
          'PLACE_DELETE',
          'PLACE_UPDATE',
          'ROUTE_CONVERT_TO_HAND_DRAWN',
          'ROUTE_CREATE_HAND_DRAWN',
          'ROUTE_DELETE',
          'ROUTE_PLAN_AUTO',
          'ROUTE_REPLAN',
          'ROUTE_UPDATE',
          'TERRAIN_PASSABILITY_SET',
          'WAYPOINT_ADD',
          'WAYPOINT_REMOVE',
          'WAYPOINT_REORDER',
          'WAYPOINT_UPDATE',
        ].sort(),
      );
    });

    it('place create / update / delete persist, are undoable and report autosave', () => {
      const created = app.applyEdit(SCOPE, {
        kind: 'PLACE_CREATE',
        place: { name: 'Mill', position: { x: 5, y: 5 } },
      });
      const id = created.result.entityId!;
      expect(created.state).toMatchObject({ canUndo: true, undoDepth: 1 });
      expect(created.state.autosave.status).toBe('SAVED');
      expect(app.listPlaces(P, WM).map((p) => p.id)).toEqual([id]);

      app.applyEdit(SCOPE, { kind: 'PLACE_UPDATE', placeId: id, patch: { name: 'Big Mill' } });
      expect(app.listPlaces(P, WM)[0]!.name).toBe('Big Mill');
      app.applyEdit(SCOPE, { kind: 'PLACE_DELETE', placeId: id });
      expect(app.listPlaces(P, WM)).toEqual([]);

      expect(app.undo(SCOPE).changed).toBe(true);
      expect(app.listPlaces(P, WM)).toHaveLength(1);
      expect(app.undo(SCOPE).changed).toBe(true);
      expect(app.listPlaces(P, WM)[0]!.name).toBe('Mill');
      expect(app.redo(SCOPE)).toMatchObject({ changed: true });
      expect(app.listPlaces(P, WM)[0]!.name).toBe('Big Mill');
    });

    it('every route / waypoint request works end to end', () => {
      insertPlace(db, { id: 'pl', worldMapId: WM, position: { x: 50, y: 50 } });
      const created = app.applyEdit(SCOPE, {
        kind: 'ROUTE_CREATE_HAND_DRAWN',
        route: {
          name: 'Road',
          waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 100, y: 0 } }],
        },
      });
      const routeId = created.result.entityId!;
      const ids = () => app.getRoute(P, routeId).route.waypoints.map((w) => w.id);

      app.applyEdit(SCOPE, {
        kind: 'WAYPOINT_ADD',
        routeId,
        waypoint: { position: { x: 100, y: 100 }, placeId: 'pl' },
      });
      expect(ids()).toHaveLength(3);
      const [first, second, third] = ids();
      app.applyEdit(SCOPE, {
        kind: 'WAYPOINT_UPDATE',
        waypointId: second!,
        patch: { position: { x: 100, y: 50 } },
      });
      app.applyEdit(SCOPE, {
        kind: 'WAYPOINT_REORDER',
        routeId,
        orderedWaypointIds: [third!, first!, second!],
      });
      expect(ids()).toEqual([third, first, second]);
      app.applyEdit(SCOPE, { kind: 'WAYPOINT_REMOVE', waypointId: first! });
      expect(ids()).toEqual([third, second]);
      app.applyEdit(SCOPE, {
        kind: 'ROUTE_UPDATE',
        routeId,
        patch: { name: 'Highway', transportMode: 'HORSE' },
      });
      expect(app.getRoute(P, routeId).route.route).toMatchObject({
        name: 'Highway',
        transportMode: 'HORSE',
      });
      app.applyEdit(SCOPE, { kind: 'ROUTE_DELETE', routeId });
      expect(app.listRoutes(P, WM)).toEqual([]);
      while (app.undo(SCOPE).changed) {
        /* drain */
      }
      expect(app.listRoutes(P, WM)).toEqual([]); // the route was created inside the session → undone too
    });

    it('AUTO planning, replan and convert', () => {
      const plan = app.applyEdit(SCOPE, {
        kind: 'ROUTE_PLAN_AUTO',
        route: { name: 'Auto', from: { x: 100, y: 500 }, to: { x: 900, y: 500 } },
      });
      const routeId = plan.result.entityId!;
      expect(app.getRoute(P, routeId).route.route.routeType).toBe('AUTO');
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 450, minY: 0, maxX: 550, maxY: 800 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const re = app.applyEdit(SCOPE, { kind: 'ROUTE_REPLAN', routeId });
      expect(re.result.passability!.blocked).toEqual([]);
      expect(app.getRoute(P, routeId).route.waypoints.length).toBeGreaterThan(2);
      app.applyEdit(SCOPE, { kind: 'ROUTE_CONVERT_TO_HAND_DRAWN', routeId });
      expect(app.getRoute(P, routeId).route.route.routeType).toBe('HAND_DRAWN');
    });

    it('passability and map settings edits', () => {
      insertTerrainWithRegions(db, {
        regions: [
          { id: 'r1', extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, passability: 'RESTRICTED' },
        ],
      });
      app.applyEdit(SCOPE, {
        kind: 'TERRAIN_PASSABILITY_SET',
        regionId: 'r1',
        passability: 'IMPASSABLE',
      });
      expect(app.listTerrainRegions(P, WM)[0]!.passability).toBe('IMPASSABLE');
      app.applyEdit(SCOPE, { kind: 'MAP_SETTINGS_UPDATE', patch: { name: 'Realm II' } });
      expect(app.getWorldMap(P, WM).name).toBe('Realm II');
      app.undo(SCOPE);
      expect(app.getWorldMap(P, WM).name).toBe('Realm');
      app.undo(SCOPE);
      expect(app.listTerrainRegions(P, WM)[0]!.passability).toBe('RESTRICTED');
    });

    it('unknown / malformed request kinds are rejected before anything runs', () => {
      for (const bad of [{ kind: 'DROP_TABLE' }, { kind: undefined }, {}, { kind: 5 }]) {
        expect(code(() => app.applyEdit(SCOPE, bad as any))).toBe(
          WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID,
        );
      }
      expect(app.editState(SCOPE).undoDepth).toBe(0);
    });

    it('a failing edit surfaces the domain error and records nothing', () => {
      expect(
        code(() =>
          app.applyEdit(SCOPE, {
            kind: 'PLACE_CREATE',
            place: { name: 'Far', position: { x: 9999, y: 0 } },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID);
      expect(app.editState(SCOPE)).toMatchObject({ undoDepth: 0, canUndo: false });
      expect(app.editState(SCOPE).autosave.status).toBe('FAILED');
    });

    it('edits cannot cross projects or maps', () => {
      expect(
        code(() =>
          app.applyEdit(
            { projectId: P, worldMapId: 'wm-p2' },
            { kind: 'PLACE_CREATE', place: { name: 'x' } },
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH);
      insertWorldMap(db, { id: 'wm-2', projectId: P, extent: BIG });
      insertPlace(db, { id: 'elsewhere', worldMapId: 'wm-2' });
      expect(code(() => app.applyEdit(SCOPE, { kind: 'PLACE_DELETE', placeId: 'elsewhere' }))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
      );
      insertPlace(db, { id: 'p2-place', projectId: P2, worldMapId: 'wm-p2' });
      expect(code(() => app.applyEdit(SCOPE, { kind: 'PLACE_DELETE', placeId: 'p2-place' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
    });

    it('undo / redo on an empty session report changed=false; reset drops history only', () => {
      expect(app.undo(SCOPE)).toMatchObject({ changed: false });
      expect(app.redo(SCOPE)).toMatchObject({ changed: false });
      app.applyEdit(SCOPE, { kind: 'PLACE_CREATE', place: { name: 'Keep me' } });
      expect(app.resetEdit(SCOPE)).toMatchObject({ canUndo: false });
      expect(app.listPlaces(P, WM)).toHaveLength(1);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. export / import (JSON text only)', () => {
    beforeEach(() => {
      app.applyEdit(SCOPE, {
        kind: 'PLACE_CREATE',
        place: { name: 'Harbor', position: { x: 5, y: 5 } },
      });
      app.applyEdit(SCOPE, {
        kind: 'ROUTE_CREATE_HAND_DRAWN',
        route: {
          name: 'Road',
          waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 30, y: 40 } }],
        },
      });
    });

    it('exports JSON text with a name hint (never a path) and a content hash', () => {
      const file = app.exportMap(P, WM);
      expect(file.fileNameHint).toBe('Realm.hairuibo-map.json');
      expect(file.contentHash).toMatch(/^[0-9a-f]{64}$/);
      const pkg = JSON.parse(file.json);
      expect(pkg.packageFormat).toBe(MAP_PACKAGE_FORMAT);
      expect(pkg.integrity.contentHash).toBe(file.contentHash);
      expect(file.json).not.toMatch(/[A-Za-z]:\\\\|\/home\/|\/Users\//);
      expect(code(() => app.exportMap(P2, WM))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
    });

    it('stage → rename-import through the facade; staging is per facade', () => {
      const file = app.exportMap(P, WM);
      const plan = app.stageImport(P, file.json);
      expect(plan.availableActions).toEqual(['RENAME', 'OVERWRITE', 'CANCEL']);
      const result = app.commitImport({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME', newName: 'Realm copy' },
      });
      expect(result).toMatchObject({ status: 'RENAMED', mapName: 'Realm copy' });
      expect(
        app
          .listWorldMaps(P)
          .map((m) => m.name)
          .sort(),
      ).toEqual(['Realm', 'Realm copy']);
      expect(app.listPlaces(P, result.worldMapId!).map((p) => p.name)).toEqual(['Harbor']);

      const other = new WorldMapAppService(db as any);
      expect(
        code(() =>
          other.commitImport({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'CANCEL' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND);
    });

    it('cancel discards the staging; invalid JSON is rejected', () => {
      const plan = app.stageImport(P, app.exportMap(P, WM).json);
      expect(app.cancelImport(P, plan.stagingId)).toEqual({ cancelled: true });
      expect(code(() => app.cancelImport(P, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
      expect(code(() => app.stageImport(P, '{nope'))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
      );
    });

    it('overwrite needs the confirmation step and then clears the map’s undo history', () => {
      const file = app.exportMap(P, WM);
      expect(app.editState(SCOPE).canUndo).toBe(true);
      const plan = app.stageImport(P, file.json);
      expect(
        code(() =>
          app.commitImport({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken: 'nope' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
      const plan2 = app.stageImport(P, file.json);
      const confirmation = app.confirmOverwrite(P, plan2.stagingId);
      expect(confirmation.willReplace).toMatchObject({ places: 1, routes: 1 });
      const result = app.commitImport({
        projectId: P,
        stagingId: plan2.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: confirmation.confirmToken },
      });
      expect(result).toMatchObject({ status: 'OVERWRITTEN', worldMapId: WM });
      expect(app.editState(SCOPE)).toMatchObject({ canUndo: false, undoDepth: 0 });
      expect(app.listPlaces(P, WM).map((p) => p.name)).toEqual(['Harbor']);
    });

    it('imports into another project through its own facade without leaking', () => {
      const app2 = new WorldMapAppService(db as any);
      const plan = app2.stageImport(P2, app.exportMap(P, WM).json);
      expect(plan.conflicts).toEqual([]);
      const r = app2.commitImport({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(app2.listPlaces(P2, r.worldMapId!).map((p) => p.name)).toEqual(['Harbor']);
      expect(app.listWorldMaps(P).map((m) => m.id)).toEqual([WM]);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. file name hint, dispose', () => {
    it('sanitises hints: no separators, drives, control characters; bounded; never empty', () => {
      expect(exportFileNameHint('Realm')).toBe('Realm.hairuibo-map.json');
      expect(exportFileNameHint('a/b\\c:d*e?f"g<h>i|j')).toBe(
        'a-b-c-d-e-f-g-h-i-j.hairuibo-map.json',
      );
      expect(exportFileNameHint('  ')).toBe('world-map.hairuibo-map.json');
      expect(exportFileNameHint('')).toBe('world-map.hairuibo-map.json');
      expect(exportFileNameHint('x'.repeat(500)).length).toBeLessThan(120);
      expect(exportFileNameHint('架空世界·北境')).toBe('架空世界·北境.hairuibo-map.json');
      expect(
        [...exportFileNameHint('line1\nline2\u0000')].some((ch) => ch === '\n' || ch === '\u0000'),
      ).toBe(false);
      expect(exportFileNameHint('../../etc/passwd')).not.toContain('/');
    });

    it('dispose drops sessions and staged imports', () => {
      app.applyEdit(SCOPE, { kind: 'PLACE_CREATE', place: { name: 'A' } });
      const plan = app.stageImport(P, app.exportMap(P, WM).json);
      app.dispose();
      expect(app.editState(SCOPE).canUndo).toBe(false);
      expect(code(() => app.cancelImport(P, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
      expect(app.listPlaces(P, WM)).toHaveLength(1); // data untouched
    });
  });
});

// keep the request type referenced so contract drift is a compile error
export type AssertRequest = MapEditRequest;

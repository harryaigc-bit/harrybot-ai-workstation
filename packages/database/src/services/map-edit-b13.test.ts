/**
 * M08-B13 Map Edit Session — integration with real services and migrations
 *
 * A. Preview never persists
 * B. Commit persists + autosave status
 * C. Place edits: undo / redo
 * D. Route / waypoint edits: undo / redo with stable ids
 * E. Terrain region + passability edits
 * F. Map settings edits (incl. invalid scale rollback)
 * G. Failed commits record nothing
 * H. Divergent edit clears redo; multi-step undo
 * I. Cross-map / cross-project isolation
 * J. Session lifecycle (reset, depth guard)
 * K. No version history of any kind
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapEditScope } from '@hairuibo/shared-types';
import { MapEditSessionRegistry } from '@hairuibo/world-map-core';
import { MapEditService } from './map-edit-service';
import { PlaceService } from './place-service';
import { RouteService } from './route-service';
import { TerrainEditingService } from './terrain-editing-service';
import { WorldMapService } from './world-map-service';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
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
const WM2 = 'wm-2';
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

describe('M08-B13 map edit session (integration)', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let edit: MapEditService;
  let places: PlaceService;
  let routes: RouteService;
  let terrain: TerrainEditingService;
  let maps: WorldMapService;

  /** Everything the edit session may touch, as comparable plain data (timestamps excluded). */
  function worldState(): unknown {
    const q = (sql: string): unknown => db.prepare(sql).all();
    return {
      places: q(
        'SELECT id, name, type, position_json, location_id, location_provenance, region_id, sort_order, deleted_at FROM t_place ORDER BY id',
      ),
      routes: q(
        'SELECT id, name, route_type, transport_mode, distance_meters, planning_json, sort_order, deleted_at FROM t_route ORDER BY id',
      ),
      waypoints: q(
        'SELECT id, route_id, sequence, position_json, name, place_id FROM t_waypoint ORDER BY route_id, sequence',
      ),
      regions: q(
        'SELECT id, name, type, extent_json, deleted_at FROM t_terrain_edit_region ORDER BY id',
      ),
      semantics: q(
        'SELECT region_id, passability FROM t_terrain_region_semantics ORDER BY region_id',
      ),
      maps: q(
        'SELECT id, name, extent_json, scale_json, status, description FROM t_world_map ORDER BY id',
      ),
    };
  }

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    insertWorldMap(db, { id: WM, projectId: P, extent: BIG });
    insertWorldMap(db, { id: WM2, projectId: P, extent: BIG });
    insertWorldMap(db, { id: 'wm-p2', projectId: P2, extent: BIG });
    edit = new MapEditService(db as any);
    places = new PlaceService(db as any);
    routes = new RouteService(db as any);
    terrain = new TerrainEditingService(db as any);
    maps = new WorldMapService(db as any);
  });

  const cmds = (scope: MapEditScope = SCOPE) => edit.commands(scope);

  // ---- A -------------------------------------------------------------------

  describe('A. preview never persists', () => {
    it('begin/update/cancel preview leave the database byte-for-byte unchanged', () => {
      insertPlace(db, { id: 'pl', worldMapId: WM, position: { x: 10, y: 10 } });
      const before = JSON.stringify([worldState(), db.prepare('SELECT * FROM t_place').all()]);
      edit.beginPreview(SCOPE, { kind: 'PLACE_UPDATE', targetId: 'pl', payload: { x: 11, y: 11 } });
      for (let i = 0; i < 50; i++) edit.updatePreview(SCOPE, { x: 11 + i, y: 11 + i });
      expect(edit.state(SCOPE).preview?.payload).toEqual({ x: 60, y: 60 });
      edit.cancelPreview(SCOPE);
      const after = JSON.stringify([worldState(), db.prepare('SELECT * FROM t_place').all()]);
      expect(after).toBe(before);
      expect(edit.state(SCOPE)).toMatchObject({ canUndo: false, preview: null });
      expect(edit.state(SCOPE).autosave.status).toBe('IDLE');
    });

    it('only the final commit persists the previewed value', () => {
      const p = places.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'Drag me',
        position: { x: 1, y: 1 },
      });
      edit.beginPreview(SCOPE, { kind: 'PLACE_UPDATE', targetId: p.id, payload: { x: 9, y: 9 } });
      edit.updatePreview(SCOPE, { x: 500, y: 500 });
      expect(places.getPlace(p.id, P).position).toEqual({ x: 1, y: 1 });
      edit.commit(SCOPE, cmds().updatePlace(p.id, { position: { x: 500, y: 500 } }));
      expect(places.getPlace(p.id, P).position).toEqual({ x: 500, y: 500 });
      expect(edit.state(SCOPE).preview).toBeNull();
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. commit persists + autosave', () => {
    it('a valid commit is persisted immediately and reported by autosave', () => {
      const created = edit.commit(
        SCOPE,
        cmds().createPlace({ name: 'Harbor', position: { x: 5, y: 5 } }),
      );
      expect(places.getPlace(created.id, P).name).toBe('Harbor');
      const s = edit.state(SCOPE);
      expect(s.autosave).toMatchObject({ status: 'SAVED', lastError: null, revision: 1 });
      expect(s.autosave.lastSavedAt).not.toBeNull();
      expect(s).toMatchObject({ canUndo: true, nextUndoLabel: 'Create place "Harbor"' });
    });

    it('autosave is not a version: no extra rows are created by commits', () => {
      const tablesBefore = (
        db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]
      ).map((t) => t.name);
      edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      edit.commit(SCOPE, cmds().createPlace({ name: 'B' }));
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_place').get() as any).c).toBe(2);
      const tablesAfter = (
        db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]
      ).map((t) => t.name);
      expect(tablesAfter).toEqual(tablesBefore);
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. place edits', () => {
    it('create → undo hides the place → redo restores the SAME id', () => {
      const created = edit.commit(
        SCOPE,
        cmds().createPlace({ name: 'Mill', position: { x: 2, y: 2 } }),
      );
      expect(places.listPlaces(WM, P).map((p) => p.id)).toEqual([created.id]);
      edit.undo(SCOPE);
      expect(places.listPlaces(WM, P)).toEqual([]);
      edit.redo(SCOPE);
      expect(places.listPlaces(WM, P).map((p) => p.id)).toEqual([created.id]);
      expect(places.getPlace(created.id, P).position).toEqual({ x: 2, y: 2 });
    });

    it('update → undo restores the previous values exactly', () => {
      const p = places.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        type: 'ROAD',
        position: { x: 1, y: 1 },
        description: 'old',
      });
      edit.commit(
        SCOPE,
        cmds().updatePlace(p.id, { name: 'B', position: { x: 9, y: 9 }, description: null }),
      );
      expect(places.getPlace(p.id, P)).toMatchObject({
        name: 'B',
        position: { x: 9, y: 9 },
        description: null,
      });
      edit.undo(SCOPE);
      expect(places.getPlace(p.id, P)).toMatchObject({
        name: 'A',
        type: 'ROAD',
        position: { x: 1, y: 1 },
        description: 'old',
      });
      edit.redo(SCOPE);
      expect(places.getPlace(p.id, P)).toMatchObject({
        name: 'B',
        position: { x: 9, y: 9 },
        description: null,
      });
    });

    it('delete → undo restores; redo deletes again', () => {
      const p = places.createPlace({ projectId: P, worldMapId: WM, name: 'A' });
      edit.commit(SCOPE, cmds().deletePlace(p.id));
      expect(places.listPlaces(WM, P)).toEqual([]);
      edit.undo(SCOPE);
      expect(places.listPlaces(WM, P).map((x) => x.id)).toEqual([p.id]);
      edit.redo(SCOPE);
      expect(places.listPlaces(WM, P)).toEqual([]);
    });

    it('location link + provenance travel together through undo', () => {
      db.prepare(
        `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES ('loc-1', 'proj-1', 'L', 'BUILDING', 'INDOOR')`,
      ).run();
      const p = places.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        locationId: 'loc-1',
        locationProvenance: 'COPIED',
      });
      edit.commit(SCOPE, cmds().updatePlace(p.id, { locationId: null }));
      expect(places.getPlace(p.id, P)).toMatchObject({
        locationId: null,
        locationProvenance: null,
      });
      edit.undo(SCOPE);
      expect(places.getPlace(p.id, P)).toMatchObject({
        locationId: 'loc-1',
        locationProvenance: 'COPIED',
      });
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. route / waypoint edits (stable ids)', () => {
    const wp = (x: number, y: number) => ({ position: { x, y } });

    it('create route → undo soft-deletes → redo restores same route and waypoint ids', () => {
      const r = edit.commit(
        SCOPE,
        cmds().createHandDrawnRoute({ name: 'R', waypoints: [wp(0, 0), wp(30, 40)] }),
      );
      const ids = r.waypoints.map((w) => w.id);
      edit.undo(SCOPE);
      expect(routes.listRoutes(WM, P)).toEqual([]);
      edit.redo(SCOPE);
      const back = routes.getRoute(r.route.id, P);
      expect(back.waypoints.map((w) => w.id)).toEqual(ids);
      expect(back.route.distanceMeters).toBe(50);
    });

    it('add waypoint → undo removes it, redo re-adds the SAME waypoint id', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0)],
      });
      const added = edit.commit(SCOPE, cmds().addWaypoint(r.route.id, wp(20, 0)));
      const newId = added.waypoints[2]!.id;
      edit.undo(SCOPE);
      expect(routes.getRoute(r.route.id, P).waypoints.map((w) => w.id)).toEqual(
        r.waypoints.map((w) => w.id),
      );
      expect(routes.getRoute(r.route.id, P).route.distanceMeters).toBe(10);
      edit.redo(SCOPE);
      const got = routes.getRoute(r.route.id, P);
      expect(got.waypoints.map((w) => w.id)).toEqual([...r.waypoints.map((w) => w.id), newId]);
      expect(got.route.distanceMeters).toBe(20);
    });

    it('insert in the middle, then undo restores order and sequences', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0), wp(20, 0)],
      });
      edit.commit(SCOPE, cmds().addWaypoint(r.route.id, wp(5, 5), 1));
      edit.undo(SCOPE);
      const got = routes.getRoute(r.route.id, P);
      expect(got.waypoints.map((w) => [w.id, w.sequence])).toEqual(
        r.waypoints.map((w) => [w.id, w.sequence]),
      );
    });

    it('move waypoint (update) → undo restores position and distance', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0)],
      });
      edit.commit(SCOPE, cmds().updateWaypoint(r.waypoints[1]!.id, { position: { x: 100, y: 0 } }));
      expect(routes.getRoute(r.route.id, P).route.distanceMeters).toBe(100);
      edit.undo(SCOPE);
      const got = routes.getRoute(r.route.id, P);
      expect(got.route.distanceMeters).toBe(10);
      expect(got.waypoints[1]!.position).toEqual({ x: 10, y: 0 });
      edit.redo(SCOPE);
      expect(routes.getRoute(r.route.id, P).route.distanceMeters).toBe(100);
    });

    it('remove waypoint → undo brings back the same id at the same place in the order', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0), wp(20, 0)],
      });
      const middle = r.waypoints[1]!;
      edit.commit(SCOPE, cmds().removeWaypoint(middle.id));
      expect(routes.getRoute(r.route.id, P).waypoints).toHaveLength(2);
      edit.undo(SCOPE);
      const got = routes.getRoute(r.route.id, P);
      expect(got.waypoints.map((w) => w.id)).toEqual(r.waypoints.map((w) => w.id));
      expect(got.waypoints[1]).toMatchObject({
        id: middle.id,
        sequence: 1,
        position: { x: 10, y: 0 },
      });
    });

    it('reorder → undo restores the original order', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0), wp(10, 10)],
      });
      const ids = r.waypoints.map((w) => w.id);
      edit.commit(SCOPE, cmds().reorderWaypoints(r.route.id, [ids[2]!, ids[0]!, ids[1]!]));
      expect(routes.getRoute(r.route.id, P).waypoints.map((w) => w.id)).toEqual([
        ids[2],
        ids[0],
        ids[1],
      ]);
      edit.undo(SCOPE);
      expect(routes.getRoute(r.route.id, P).waypoints.map((w) => w.id)).toEqual(ids);
    });

    it('route metadata edit and delete are undoable', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        transportMode: 'WALK',
        waypoints: [wp(0, 0), wp(10, 0)],
      });
      edit.commit(SCOPE, cmds().updateRoute(r.route.id, { name: 'Renamed', transportMode: 'CAR' }));
      expect(routes.getRoute(r.route.id, P).route).toMatchObject({
        name: 'Renamed',
        transportMode: 'CAR',
      });
      edit.undo(SCOPE);
      expect(routes.getRoute(r.route.id, P).route).toMatchObject({
        name: 'R',
        transportMode: 'WALK',
      });
      edit.commit(SCOPE, cmds().deleteRoute(r.route.id));
      expect(routes.listRoutes(WM, P)).toEqual([]);
      edit.undo(SCOPE);
      expect(routes.listRoutes(WM, P)).toHaveLength(1);
    });

    it('AUTO plan is undoable; replan and convert snapshot/restore the whole route', () => {
      const planned = edit.commit(
        SCOPE,
        cmds().planAutoRoute({ name: 'Auto', from: { x: 100, y: 500 }, to: { x: 900, y: 500 } }),
      );
      expect(planned.route.routeType).toBe('AUTO');
      const original = routes.getRoute(planned.route.id, P);

      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 450, minY: 0, maxX: 550, maxY: 800 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      edit.commit(SCOPE, cmds().replanAutoRoute(planned.route.id));
      const replanned = routes.getRoute(planned.route.id, P);
      expect(replanned.waypoints.length).toBeGreaterThan(2);
      edit.undo(SCOPE);
      const undone = routes.getRoute(planned.route.id, P);
      expect(undone.waypoints.map((w) => [w.id, w.position])).toEqual(
        original.waypoints.map((w) => [w.id, w.position]),
      );
      expect(undone.route.distanceMeters).toBe(original.route.distanceMeters);
      edit.redo(SCOPE);
      expect(routes.getRoute(planned.route.id, P).waypoints.map((w) => w.id)).toEqual(
        replanned.waypoints.map((w) => w.id),
      );

      edit.commit(SCOPE, cmds().convertToHandDrawn(planned.route.id));
      expect(routes.getRoute(planned.route.id, P).route.routeType).toBe('HAND_DRAWN');
      edit.undo(SCOPE);
      expect(routes.getRoute(planned.route.id, P).route.routeType).toBe('AUTO');
    });

    it('undo of a waypoint edit drops a place link whose place was since removed (no dangling FK)', () => {
      insertPlace(db, { id: 'pl', worldMapId: WM });
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [{ position: { x: 1, y: 1 }, placeId: 'pl' }, wp(2, 2), wp(3, 3)],
      });
      edit.commit(SCOPE, cmds().removeWaypoint(r.waypoints[1]!.id));
      places.deletePlace('pl', P); // soft delete: link no longer valid for restore
      edit.undo(SCOPE);
      expect(foreignKeyViolations(db)).toBe(0);
      expect(routes.getRoute(r.route.id, P).waypoints).toHaveLength(3);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. terrain region + passability edits', () => {
    beforeEach(() => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'reg-1',
            extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
            passability: 'RESTRICTED',
          },
        ],
      });
    });

    it('create region → undo hides it → redo restores the same id', () => {
      const r = edit.commit(
        SCOPE,
        cmds().createTerrainRegion({
          terrainId: 'terrain-1',
          name: 'New',
          type: 'ZONE',
          extent: { minX: 1, minY: 1, maxX: 5, maxY: 5 },
        }),
      );
      expect(terrain.getEditRegion(r.id, P)).not.toBeNull();
      edit.undo(SCOPE);
      expect(terrain.getEditRegion(r.id, P)).toBeNull();
      edit.redo(SCOPE);
      expect(terrain.getEditRegion(r.id, P)?.name).toBe('New');
    });

    it('update region extent → undo restores the previous extent', () => {
      edit.commit(
        SCOPE,
        cmds().updateTerrainRegion('reg-1', {
          extent: { minX: 20, minY: 20, maxX: 30, maxY: 30 },
          name: 'Moved',
        }),
      );
      expect(terrain.getEditRegion('reg-1', P)).toMatchObject({
        name: 'Moved',
        extent: { minX: 20, minY: 20, maxX: 30, maxY: 30 },
      });
      edit.undo(SCOPE);
      expect(terrain.getEditRegion('reg-1', P)).toMatchObject({
        name: 'reg-1',
        extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      });
    });

    it('set passability on an existing semantics row → undo restores it', () => {
      edit.commit(SCOPE, cmds().setRegionPassability('reg-1', 'IMPASSABLE'));
      expect(terrain.getRegionSemantics('reg-1', P)?.passability).toBe('IMPASSABLE');
      edit.undo(SCOPE);
      expect(terrain.getRegionSemantics('reg-1', P)?.passability).toBe('RESTRICTED');
      edit.redo(SCOPE);
      expect(terrain.getRegionSemantics('reg-1', P)?.passability).toBe('IMPASSABLE');
    });

    it('set passability on a region without semantics → undo removes the semantics row', () => {
      const created = terrain.createEditRegion({
        projectId: P,
        terrainId: 'terrain-1',
        name: 'Plain',
        type: 'ZONE',
      });
      expect(terrain.getRegionSemantics(created.id, P)).toBeNull();
      edit.commit(SCOPE, cmds().setRegionPassability(created.id, 'IMPASSABLE'));
      expect(terrain.getRegionSemantics(created.id, P)?.passability).toBe('IMPASSABLE');
      edit.undo(SCOPE);
      expect(terrain.getRegionSemantics(created.id, P)).toBeNull();
      edit.redo(SCOPE);
      expect(terrain.getRegionSemantics(created.id, P)?.passability).toBe('IMPASSABLE');
    });

    it('a passability edit changes what AUTO routing sees, and undo changes it back', () => {
      terrain.updateEditRegion('reg-1', P, {
        extent: { minX: 450, minY: 0, maxX: 550, maxY: 800 },
      });
      edit.commit(SCOPE, cmds().setRegionPassability('reg-1', 'IMPASSABLE'));
      const blocked = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'across',
        waypoints: [{ position: { x: 100, y: 500 } }, { position: { x: 900, y: 500 } }],
      });
      expect(blocked.passability.blocked.length).toBeGreaterThan(0);
      edit.undo(SCOPE);
      expect(routes.getPassabilityReport(blocked.route.id, P).blocked).toEqual([]);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. map settings', () => {
    it('settings edit → undo → redo', () => {
      edit.commit(SCOPE, cmds().updateWorldMapSettings({ name: 'Renamed', description: 'about' }));
      expect(maps.getWorldMap(WM, P)).toMatchObject({ name: 'Renamed', description: 'about' });
      edit.undo(SCOPE);
      expect(maps.getWorldMap(WM, P)).toMatchObject({ name: 'Map wm-1', description: null });
      edit.redo(SCOPE);
      expect(maps.getWorldMap(WM, P).name).toBe('Renamed');
    });

    it('scale edit is undoable', () => {
      edit.commit(
        SCOPE,
        cmds().updateWorldMapSettings({ scale: { metersPerUnit: 2, unit: 'METER', label: '2m' } }),
      );
      expect(maps.getWorldMap(WM, P).scale).toEqual({
        metersPerUnit: 2,
        unit: 'METER',
        label: '2m',
      });
      edit.undo(SCOPE);
      expect(maps.getWorldMap(WM, P).scale).toBeNull();
    });

    it('an invalid scale fails to commit: nothing changes, no undo entry', () => {
      const before = worldState();
      expect(
        code(() =>
          edit.commit(
            SCOPE,
            cmds().updateWorldMapSettings({
              scale: { metersPerUnit: -3, unit: 'METER', label: null },
            }),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_SCALE_INVALID);
      expect(worldState()).toEqual(before);
      expect(edit.state(SCOPE)).toMatchObject({ canUndo: false, undoDepth: 0 });
      expect(edit.state(SCOPE).autosave.status).toBe('FAILED');
    });
  });

  // ---- G -------------------------------------------------------------------

  describe('G. failed commits record nothing', () => {
    it('invalid place edit: DB unchanged, no undo entry, redo branch preserved', () => {
      const keep = edit.commit(SCOPE, cmds().createPlace({ name: 'Keep' }));
      edit.undo(SCOPE);
      expect(edit.state(SCOPE).canRedo).toBe(true);
      const before = worldState();
      expect(
        code(() =>
          edit.commit(SCOPE, cmds().createPlace({ name: 'Far', position: { x: 99999, y: 0 } })),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID);
      expect(worldState()).toEqual(before);
      expect(edit.state(SCOPE)).toMatchObject({ undoDepth: 0, redoDepth: 1 });
      expect(keep.name).toBe('Keep');
    });

    it('a failing route structure edit leaves the route exactly as it was', () => {
      const r = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 5, y: 5 } }],
      });
      const before = worldState();
      expect(code(() => edit.commit(SCOPE, cmds().removeWaypoint(r.waypoints[0]!.id)))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
      );
      expect(worldState()).toEqual(before);
      expect(edit.state(SCOPE).undoDepth).toBe(0);
    });

    it('editing a place that no longer exists fails cleanly', () => {
      expect(code(() => edit.commit(SCOPE, cmds().updatePlace('ghost', { name: 'x' })))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND,
      );
      expect(edit.state(SCOPE).undoDepth).toBe(0);
    });

    it('an undo that cannot be applied leaves state and stacks intact, and can be retried', () => {
      const created = edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      // Break undo: someone else already deleted the place.
      places.deletePlace(created.id, P);
      expect(code(() => edit.undo(SCOPE))).toBe(WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED);
      expect(edit.state(SCOPE)).toMatchObject({ undoDepth: 1, redoDepth: 0 });
      expect(edit.state(SCOPE).autosave.status).toBe('FAILED');
      places.restorePlace(created.id, P);
      expect(edit.undo(SCOPE)).toBe(true);
      expect(edit.state(SCOPE).autosave.status).toBe('SAVED');
    });
  });

  // ---- H -------------------------------------------------------------------

  describe('H. multi-step undo and divergent edits', () => {
    it('undoing everything restores the exact initial world; redoing everything restores the final one', () => {
      const initial = worldState();
      const p = edit.commit(SCOPE, cmds().createPlace({ name: 'A', position: { x: 1, y: 1 } }));
      edit.commit(SCOPE, cmds().updatePlace(p.id, { position: { x: 2, y: 2 } }));
      const r = edit.commit(
        SCOPE,
        cmds().createHandDrawnRoute({
          name: 'R',
          waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 10, y: 0 } }],
        }),
      );
      edit.commit(SCOPE, cmds().addWaypoint(r.route.id, { position: { x: 20, y: 0 } }));
      edit.commit(SCOPE, cmds().updateWorldMapSettings({ name: 'Final' }));
      const final = worldState();
      expect(edit.state(SCOPE).undoDepth).toBe(5);

      while (edit.undo(SCOPE)) {
        /* drain */
      }
      // Soft-deleted rows differ by deleted_at only; compare the ACTIVE world.
      const active = (s: any) => ({
        places: s.places.filter((x: any) => x.deleted_at === null),
        routes: s.routes.filter((x: any) => x.deleted_at === null),
        waypoints: s.waypoints.filter(
          (w: any) => (s.routes.find((x: any) => x.id === w.route_id)?.deleted_at ?? null) === null,
        ),
        maps: s.maps,
      });
      expect(active(worldState())).toEqual(active(initial));

      while (edit.redo(SCOPE)) {
        /* drain */
      }
      expect(worldState()).toEqual(final);
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('a divergent edit after undo discards the redo branch', () => {
      edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      edit.commit(SCOPE, cmds().createPlace({ name: 'B' }));
      edit.undo(SCOPE);
      edit.commit(SCOPE, cmds().createPlace({ name: 'C' }));
      expect(edit.state(SCOPE)).toMatchObject({ canRedo: false, redoDepth: 0 });
      expect(edit.redo(SCOPE)).toBe(false);
      expect(
        places
          .listPlaces(WM, P)
          .map((x) => x.name)
          .sort(),
      ).toEqual(['A', 'C']);
    });
  });

  // ---- I -------------------------------------------------------------------

  describe('I. isolation', () => {
    it('a session for another project’s map cannot be opened', () => {
      expect(code(() => edit.session({ projectId: P, worldMapId: 'wm-p2' }))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
      expect(code(() => edit.commands({ projectId: P, worldMapId: 'nope' }))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
    });

    it('commands cannot touch a place that belongs to another map', () => {
      const other = places.createPlace({ projectId: P, worldMapId: WM2, name: 'Elsewhere' });
      expect(code(() => edit.commit(SCOPE, cmds().updatePlace(other.id, { name: 'x' })))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
      );
      expect(code(() => edit.commit(SCOPE, cmds().deletePlace(other.id)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
      );
      expect(places.getPlace(other.id, P).name).toBe('Elsewhere');
      expect(edit.state(SCOPE).undoDepth).toBe(0);
    });

    it('commands cannot touch a route, waypoint, terrain region or terrain of another map', () => {
      const route = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM2,
        name: 'R2',
        waypoints: [
          { position: { x: 1, y: 1 } },
          { position: { x: 2, y: 2 } },
          { position: { x: 3, y: 3 } },
        ],
      });
      insertTerrainWithRegions(db, {
        worldMapId: WM2,
        terrainId: 'terrain-2',
        regions: [{ id: 'reg-2', extent: null, passability: null }],
      });
      const attempts = [
        cmds().updateRoute(route.route.id, { name: 'x' }),
        cmds().deleteRoute(route.route.id),
        cmds().addWaypoint(route.route.id, { position: { x: 5, y: 5 } }),
        cmds().removeWaypoint(route.waypoints[0]!.id),
        cmds().updateWaypoint(route.waypoints[0]!.id, { name: 'x' }),
        cmds().reorderWaypoints(
          route.route.id,
          route.waypoints.map((w) => w.id),
        ),
        cmds().updateTerrainRegion('reg-2', { name: 'x' }),
        cmds().setRegionPassability('reg-2', 'IMPASSABLE'),
        cmds().createTerrainRegion({ terrainId: 'terrain-2', name: 'x', type: 'ZONE' }),
      ];
      for (const cmd of attempts) {
        expect(code(() => edit.commit(SCOPE, cmd))).toBe(
          WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
        );
      }
      expect(routes.getRoute(route.route.id, P).route.name).toBe('R2');
      expect(edit.state(SCOPE).undoDepth).toBe(0);
    });

    it('commands cannot touch another project’s entities', () => {
      const foreign = insertPlace(db, { id: 'pl-p2', projectId: P2, worldMapId: 'wm-p2' });
      expect(code(() => edit.commit(SCOPE, cmds().updatePlace(foreign, { name: 'x' })))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      expect(places.getPlace(foreign, P2).name).toBe('Place pl-p2');
    });

    it('a command built for map B cannot be committed into map A’s session', () => {
      const foreignCommand = cmds({ projectId: P, worldMapId: WM2 }).createPlace({ name: 'x' });
      expect(code(() => edit.session(SCOPE).commit(foreignCommand))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
      );
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_place').get() as any).c).toBe(0);
    });

    it('undo history is per map: undoing in map A never reverts map B', () => {
      const scopeB: MapEditScope = { projectId: P, worldMapId: WM2 };
      edit.commit(SCOPE, cmds().createPlace({ name: 'in A' }));
      edit.commit(scopeB, cmds(scopeB).createPlace({ name: 'in B' }));
      expect(edit.undo(SCOPE)).toBe(true);
      expect(edit.undo(SCOPE)).toBe(false);
      expect(places.listPlaces(WM, P)).toEqual([]);
      expect(places.listPlaces(WM2, P).map((p) => p.name)).toEqual(['in B']);
      expect(edit.state(scopeB).canUndo).toBe(true);
    });

    it('undo history is per project: two projects never share a stack', () => {
      insertWorldMap(db, { id: 'wm-shared-name', projectId: P2, extent: BIG });
      const scopeP2: MapEditScope = { projectId: P2, worldMapId: 'wm-shared-name' };
      edit.commit(SCOPE, cmds().createPlace({ name: 'P1 place' }));
      expect(edit.state(scopeP2).canUndo).toBe(false);
      expect(edit.undo(scopeP2)).toBe(false);
      expect(places.listPlaces(WM, P)).toHaveLength(1);
    });
  });

  // ---- J -------------------------------------------------------------------

  describe('J. session lifecycle', () => {
    it('reset clears undo/redo/preview but rolls nothing back', () => {
      edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      edit.beginPreview(SCOPE, { kind: 'PLACE_UPDATE', targetId: null, payload: 1 });
      edit.reset(SCOPE);
      expect(edit.state(SCOPE)).toMatchObject({
        canUndo: false,
        preview: null,
        autosave: { status: 'IDLE', revision: 0 },
      });
      expect(edit.undo(SCOPE)).toBe(false);
      expect(places.listPlaces(WM, P)).toHaveLength(1);
    });

    it('resetProject drops every session of a project', () => {
      edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      const scopeB: MapEditScope = { projectId: P, worldMapId: WM2 };
      edit.commit(scopeB, cmds(scopeB).createPlace({ name: 'B' }));
      expect(edit.resetProject(P)).toBe(2);
      expect(edit.state(SCOPE).canUndo).toBe(false);
      expect(edit.state(scopeB).canUndo).toBe(false);
    });

    it('the undo depth guard bounds memory; older edits stay applied but cannot be undone', () => {
      const bounded = new MapEditService(
        db as any,
        new MapEditSessionRegistry({ maxUndoDepth: 2 }),
      );
      for (const name of ['A', 'B', 'C']) {
        bounded.commit(SCOPE, bounded.commands(SCOPE).createPlace({ name }));
      }
      expect(bounded.state(SCOPE)).toMatchObject({ undoDepth: 2, droppedUndoCount: 1 });
      while (bounded.undo(SCOPE)) {
        /* drain */
      }
      expect(places.listPlaces(WM, P).map((p) => p.name)).toEqual(['A']);
    });
  });

  // ---- K -------------------------------------------------------------------

  describe('K. no version history', () => {
    it('the schema has no map/route version-history, undo or redo tables', () => {
      const tables = (
        db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]
      ).map((t) => String(t.name));
      expect(
        tables.filter((t) =>
          /map.*(version|history)|route.*(version|history)|undo|redo|edit_session|autosave/i.test(
            t,
          ),
        ),
      ).toEqual([]);
      expect(tables).not.toContain('t_map_version_history');
      expect(tables).not.toContain('t_route_version_history');
    });

    it('editing creates no rows beyond the edited entities', () => {
      const counts = () =>
        (
          db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%'")
            .all() as any[]
        )
          .map((t) => t.name as string)
          .filter((n) => !['t_place', 't_route', 't_waypoint'].includes(n))
          .map((n) => [n, (db.prepare(`SELECT COUNT(*) AS c FROM ${n}`).get() as any).c]);
      const before = counts();
      const p = edit.commit(SCOPE, cmds().createPlace({ name: 'A' }));
      edit.commit(SCOPE, cmds().updatePlace(p.id, { name: 'B' }));
      edit.undo(SCOPE);
      edit.redo(SCOPE);
      expect(counts()).toEqual(before);
    });
  });
});

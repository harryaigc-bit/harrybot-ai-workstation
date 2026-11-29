/**
 * M08-B11 Route / Waypoint Service Tests (real production migrations)
 *
 * A. HAND_DRAWN create: stable ids, order, distance, defaults
 * B. Input validation and extent/place guards
 * C. Project isolation / cross-project rejection
 * D. Waypoint editing: add / update / remove / reorder, id stability, distance truth
 * E. AUTO planning against terrain passability truth
 * F. HAND_DRAWN passability: warnings vs enforcement, waypoints never altered
 * G. Soft delete / restore
 * H. Atomicity (rollback) and foreign-key integrity
 * I. Place relations
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { routeDistanceMeters } from '@hairuibo/world-map-core';
import { RouteService } from './route-service';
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
const WM = 'wm-1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError but nothing was thrown');
}

const wp = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
  position: { x, y },
  ...extra,
});

describe('M08-B11 RouteService', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let svc: RouteService;

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertWorldMap(db, { id: WM, projectId: P });
    svc = new RouteService(db as any);
  });

  // ---- A -------------------------------------------------------------------

  describe('A. HAND_DRAWN create', () => {
    it('creates a route with stable UUID ids, explicit order and derived distance', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: '  Trade road  ',
        waypoints: [wp(0, 0), wp(30, 40), wp(30, 100)],
      });
      expect(r.route.id).toMatch(UUID_RE);
      expect(r.route.name).toBe('Trade road');
      expect(r.route.routeType).toBe('HAND_DRAWN');
      expect(r.route.transportMode).toBe('WALK');
      expect(r.route.planning).toBeNull();
      expect(r.route.distanceMeters).toBe(110);
      expect(r.waypoints.map((w) => w.sequence)).toEqual([0, 1, 2]);
      expect(r.waypoints.map((w) => w.position)).toEqual([
        { x: 0, y: 0 },
        { x: 30, y: 40 },
        { x: 30, y: 100 },
      ]);
      for (const w of r.waypoints) expect(w.id).toMatch(UUID_RE);
      expect(new Set(r.waypoints.map((w) => w.id)).size).toBe(3);
    });

    it('preserves waypoint order exactly as given (no sorting by coordinates)', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Zigzag',
        waypoints: [wp(90, 90), wp(10, 10), wp(50, 50)],
      });
      expect(r.waypoints.map((w) => w.position.x)).toEqual([90, 10, 50]);
    });

    it('round-trips through getRoute with the same ids and order', () => {
      const created = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        transportMode: 'HORSE',
        waypoints: [wp(1, 1, { name: 'A' }), wp(2, 2, { name: 'B', metadata: '{"k":1}' })],
      });
      const got = svc.getRoute(created.route.id, P);
      expect(got.route.transportMode).toBe('HORSE');
      expect(got.waypoints.map((w) => w.id)).toEqual(created.waypoints.map((w) => w.id));
      expect(got.waypoints.map((w) => w.name)).toEqual(['A', 'B']);
      expect(got.waypoints[1]!.metadata).toBe('{"k":1}');
    });

    it('accepts every built-in transport mode including CUSTOM', () => {
      for (const mode of ['WALK', 'HORSE', 'CAR', 'TRAIN', 'FLIGHT', 'SHIP', 'CUSTOM'] as const) {
        const r = svc.createHandDrawnRoute({
          projectId: P,
          worldMapId: WM,
          name: mode,
          transportMode: mode,
          waypoints: [wp(1, 1), wp(2, 2)],
        });
        expect(r.route.transportMode).toBe(mode);
      }
    });

    it('ignores z for distance and preserves it in the stored position', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Hill',
        waypoints: [{ position: { x: 0, y: 0, z: 0 } }, { position: { x: 3, y: 4, z: 500 } }],
      });
      expect(r.route.distanceMeters).toBe(5);
      expect(r.waypoints[1]!.position).toEqual({ x: 3, y: 4, z: 500 });
    });

    it('lists routes of a map in deterministic order', () => {
      const a = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'B',
        sortOrder: 2,
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      const b = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        sortOrder: 1,
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      expect(svc.listRoutes(WM, P).map((r) => r.id)).toEqual([b.route.id, a.route.id]);
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. validation and guards', () => {
    const base = { projectId: P, worldMapId: WM, name: 'R' };

    it('rejects fewer than 2 waypoints', () => {
      expect(code(() => svc.createHandDrawnRoute({ ...base, waypoints: [wp(1, 1)] }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
      );
    });

    it('rejects non-finite / missing coordinates', () => {
      expect(
        code(() => svc.createHandDrawnRoute({ ...base, waypoints: [wp(Number.NaN, 1), wp(2, 2)] })),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID);
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            waypoints: [{ position: { x: 1 } } as any, wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID);
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            waypoints: [wp(Number.POSITIVE_INFINITY, 1), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID);
    });

    it('rejects an empty name and an unknown transport mode', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({ ...base, name: '  ', waypoints: [wp(1, 1), wp(2, 2)] }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_INVALID);
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            transportMode: 'TELEPORT' as any,
            waypoints: [wp(1, 1), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_INVALID);
    });

    it('rejects waypoints outside the world map extent', () => {
      expect(
        code(() => svc.createHandDrawnRoute({ ...base, waypoints: [wp(1, 1), wp(101, 5)] })),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_OUT_OF_EXTENT);
      expect(() =>
        svc.createHandDrawnRoute({ ...base, waypoints: [wp(0, 0), wp(100, 100)] }),
      ).not.toThrow();
    });

    it('accepts any coordinate when the map has no extent', () => {
      insertWorldMap(db, { id: 'wm-free', projectId: P, extent: null });
      expect(() =>
        svc.createHandDrawnRoute({
          projectId: P,
          worldMapId: 'wm-free',
          name: 'free',
          waypoints: [wp(-5000, 9000), wp(5000, -9000)],
        }),
      ).not.toThrow();
    });

    it('rejects an unknown world map', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            worldMapId: 'nope',
            waypoints: [wp(1, 1), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND);
    });

    it('rejects a waypoint place that does not exist / is on another map', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            waypoints: [wp(1, 1, { placeId: 'ghost' }), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH);
      insertWorldMap(db, { id: 'wm-2', projectId: P });
      insertPlace(db, { id: 'place-other-map', worldMapId: 'wm-2' });
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            ...base,
            waypoints: [wp(1, 1, { placeId: 'place-other-map' }), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH);
    });

    it('rejects too many waypoints', () => {
      const many = Array.from({ length: 5001 }, (_, i) => wp(i % 100, 1));
      expect(code(() => svc.createHandDrawnRoute({ ...base, waypoints: many }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
      );
    });

    it('updateRoute validates fields and requires at least one', () => {
      const r = svc.createHandDrawnRoute({ ...base, waypoints: [wp(1, 1), wp(2, 2)] });
      expect(code(() => svc.updateRoute(r.route.id, P, {}))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
      );
      expect(code(() => svc.updateRoute(r.route.id, P, { name: '' }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
      );
      expect(code(() => svc.updateRoute(r.route.id, P, { transportMode: 'X' as any }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
      );
      const updated = svc.updateRoute(r.route.id, P, {
        name: ' Renamed ',
        transportMode: 'CAR',
        description: 'd',
        metadata: '{}',
        sortOrder: 4,
      });
      expect(updated).toMatchObject({
        name: 'Renamed',
        transportMode: 'CAR',
        description: 'd',
        metadata: '{}',
        sortOrder: 4,
      });
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. project isolation', () => {
    const P2 = 'proj-2';
    beforeEach(() => {
      insertProject(db, P2);
      insertWorldMap(db, { id: 'wm-p2', projectId: P2 });
      insertPlace(db, { id: 'place-p2', projectId: P2, worldMapId: 'wm-p2' });
    });

    it('cannot create a route on another project’s world map', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            projectId: P,
            worldMapId: 'wm-p2',
            name: 'x',
            waypoints: [wp(1, 1), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH);
    });

    it('cannot read / edit / delete another project’s route', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'mine',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      const wpId = r.waypoints[0]!.id;
      expect(code(() => svc.getRoute(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.updateRoute(r.route.id, P2, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.deleteRoute(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.updateWaypoint(wpId, P2, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.WAYPOINT_SCOPE_MISMATCH,
      );
      expect(code(() => svc.removeWaypoint(wpId, P2))).toBe(
        WORLD_MAP_ERROR_CODES.WAYPOINT_SCOPE_MISMATCH,
      );
      expect(code(() => svc.getPassabilityReport(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.restoreRoute(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      // nothing changed
      expect(svc.getRoute(r.route.id, P).route.name).toBe('mine');
    });

    it('cannot reference another project’s place from a waypoint', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            waypoints: [wp(1, 1, { placeId: 'place-p2' }), wp(2, 2)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_SCOPE_MISMATCH);
    });

    it('lists only the project’s own routes; foreign map listing is rejected', () => {
      svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'a',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      svc.createHandDrawnRoute({
        projectId: P2,
        worldMapId: 'wm-p2',
        name: 'b',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      expect(svc.listRoutes(WM, P).map((r) => r.name)).toEqual(['a']);
      expect(svc.listRoutes('wm-p2', P2).map((r) => r.name)).toEqual(['b']);
      expect(code(() => svc.listRoutes('wm-p2', P))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
    });

    it('unknown ids are NOT_FOUND, not a mismatch', () => {
      expect(code(() => svc.getRoute('missing', P))).toBe(WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND);
      expect(code(() => svc.updateWaypoint('missing', P, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.WAYPOINT_NOT_FOUND,
      );
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. waypoint editing', () => {
    let routeId: string;
    let ids: string[];

    beforeEach(() => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0), wp(10, 10)],
      });
      routeId = r.route.id;
      ids = r.waypoints.map((w) => w.id);
    });

    function expectDistanceTruth() {
      const got = svc.getRoute(routeId, P);
      expect(got.route.distanceMeters).toBeCloseTo(
        routeDistanceMeters(got.waypoints.map((w) => w.position)),
        9,
      );
      expect(got.waypoints.map((w) => w.sequence)).toEqual(got.waypoints.map((_, i) => i));
      return got;
    }

    it('appends a waypoint, keeping existing ids and recomputing distance', () => {
      const r = svc.addWaypoint(routeId, P, wp(20, 10));
      expect(r.waypoints.map((w) => w.id).slice(0, 3)).toEqual(ids);
      expect(r.waypoints).toHaveLength(4);
      expect(r.route.distanceMeters).toBe(30);
      expectDistanceTruth();
    });

    it('inserts in the middle and renumbers contiguously without changing other ids', () => {
      const r = svc.addWaypoint(routeId, P, wp(5, 5), 1);
      expect(r.waypoints[1]!.position).toEqual({ x: 5, y: 5 });
      expect(r.waypoints.map((w) => w.id)).toEqual([ids[0], r.waypoints[1]!.id, ids[1], ids[2]]);
      expectDistanceTruth();
    });

    it('inserts at the very front', () => {
      const r = svc.addWaypoint(routeId, P, wp(1, 1), 0);
      expect(r.waypoints[0]!.position).toEqual({ x: 1, y: 1 });
      expect(r.waypoints.slice(1).map((w) => w.id)).toEqual(ids);
      expectDistanceTruth();
    });

    it('rejects an out-of-range insert position', () => {
      for (const at of [-1, 4, 1.5]) {
        expect(code(() => svc.addWaypoint(routeId, P, wp(5, 5), at))).toBe(
          WORLD_MAP_ERROR_CODES.WAYPOINT_ORDER_INVALID,
        );
      }
      expect(svc.getRoute(routeId, P).waypoints).toHaveLength(3);
    });

    it('updating a waypoint keeps its id and sequence and recomputes distance', () => {
      const r = svc.updateWaypoint(ids[2]!, P, { position: { x: 10, y: 40 }, name: 'Gate' });
      expect(r.waypoints[2]!.id).toBe(ids[2]);
      expect(r.waypoints[2]!.sequence).toBe(2);
      expect(r.waypoints[2]!.name).toBe('Gate');
      expect(r.route.distanceMeters).toBe(50);
      expectDistanceTruth();
    });

    it('update validates input and extent', () => {
      expect(code(() => svc.updateWaypoint(ids[0]!, P, {}))).toBe(
        WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID,
      );
      expect(
        code(() => svc.updateWaypoint(ids[0]!, P, { position: { x: Number.NaN, y: 1 } })),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID);
      expect(code(() => svc.updateWaypoint(ids[0]!, P, { position: { x: 500, y: 1 } }))).toBe(
        WORLD_MAP_ERROR_CODES.WAYPOINT_OUT_OF_EXTENT,
      );
    });

    it('removes a waypoint, keeps other ids, renumbers, recomputes', () => {
      const r = svc.removeWaypoint(ids[1]!, P);
      expect(r.waypoints.map((w) => w.id)).toEqual([ids[0], ids[2]]);
      expect(r.route.distanceMeters).toBeCloseTo(Math.hypot(10, 10), 9);
      expectDistanceTruth();
    });

    it('refuses to drop below two waypoints and leaves the route intact', () => {
      svc.removeWaypoint(ids[1]!, P);
      expect(code(() => svc.removeWaypoint(ids[0]!, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
      );
      expect(svc.getRoute(routeId, P).waypoints).toHaveLength(2);
    });

    it('reorders waypoints, keeps ids, recomputes distance', () => {
      const r = svc.reorderWaypoints(routeId, P, [ids[2]!, ids[0]!, ids[1]!]);
      expect(r.waypoints.map((w) => w.id)).toEqual([ids[2], ids[0], ids[1]]);
      expect(r.route.distanceMeters).toBeCloseTo(Math.hypot(10, 10) + 10, 9);
      expectDistanceTruth();
    });

    it('rejects reorders that are not an exact permutation', () => {
      const bad: string[][] = [
        [ids[0]!, ids[1]!],
        [ids[0]!, ids[1]!, ids[1]!],
        [ids[0]!, ids[1]!, 'unknown'],
        [ids[0]!, ids[1]!, ids[2]!, ids[0]!],
      ];
      for (const order of bad) {
        expect(code(() => svc.reorderWaypoints(routeId, P, order))).toBe(
          WORLD_MAP_ERROR_CODES.WAYPOINT_ORDER_INVALID,
        );
      }
      expect(svc.getRoute(routeId, P).waypoints.map((w) => w.id)).toEqual(ids);
    });

    it('waypoint ids are never reused or derived from position', () => {
      const r = svc.updateWaypoint(ids[0]!, P, { position: { x: 99, y: 99 } });
      expect(r.waypoints[0]!.id).toBe(ids[0]);
      const added = svc.addWaypoint(routeId, P, wp(99, 99));
      const all = added.waypoints.map((w) => w.id);
      expect(new Set(all).size).toBe(all.length);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. AUTO routes honour terrain passability truth', () => {
    it('open map → direct two-point route with planning provenance', () => {
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Direct',
        from: { x: 10, y: 10 },
        to: { x: 90, y: 10 },
      });
      expect(r.route.routeType).toBe('AUTO');
      expect(r.route.distanceMeters).toBe(80);
      expect(r.route.planning).toEqual({
        algorithm: 'GRID_ASTAR_V1',
        cellSizeMeters: 0,
        restrictedRegionIds: [],
      });
      expect(r.waypoints).toHaveLength(2);
      expect(r.passability.blocked).toEqual([]);
    });

    it('detours around an IMPASSABLE terrain region', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 80 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Detour',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      expect(r.waypoints.length).toBeGreaterThan(2);
      expect(r.route.distanceMeters).toBeGreaterThan(80);
      expect(r.passability.blocked).toEqual([]);
      expect(svc.getPassabilityReport(r.route.id, P).blocked).toEqual([]);
      expect(Math.max(...r.waypoints.map((w) => w.position.y))).toBeGreaterThanOrEqual(80);
    });

    it('fails with ROUTE_UNREACHABLE and writes nothing when sealed off', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'l',
            extent: { minX: 80, minY: 40, maxX: 82, maxY: 60 },
            passability: 'IMPASSABLE',
          },
          {
            id: 'r',
            extent: { minX: 98, minY: 40, maxX: 100, maxY: 60 },
            passability: 'IMPASSABLE',
          },
          {
            id: 't',
            extent: { minX: 80, minY: 58, maxX: 100, maxY: 60 },
            passability: 'IMPASSABLE',
          },
          {
            id: 'b',
            extent: { minX: 80, minY: 40, maxX: 100, maxY: 42 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'Sealed',
            from: { x: 10, y: 50 },
            to: { x: 90, y: 50 },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_UNREACHABLE);
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_route').get() as any).c).toBe(0);
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_waypoint').get() as any).c).toBe(0);
    });

    it('an endpoint inside an IMPASSABLE region is ROUTE_UNREACHABLE', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'lake',
            extent: { minX: 40, minY: 40, maxX: 60, maxY: 60 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            from: { x: 50, y: 50 },
            to: { x: 90, y: 90 },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_UNREACHABLE);
    });

    it('endpoint outside the extent → WAYPOINT_OUT_OF_EXTENT', () => {
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            from: { x: -5, y: 1 },
            to: { x: 5, y: 1 },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_OUT_OF_EXTENT);
    });

    it('a RESTRICTED-only crossing is allowed and recorded', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'pass',
            extent: { minX: 40, minY: 0, maxX: 60, maxY: 100 },
            passability: 'RESTRICTED',
          },
        ],
      });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Permit',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      expect(r.route.planning!.restrictedRegionIds).toEqual(['pass']);
      expect(r.passability.restricted.map((i) => i.regionId)).toEqual(['pass']);
      expect(r.passability.blocked).toEqual([]);
    });

    it('terrain that is not NORMALIZED does not constrain routes', () => {
      insertTerrainWithRegions(db, {
        status: 'PENDING',
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 100 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'x',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      expect(r.waypoints).toHaveLength(2);
    });

    it('soft-deleted terrain regions do not constrain routes', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'gone',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 100 },
            passability: 'IMPASSABLE',
            deletedAt: '2026-02-01T00:00:00Z',
          },
        ],
      });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'x',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      expect(r.waypoints).toHaveLength(2);
    });

    it('plans between Places and links the end waypoints to them', () => {
      insertPlace(db, { id: 'pa', position: { x: 10, y: 10 } });
      insertPlace(db, { id: 'pb', position: { x: 90, y: 90 } });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'A to B',
        fromPlaceId: 'pa',
        toPlaceId: 'pb',
      });
      expect(r.waypoints[0]!.placeId).toBe('pa');
      expect(r.waypoints[r.waypoints.length - 1]!.placeId).toBe('pb');
      expect(r.waypoints[0]!.position).toEqual({ x: 10, y: 10 });
    });

    it('a Place without a position cannot be a route endpoint', () => {
      insertPlace(db, { id: 'nowhere', position: null });
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            fromPlaceId: 'nowhere',
            to: { x: 5, y: 5 },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH);
    });

    it('requires exactly one of position / place per endpoint', () => {
      insertPlace(db, { id: 'pa' });
      expect(
        code(() =>
          svc.planAutoRoute({ projectId: P, worldMapId: WM, name: 'x', to: { x: 5, y: 5 } } as any),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_INVALID);
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            from: { x: 1, y: 1 },
            fromPlaceId: 'pa',
            to: { x: 5, y: 5 },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_INVALID);
    });

    it('refuses a grid beyond the resource guard with ROUTE_PLAN_FAILED', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 80 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      expect(
        code(() =>
          svc.planAutoRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            from: { x: 10, y: 50 },
            to: { x: 90, y: 50 },
            cellSizeMeters: 0.01,
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_PLAN_FAILED);
    });

    it('AUTO waypoints cannot be edited; convertToHandDrawn unlocks editing', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 80 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      const first = r.waypoints[0]!.id;
      for (const op of [
        () => svc.addWaypoint(r.route.id, P, wp(5, 5)),
        () => svc.updateWaypoint(first, P, { name: 'x' }),
        () => svc.removeWaypoint(first, P),
        () =>
          svc.reorderWaypoints(
            r.route.id,
            P,
            r.waypoints.map((w) => w.id),
          ),
      ]) {
        expect(code(op)).toBe(WORLD_MAP_ERROR_CODES.ROUTE_OPERATION_NOT_ALLOWED);
      }
      const converted = svc.convertToHandDrawn(r.route.id, P);
      expect(converted.route.routeType).toBe('HAND_DRAWN');
      expect(converted.route.planning).toBeNull();
      expect(converted.waypoints.map((w) => w.id)).toEqual(r.waypoints.map((w) => w.id));
      expect(() => svc.updateWaypoint(first, P, { name: 'now editable' })).not.toThrow();
    });

    it('replanAutoRoute follows later terrain edits and keeps the route id', () => {
      const r = svc.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      });
      expect(r.waypoints).toHaveLength(2);
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 80 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      // stale: straight line now crosses the new wall
      expect(svc.getPassabilityReport(r.route.id, P).blocked.length).toBeGreaterThan(0);
      const re = svc.replanAutoRoute(r.route.id, P);
      expect(re.route.id).toBe(r.route.id);
      expect(re.waypoints.length).toBeGreaterThan(2);
      expect(re.passability.blocked).toEqual([]);
      expect(re.waypoints[0]!.position).toEqual({ x: 10, y: 50 });
      expect(re.waypoints[re.waypoints.length - 1]!.position).toEqual({ x: 90, y: 50 });
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_waypoint').get() as any).c).toBe(
        re.waypoints.length,
      );
    });

    it('replan on a HAND_DRAWN route is refused', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'H',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      expect(code(() => svc.replanAutoRoute(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_OPERATION_NOT_ALLOWED,
      );
    });

    it('AUTO planning is deterministic', () => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'wall',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 80 },
            passability: 'IMPASSABLE',
          },
        ],
      });
      const input = {
        projectId: P,
        worldMapId: WM,
        name: 'A',
        from: { x: 10, y: 50 },
        to: { x: 90, y: 50 },
      };
      const a = svc.planAutoRoute(input);
      const b = svc.planAutoRoute(input);
      expect(a.waypoints.map((w) => w.position)).toEqual(b.waypoints.map((w) => w.position));
      expect(a.route.distanceMeters).toBe(b.route.distanceMeters);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. HAND_DRAWN passability: warnings vs enforcement', () => {
    beforeEach(() => {
      insertTerrainWithRegions(db, {
        regions: [
          {
            id: 'river',
            extent: { minX: 45, minY: 0, maxX: 55, maxY: 100 },
            passability: 'IMPASSABLE',
          },
          {
            id: 'permit',
            extent: { minX: 70, minY: 0, maxX: 80, maxY: 100 },
            passability: 'RESTRICTED',
          },
        ],
      });
    });

    it('by default crossings are reported and the user’s waypoints are NOT altered', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'Over the river',
        waypoints: [wp(10, 50), wp(90, 50)],
      });
      expect(r.waypoints).toHaveLength(2);
      expect(r.waypoints.map((w) => w.position)).toEqual([
        { x: 10, y: 50 },
        { x: 90, y: 50 },
      ]);
      expect(r.passability.blocked.map((i) => i.regionId)).toEqual(['river']);
      expect(r.passability.restricted.map((i) => i.regionId)).toEqual(['permit']);
      expect(r.passability.blocked[0]).toMatchObject({
        segmentIndex: 0,
        fromWaypointId: r.waypoints[0]!.id,
        toWaypointId: r.waypoints[1]!.id,
        passability: 'IMPASSABLE',
        terrainId: 'terrain-1',
      });
    });

    it('enforcePassability rejects an IMPASSABLE crossing and persists nothing', () => {
      expect(
        code(() =>
          svc.createHandDrawnRoute({
            projectId: P,
            worldMapId: WM,
            name: 'x',
            enforcePassability: true,
            waypoints: [wp(10, 50), wp(90, 50)],
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.ROUTE_PASSABILITY_BLOCKED);
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_route').get() as any).c).toBe(0);
    });

    it('enforcePassability still allows RESTRICTED crossings (not "clearly impassable")', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'ok',
        enforcePassability: true,
        waypoints: [wp(60, 50), wp(90, 50)],
      });
      expect(r.passability.blocked).toEqual([]);
      expect(r.passability.restricted).toHaveLength(1);
    });

    it('a clean hand-drawn route has an empty report', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'clean',
        waypoints: [wp(10, 10), wp(40, 90)],
      });
      expect(r.passability).toEqual({ routeId: r.route.id, blocked: [], restricted: [] });
    });

    it('the report follows terrain edits (passability is not copied onto the route)', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'clean',
        waypoints: [wp(10, 10), wp(40, 90)],
      });
      db.prepare(
        `UPDATE t_terrain_region_semantics SET passability = 'IMPASSABLE' WHERE region_id = 'permit'`,
      ).run();
      db.prepare(
        `UPDATE t_terrain_edit_region SET extent_json = '{"minX":20,"minY":0,"maxX":30,"maxY":100}' WHERE id = 'permit'`,
      ).run();
      expect(svc.getPassabilityReport(r.route.id, P).blocked.map((i) => i.regionId)).toEqual([
        'permit',
      ]);
    });
  });

  // ---- G -------------------------------------------------------------------

  describe('G. soft delete / restore', () => {
    it('deleted routes disappear from reads and lists; restore brings them back with waypoints', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      svc.deleteRoute(r.route.id, P);
      expect(svc.listRoutes(WM, P)).toEqual([]);
      expect(code(() => svc.getRoute(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
      expect(code(() => svc.deleteRoute(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
      expect(code(() => svc.updateRoute(r.route.id, P, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
      const restored = svc.restoreRoute(r.route.id, P);
      expect(restored.deletedAt).toBeNull();
      expect(svc.getRoute(r.route.id, P).waypoints.map((w) => w.id)).toEqual(
        r.waypoints.map((w) => w.id),
      );
    });

    it('restoring an active route is a no-op; restoring an unknown route is NOT_FOUND', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      expect(svc.restoreRoute(r.route.id, P).id).toBe(r.route.id);
      expect(code(() => svc.restoreRoute('nope', P))).toBe(WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND);
    });

    it('waypoint operations on a deleted route are refused', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(1, 1), wp(2, 2), wp(3, 3)],
      });
      svc.deleteRoute(r.route.id, P);
      expect(code(() => svc.addWaypoint(r.route.id, P, wp(5, 5)))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
      expect(code(() => svc.removeWaypoint(r.waypoints[0]!.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
    });
  });

  // ---- H -------------------------------------------------------------------

  describe('H. atomicity and integrity', () => {
    it('a failure while writing waypoints rolls the whole route back', () => {
      const repo = (svc as any).waypointRepo;
      const original = repo.create.bind(repo);
      let calls = 0;
      repo.create = (input: unknown) => {
        calls += 1;
        if (calls === 2) throw new Error('disk full');
        return original(input);
      };
      expect(() =>
        svc.createHandDrawnRoute({
          projectId: P,
          worldMapId: WM,
          name: 'R',
          waypoints: [wp(1, 1), wp(2, 2), wp(3, 3)],
        }),
      ).toThrow('disk full');
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_route').get() as any).c).toBe(0);
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_waypoint').get() as any).c).toBe(0);
    });

    it('a failed waypoint edit leaves order, ids and distance unchanged', () => {
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(0, 0), wp(10, 0), wp(10, 10)],
      });
      const repo = (svc as any).routeRepo;
      const original = repo.update.bind(repo);
      repo.update = () => {
        throw new Error('boom');
      };
      expect(() => svc.addWaypoint(r.route.id, P, wp(5, 5), 1)).toThrow('boom');
      repo.update = original;
      const got = svc.getRoute(r.route.id, P);
      expect(got.waypoints.map((w) => w.id)).toEqual(r.waypoints.map((w) => w.id));
      expect(got.route.distanceMeters).toBe(20);
    });

    it('foreign_key_check stays 0 across a full lifecycle', () => {
      insertPlace(db, { id: 'pa' });
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(1, 1, { placeId: 'pa' }), wp(2, 2), wp(3, 3)],
      });
      svc.addWaypoint(r.route.id, P, wp(4, 4), 1);
      svc.removeWaypoint(r.waypoints[2]!.id, P);
      svc.deleteRoute(r.route.id, P);
      svc.restoreRoute(r.route.id, P);
      expect(foreignKeyViolations(db)).toBe(0);
    });
  });

  // ---- I -------------------------------------------------------------------

  describe('I. place relations', () => {
    it('listRoutesByPlace returns active routes through the place, once each', () => {
      insertPlace(db, { id: 'pa' });
      const r1 = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'one',
        waypoints: [wp(1, 1, { placeId: 'pa' }), wp(2, 2, { placeId: 'pa' })],
      });
      const r2 = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'two',
        waypoints: [wp(1, 1, { placeId: 'pa' }), wp(5, 5)],
      });
      svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'other',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      const ids = svc.listRoutesByPlace('pa', P).map((r) => r.id);
      expect(ids.sort()).toEqual([r1.route.id, r2.route.id].sort());
      svc.deleteRoute(r1.route.id, P);
      expect(svc.listRoutesByPlace('pa', P).map((r) => r.id)).toEqual([r2.route.id]);
    });

    it('a waypoint can be re-linked to another place and unlinked', () => {
      insertPlace(db, { id: 'pa' });
      insertPlace(db, { id: 'pb' });
      const r = svc.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'R',
        waypoints: [wp(1, 1), wp(2, 2)],
      });
      const id = r.waypoints[0]!.id;
      expect(svc.updateWaypoint(id, P, { placeId: 'pa' }).waypoints[0]!.placeId).toBe('pa');
      expect(svc.updateWaypoint(id, P, { placeId: 'pb' }).waypoints[0]!.placeId).toBe('pb');
      expect(svc.updateWaypoint(id, P, { placeId: null }).waypoints[0]!.placeId).toBeNull();
    });
  });
});

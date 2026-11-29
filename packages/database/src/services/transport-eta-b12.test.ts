/**
 * M08-B12 Transport Speed Profile + Route ETA Tests (real production migrations)
 *
 * A. ETA per transport mode (WALK/HORSE/CAR/TRAIN/FLIGHT/SHIP)
 * B. CUSTOM speed
 * C. Speed validation (zero / negative / non-finite / unknown mode)
 * D. Project isolation (different projects, different profiles)
 * E. ETA follows current truth (profile / distance / transport mode changes)
 * F. Derived-not-stored guarantees
 * G. Speed table, reset, estimate, lists
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { TRANSPORT_MODES, type TransportMode } from '@hairuibo/shared-types';
import { DEFAULT_TRANSPORT_SPEEDS_MPS } from '@hairuibo/world-map-core';
import { RouteService } from './route-service';
import { RouteEtaService } from './route-eta-service';
import { TransportSpeedProfileService } from './transport-speed-profile-service';
import {
  createMigratedProjectDb,
  initSqlJsOnce,
  insertProject,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';

const P = 'proj-1';
const P2 = 'proj-2';
const WM = 'wm-1';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError but nothing was thrown');
}

describe('M08-B12 transport speed profile + ETA', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let routes: RouteService;
  let speeds: TransportSpeedProfileService;
  let eta: RouteEtaService;

  /** 3-4-5 triangle legs: total distance 7 + 24 = ... simple, exact: (0,0)->(30,40) = 50m */
  function makeRoute(
    projectId = P,
    worldMapId = WM,
    mode: TransportMode = 'WALK',
    points: Array<[number, number]> = [
      [0, 0],
      [30, 40],
    ],
  ) {
    return routes.createHandDrawnRoute({
      projectId,
      worldMapId,
      name: `route-${mode}`,
      transportMode: mode,
      waypoints: points.map(([x, y]) => ({ position: { x, y } })),
    });
  }

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    insertWorldMap(db, {
      id: WM,
      projectId: P,
      extent: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 },
    });
    insertWorldMap(db, {
      id: 'wm-p2',
      projectId: P2,
      extent: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 },
    });
    routes = new RouteService(db as any);
    speeds = new TransportSpeedProfileService(db as any);
    eta = new RouteEtaService(db as any);
  });

  // ---- A -------------------------------------------------------------------

  describe('A. ETA per built-in transport mode', () => {
    for (const mode of ['WALK', 'HORSE', 'CAR', 'TRAIN', 'FLIGHT', 'SHIP'] as const) {
      it(`${mode}: ETA = distance / default speed (m/s → seconds)`, () => {
        const r = makeRoute(P, WM, mode);
        const e = eta.getRouteEta(r.route.id, P);
        expect(e.distanceMeters).toBe(50);
        expect(e.transportMode).toBe(mode);
        expect(e.speedMetersPerSecond).toBe(DEFAULT_TRANSPORT_SPEEDS_MPS[mode]);
        expect(e.speedSource).toBe('DEFAULT');
        expect(e.durationSeconds).toBeCloseTo(50 / DEFAULT_TRANSPORT_SPEEDS_MPS[mode], 12);
      });
    }

    it('faster modes yield shorter ETAs over the same distance', () => {
      const order = ['WALK', 'HORSE', 'CAR', 'TRAIN', 'FLIGHT'] as const;
      const durations = order.map(
        (m) => eta.getRouteEta(makeRoute(P, WM, m).route.id, P).durationSeconds,
      );
      for (let i = 1; i < durations.length; i++) {
        expect(durations[i]!).toBeLessThan(durations[i - 1]!);
      }
    });

    it('a Project speed overrides the default and is flagged PROJECT_PROFILE', () => {
      speeds.setSpeed({
        projectId: P,
        transportMode: 'WALK',
        speedMetersPerSecond: 2.5,
        label: 'brisk',
      });
      const e = eta.getRouteEta(makeRoute().route.id, P);
      expect(e.speedMetersPerSecond).toBe(2.5);
      expect(e.speedSource).toBe('PROJECT_PROFILE');
      expect(e.durationSeconds).toBe(20);
    });

    it('a zero-length route has zero ETA', () => {
      const r = makeRoute(P, WM, 'CAR', [
        [5, 5],
        [5, 5],
      ]);
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(0);
    });

    it('getRouteWithEta returns waypoints and the derived estimatedDuration', () => {
      const r = makeRoute();
      const got = eta.getRouteWithEta(r.route.id, P);
      expect(got.waypoints.map((w) => w.id)).toEqual(r.waypoints.map((w) => w.id));
      expect(got.eta.durationSeconds).toBeCloseTo(50 / 1.4, 12);
      expect(got.eta.routeId).toBe(r.route.id);
      expect(got.eta.worldMapId).toBe(WM);
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. CUSTOM speed', () => {
    it('CUSTOM has no default: ETA fails until the Project defines a speed', () => {
      const r = makeRoute(P, WM, 'CUSTOM');
      expect(code(() => eta.getRouteEta(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_NOT_SET,
      );
      speeds.setSpeed({ projectId: P, transportMode: 'CUSTOM', speedMetersPerSecond: 10 });
      const e = eta.getRouteEta(r.route.id, P);
      expect(e.speedMetersPerSecond).toBe(10);
      expect(e.speedSource).toBe('PROJECT_PROFILE');
      expect(e.durationSeconds).toBe(5);
    });

    it('resetting CUSTOM makes ETA fail again (no silent default)', () => {
      const r = makeRoute(P, WM, 'CUSTOM');
      speeds.setSpeed({ projectId: P, transportMode: 'CUSTOM', speedMetersPerSecond: 10 });
      expect(speeds.resetSpeed(P, 'CUSTOM')).toBe(true);
      expect(code(() => eta.getRouteEta(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_NOT_SET,
      );
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. speed validation', () => {
    for (const bad of [
      0,
      -1,
      -0.001,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      it(`rejects speed ${String(bad)}`, () => {
        expect(
          code(() =>
            speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: bad }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_INVALID);
        expect(speeds.listEntries(P)).toEqual([]);
      });
    }

    it('rejects non-number speeds', () => {
      for (const bad of ['5', null, undefined, {}] as unknown[]) {
        expect(
          code(() =>
            speeds.setSpeed({
              projectId: P,
              transportMode: 'WALK',
              speedMetersPerSecond: bad as number,
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.TRANSPORT_SPEED_INVALID);
      }
    });

    it('rejects an unknown transport mode', () => {
      expect(
        code(() =>
          speeds.setSpeed({
            projectId: P,
            transportMode: 'TELEPORT' as any,
            speedMetersPerSecond: 5,
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.TRANSPORT_MODE_INVALID);
      expect(code(() => speeds.getEffectiveSpeed(P, 'TELEPORT' as any))).toBe(
        WORLD_MAP_ERROR_CODES.TRANSPORT_MODE_INVALID,
      );
      expect(code(() => speeds.resetSpeed(P, 'TELEPORT' as any))).toBe(
        WORLD_MAP_ERROR_CODES.TRANSPORT_MODE_INVALID,
      );
    });

    it('rejects a missing project', () => {
      expect(
        code(() =>
          speeds.setSpeed({ projectId: 'nope', transportMode: 'WALK', speedMetersPerSecond: 5 }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.TRANSPORT_PROJECT_NOT_FOUND);
      expect(code(() => speeds.getSpeedTable('nope'))).toBe(
        WORLD_MAP_ERROR_CODES.TRANSPORT_PROJECT_NOT_FOUND,
      );
    });

    it('a rejected write leaves the previous speed intact', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 3 });
      expect(() =>
        speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: -3 }),
      ).toThrow();
      expect(speeds.getEffectiveSpeed(P, 'WALK').speedMetersPerSecond).toBe(3);
    });

    it('accepts very small and very large finite speeds', () => {
      expect(() =>
        speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 1e-3 }),
      ).not.toThrow();
      expect(() =>
        speeds.setSpeed({ projectId: P, transportMode: 'FLIGHT', speedMetersPerSecond: 3e8 }),
      ).not.toThrow();
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. project isolation', () => {
    it('two projects can use different profiles for the same mode and same geometry', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'HORSE', speedMetersPerSecond: 5 });
      speeds.setSpeed({ projectId: P2, transportMode: 'HORSE', speedMetersPerSecond: 10 });
      const a = eta.getRouteEta(makeRoute(P, WM, 'HORSE').route.id, P);
      const b = eta.getRouteEta(makeRoute(P2, 'wm-p2', 'HORSE').route.id, P2);
      expect(a.durationSeconds).toBe(10);
      expect(b.durationSeconds).toBe(5);
    });

    it('one project’s profile does not leak into another project', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'CAR', speedMetersPerSecond: 99 });
      expect(speeds.getEffectiveSpeed(P2, 'CAR')).toMatchObject({
        speedMetersPerSecond: DEFAULT_TRANSPORT_SPEEDS_MPS.CAR,
        source: 'DEFAULT',
      });
      expect(speeds.listEntries(P2)).toEqual([]);
    });

    it('cannot read an ETA through another project', () => {
      const r = makeRoute();
      expect(code(() => eta.getRouteEta(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => eta.getRouteWithEta(r.route.id, P2))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
      );
      expect(code(() => eta.listRoutesWithEta(WM, P2))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
    });

    it('deleting a project removes only its speed profile', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 2 });
      speeds.setSpeed({ projectId: P2, transportMode: 'WALK', speedMetersPerSecond: 3 });
      db.prepare("DELETE FROM t_project WHERE id = 'proj-1'").run();
      expect(speeds.listEntries(P2).map((e) => e.speedMetersPerSecond)).toEqual([3]);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. ETA reflects the current formal truth', () => {
    it('updating the Project speed changes the next ETA', () => {
      const r = makeRoute(P, WM, 'CAR');
      const before = eta.getRouteEta(r.route.id, P).durationSeconds;
      speeds.setSpeed({ projectId: P, transportMode: 'CAR', speedMetersPerSecond: 25 });
      const after = eta.getRouteEta(r.route.id, P).durationSeconds;
      expect(before).toBeCloseTo(50 / 13.9, 12);
      expect(after).toBe(2);
    });

    it('resetting a Project speed reverts to the default', () => {
      const r = makeRoute(P, WM, 'CAR');
      speeds.setSpeed({ projectId: P, transportMode: 'CAR', speedMetersPerSecond: 25 });
      expect(speeds.resetSpeed(P, 'CAR')).toBe(true);
      expect(speeds.resetSpeed(P, 'CAR')).toBe(false);
      expect(eta.getRouteEta(r.route.id, P)).toMatchObject({
        speedSource: 'DEFAULT',
        speedMetersPerSecond: DEFAULT_TRANSPORT_SPEEDS_MPS.CAR,
      });
    });

    it('adding a waypoint (distance change) changes the next ETA', () => {
      const r = makeRoute();
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 5 });
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(10); // 50m
      routes.addWaypoint(r.route.id, P, { position: { x: 30, y: 140 } }); // +100m
      expect(eta.getRouteEta(r.route.id, P)).toMatchObject({
        distanceMeters: 150,
        durationSeconds: 30,
      });
    });

    it('moving / removing / reordering waypoints changes the ETA consistently', () => {
      const r = makeRoute(P, WM, 'WALK', [
        [0, 0],
        [0, 100],
        [0, 200],
      ]);
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 10 });
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(20);
      routes.updateWaypoint(r.waypoints[2]!.id, P, { position: { x: 0, y: 300 } });
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(30);
      routes.removeWaypoint(r.waypoints[1]!.id, P);
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(30);
      routes.reorderWaypoints(r.route.id, P, [r.waypoints[2]!.id, r.waypoints[0]!.id]);
      expect(eta.getRouteEta(r.route.id, P).durationSeconds).toBe(30);
    });

    it('changing the route transport mode changes the ETA', () => {
      const r = makeRoute(P, WM, 'WALK');
      const walk = eta.getRouteEta(r.route.id, P).durationSeconds;
      routes.updateRoute(r.route.id, P, { transportMode: 'FLIGHT' });
      const flight = eta.getRouteEta(r.route.id, P);
      expect(flight.transportMode).toBe('FLIGHT');
      expect(flight.durationSeconds).toBeLessThan(walk);
    });

    it('replacing an AUTO plan changes the ETA with the new distance', () => {
      const auto = routes.planAutoRoute({
        projectId: P,
        worldMapId: WM,
        name: 'auto',
        from: { x: 100, y: 500 },
        to: { x: 900, y: 500 },
      });
      const straight = eta.getRouteEta(auto.route.id, P).distanceMeters;
      expect(straight).toBe(800);
      db.prepare(
        `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('t1', 'proj-1', 'wm-1', 'NORMALIZED', '1')`,
      ).run();
      db.prepare(
        `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json) VALUES ('wall', 'proj-1', 't1', 'wall', 'ZONE', '{"minX":450,"minY":0,"maxX":550,"maxY":800}')`,
      ).run();
      db.prepare(
        `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability) VALUES ('s', 'proj-1', 't1', 'wall', 'IMPASSABLE')`,
      ).run();
      routes.replanAutoRoute(auto.route.id, P);
      expect(eta.getRouteEta(auto.route.id, P).distanceMeters).toBeGreaterThan(800);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. ETA is derived, never stored', () => {
    it('route rows carry no duration/ETA and are untouched by profile changes', () => {
      const r = makeRoute();
      const before = db.prepare('SELECT * FROM t_route WHERE id = ?').get(r.route.id);
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 7 });
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 9 });
      eta.getRouteEta(r.route.id, P);
      const after = db.prepare('SELECT * FROM t_route WHERE id = ?').get(r.route.id);
      expect(after).toEqual(before);
      expect(Object.keys(before!).join(',')).not.toMatch(/duration|eta_/);
    });

    it('waypoint rows are untouched by profile changes (speed is not copied per waypoint)', () => {
      const r = makeRoute();
      const before = db
        .prepare('SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence')
        .all(r.route.id);
      speeds.setSpeed({ projectId: P, transportMode: 'WALK', speedMetersPerSecond: 4 });
      const after = db
        .prepare('SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence')
        .all(r.route.id);
      expect(after).toEqual(before);
      const cols = (db.prepare('PRAGMA table_info(t_waypoint)').all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(cols.some((c) => /speed|duration/i.test(c) || c === 'eta')).toBe(false);
    });

    it('ETA queries are read-only', () => {
      const r = makeRoute();
      const snapshot = JSON.stringify([
        db.prepare('SELECT * FROM t_route').all(),
        db.prepare('SELECT * FROM t_waypoint').all(),
        db.prepare('SELECT * FROM t_transport_speed_profile').all(),
      ]);
      eta.getRouteEta(r.route.id, P);
      eta.getRouteWithEta(r.route.id, P);
      eta.listRoutesWithEta(WM, P);
      eta.estimate(P, 1000, 'CAR');
      speeds.getSpeedTable(P);
      expect(
        JSON.stringify([
          db.prepare('SELECT * FROM t_route').all(),
          db.prepare('SELECT * FROM t_waypoint').all(),
          db.prepare('SELECT * FROM t_transport_speed_profile').all(),
        ]),
      ).toBe(snapshot);
    });
  });

  // ---- G -------------------------------------------------------------------

  describe('G. speed table, upsert semantics, estimates and lists', () => {
    it('speed table lists every built-in mode; CUSTOM is unset until configured', () => {
      const table = speeds.getSpeedTable(P);
      expect(table.entries.map((e) => e.transportMode)).toEqual([...TRANSPORT_MODES]);
      for (const entry of table.entries) {
        if (entry.transportMode === 'CUSTOM') {
          expect(entry.effective).toBeNull();
        } else {
          expect(entry.effective).toMatchObject({ source: 'DEFAULT', entryId: null });
        }
      }
      speeds.setSpeed({
        projectId: P,
        transportMode: 'CUSTOM',
        speedMetersPerSecond: 12,
        label: 'airship',
      });
      const custom = speeds.getSpeedTable(P).entries.find((e) => e.transportMode === 'CUSTOM')!;
      expect(custom.effective).toMatchObject({
        speedMetersPerSecond: 12,
        source: 'PROJECT_PROFILE',
        label: 'airship',
      });
    });

    it('setSpeed upserts: same id and createdAt, new value', () => {
      const a = speeds.setSpeed({ projectId: P, transportMode: 'SHIP', speedMetersPerSecond: 8 });
      const b = speeds.setSpeed({
        projectId: P,
        transportMode: 'SHIP',
        speedMetersPerSecond: 9,
        label: 'clipper',
      });
      expect(b.id).toBe(a.id);
      expect(b.createdAt).toBe(a.createdAt);
      expect(b.speedMetersPerSecond).toBe(9);
      expect(b.label).toBe('clipper');
      expect(speeds.listEntries(P)).toHaveLength(1);
    });

    it('stores meters per second exactly (no unit conversion on write)', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'TRAIN', speedMetersPerSecond: 33.3333 });
      const row = db
        .prepare(
          "SELECT speed_meters_per_second AS s FROM t_transport_speed_profile WHERE transport_mode = 'TRAIN'",
        )
        .get() as any;
      expect(row.s).toBeCloseTo(33.3333, 9);
    });

    it('estimate() uses the Project’s current speed without touching routes', () => {
      speeds.setSpeed({ projectId: P, transportMode: 'CAR', speedMetersPerSecond: 20 });
      expect(eta.estimate(P, 1000, 'CAR')).toBe(50);
      expect(eta.estimate(P2, 1000, 'CAR')).toBeCloseTo(
        1000 / DEFAULT_TRANSPORT_SPEEDS_MPS.CAR,
        12,
      );
      expect(code(() => eta.estimate(P, -5, 'CAR'))).toBe(WORLD_MAP_ERROR_CODES.ETA_COMPUTE_FAILED);
      expect(code(() => eta.estimate(P, Number.NaN, 'CAR'))).toBe(
        WORLD_MAP_ERROR_CODES.ETA_COMPUTE_FAILED,
      );
    });

    it('listRoutesWithEta follows route order and each route’s own mode', () => {
      const a = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'b',
        sortOrder: 2,
        transportMode: 'CAR',
        waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 0, y: 139 } }],
      });
      const b = routes.createHandDrawnRoute({
        projectId: P,
        worldMapId: WM,
        name: 'a',
        sortOrder: 1,
        transportMode: 'WALK',
        waypoints: [{ position: { x: 0, y: 0 } }, { position: { x: 0, y: 14 } }],
      });
      const list = eta.listRoutesWithEta(WM, P);
      expect(list.map((x) => x.route.id)).toEqual([b.route.id, a.route.id]);
      expect(list[0]!.eta.durationSeconds).toBeCloseTo(14 / 1.4, 12);
      expect(list[1]!.eta.durationSeconds).toBeCloseTo(139 / 13.9, 12);
    });

    it('a deleted route has no ETA', () => {
      const r = makeRoute();
      routes.deleteRoute(r.route.id, P);
      expect(code(() => eta.getRouteEta(r.route.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
      );
    });
  });
});

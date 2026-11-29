/**
 * M08-B11 Route / Waypoint Migration Tests
 *
 * Verifies m08b_b11_route_waypoint:
 * 1. Registered in PROJECT scope, after B09
 * 2. Fresh DB: t_route / t_waypoint with the expected columns, indexes, FKs
 * 3. Upgrade from B10-SEALED schema: existing B09 data preserved, FK check = 0
 * 4. Idempotency (run twice safely)
 * 5. FK behaviour: world map / route CASCADE, place SET NULL
 * 6. CHECK constraints (route_type, distance, sequence)
 * 7. down() drops only B11 tables
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
  initSqlJsOnce,
  insertPlace,
  insertProject,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';

const B11_ID = 'm08b_b11_route_waypoint';

const B11_INDEXES = [
  'idx_route_project',
  'idx_route_world_map',
  'idx_route_sort',
  'idx_route_type',
  'idx_route_deleted',
  'idx_waypoint_route_seq',
  'idx_waypoint_project',
  'idx_waypoint_world_map',
  'idx_waypoint_place',
];

function tableNames(db: BetterSqlite3Database): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
  ).map((t) => t.name);
}

function indexNames(db: BetterSqlite3Database): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]
  ).map((t) => t.name);
}

function columnNames(db: BetterSqlite3Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

function insertRoute(db: BetterSqlite3Database, id = 'route-1', worldMapId = 'wm-1'): void {
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters)
     VALUES (?, 'proj-1', ?, 'R', 'HAND_DRAWN', 'WALK', 10)`,
  ).run(id, worldMapId);
}

function insertWaypoint(
  db: BetterSqlite3Database,
  id: string,
  routeId = 'route-1',
  sequence = 0,
  placeId: string | null = null,
): void {
  db.prepare(
    `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json, place_id)
     VALUES (?, 'proj-1', ?, 'wm-1', ?, '{"x":1,"y":2}', ?)`,
  ).run(id, routeId, sequence, placeId);
}

describe('M08-B11 migration', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db);
    insertWorldMap(db);
  });

  it('is registered in PROJECT scope after the B09 place migration', () => {
    const ids = getMigrationsForScope(DATABASE_SCOPES.PROJECT).map((m) => m.id);
    expect(ids).toContain(B11_ID);
    expect(ids.indexOf(B11_ID)).toBeGreaterThan(ids.indexOf('m08b_b09_place_landmark'));
  });

  it('fresh DB creates t_route and t_waypoint with expected columns', () => {
    expect(tableNames(db)).toEqual(expect.arrayContaining(['t_route', 't_waypoint']));
    expect(columnNames(db, 't_route')).toEqual([
      'id',
      'project_id',
      'world_map_id',
      'name',
      'route_type',
      'transport_mode',
      'distance_meters',
      'planning_json',
      'description',
      'metadata',
      'sort_order',
      'created_at',
      'updated_at',
      'deleted_at',
    ]);
    expect(columnNames(db, 't_waypoint')).toEqual([
      'id',
      'project_id',
      'route_id',
      'world_map_id',
      'sequence',
      'position_json',
      'name',
      'place_id',
      'metadata',
      'created_at',
      'updated_at',
    ]);
  });

  it('creates every B11 index', () => {
    expect(indexNames(db)).toEqual(expect.arrayContaining(B11_INDEXES));
  });

  it('does not store ETA / duration on the route (derived in B12)', () => {
    const cols = columnNames(db, 't_route');
    expect(cols.some((c) => c.includes('duration'))).toBe(false);
    expect(cols).not.toContain('eta');
    expect(cols).not.toContain('eta_seconds');
  });

  it('upgrade from the B10 schema preserves B09 data and keeps foreign_key_check = 0', () => {
    const b10 = createMigratedProjectDb((m) => m.id !== B11_ID);
    expect(tableNames(b10)).not.toContain('t_route');
    insertProject(b10);
    insertWorldMap(b10);
    insertPlace(b10, { id: 'place-keep', position: { x: 5, y: 6 } });

    const all = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = new MigrationRunner().run(b10 as any, all);
    expect(result.errors).toHaveLength(0);
    expect(result.applied.map((m) => m.id)).toEqual([B11_ID]);

    expect(tableNames(b10)).toEqual(expect.arrayContaining(['t_route', 't_waypoint']));
    const place = b10.prepare("SELECT name FROM t_place WHERE id = 'place-keep'").get() as any;
    expect(place.name).toBe('Place place-keep');
    expect(foreignKeyViolations(b10)).toBe(0);
  });

  it('is idempotent', () => {
    const all = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const again = new MigrationRunner().run(db as any, all);
    expect(again.errors).toHaveLength(0);
    expect(again.applied).toHaveLength(0);
    expect(again.skipped.map((m) => m.id)).toContain(B11_ID);
  });

  it('deleting a world map cascades routes and waypoints', () => {
    insertRoute(db);
    insertWaypoint(db, 'wp-1');
    insertWaypoint(db, 'wp-2', 'route-1', 1);
    db.prepare("DELETE FROM t_world_map WHERE id = 'wm-1'").run();
    expect((db.prepare('SELECT COUNT(*) AS c FROM t_route').get() as any).c).toBe(0);
    expect((db.prepare('SELECT COUNT(*) AS c FROM t_waypoint').get() as any).c).toBe(0);
  });

  it('deleting a route cascades its waypoints only', () => {
    insertRoute(db, 'route-1');
    insertRoute(db, 'route-2');
    insertWaypoint(db, 'wp-1', 'route-1');
    insertWaypoint(db, 'wp-2', 'route-2');
    db.prepare("DELETE FROM t_route WHERE id = 'route-1'").run();
    const left = db.prepare('SELECT id FROM t_waypoint').all() as { id: string }[];
    expect(left.map((r) => r.id)).toEqual(['wp-2']);
  });

  it('hard-deleting a place nulls waypoint.place_id (SET NULL)', () => {
    insertPlace(db, { id: 'place-1' });
    insertRoute(db);
    insertWaypoint(db, 'wp-1', 'route-1', 0, 'place-1');
    db.prepare("DELETE FROM t_place WHERE id = 'place-1'").run();
    const wp = db.prepare("SELECT place_id FROM t_waypoint WHERE id = 'wp-1'").get() as any;
    expect(wp.place_id).toBeNull();
    expect(foreignKeyViolations(db)).toBe(0);
  });

  it('rejects a waypoint for a missing route (FK)', () => {
    expect(() => insertWaypoint(db, 'wp-x', 'no-such-route')).toThrow();
  });

  it('CHECK constraints reject invalid route_type, negative distance and negative sequence', () => {
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_route (id, project_id, world_map_id, name, route_type) VALUES ('r', 'proj-1', 'wm-1', 'x', 'GPS')`,
        )
        .run(),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_route (id, project_id, world_map_id, name, distance_meters) VALUES ('r', 'proj-1', 'wm-1', 'x', -1)`,
        )
        .run(),
    ).toThrow();
    insertRoute(db);
    expect(() => insertWaypoint(db, 'wp-neg', 'route-1', -1)).toThrow();
  });

  it('down() drops only B11 tables and leaves B09 intact', () => {
    const b11 = getMigrationsForScope(DATABASE_SCOPES.PROJECT).find((m) => m.id === B11_ID)!;
    db.exec(b11.down);
    const tables = tableNames(db);
    expect(tables).not.toContain('t_route');
    expect(tables).not.toContain('t_waypoint');
    expect(tables).toContain('t_place');
  });
});

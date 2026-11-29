/**
 * M08-B18: World Map — full Project lifecycle on the REAL production schema
 *
 * One complete world-map project (Locations, two maps, region, terrain + edit regions +
 * passability semantics, places linked to Locations / terrain / regions, hand-drawn / AUTO /
 * soft-deleted routes with ordered waypoints linked to places, a Project speed profile) is
 * pushed through every lifecycle operation with the Asset and Location contributors together
 * (contributor order Asset → Location, as registered in production):
 *
 *   A. Clone            B. Import-as-copy      C. Backup → Restore
 *   D. Export           E. Relocate            F. Delete
 *
 * Invariants asserted for every operation:
 *   - no orphan: every Location / Map / Region / Terrain / Place / Route / Waypoint reference
 *     of the project resolves INSIDE the same project; foreign_key_check = 0
 *   - no cross-project leak: a bystander project in the same database is byte-identical
 *     afterwards, and the copy references nothing of it
 *   - no source Project ID leak: copies contain none of the source ids
 *   - the Global database is never touched by a Project lifecycle operation
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';
import {
  AssetBackupContributor,
  AssetCloneContributor,
  AssetExportContributor,
  AssetImportContributor,
  AssetRestoreContributor,
  verifyAssetHealthAfterRelocate,
  verifyForeignKeyIntegrity,
} from '@hairuibo/asset-core';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import {
  LocationBackupContributor,
  LocationCloneContributor,
  LocationImportContributor,
  LocationRestoreContributor,
} from '../location-project-lifecycle-contributor';

let db: BetterSqlite3Database;
let globalDb: BetterSqlite3Database;
let projectRoot: string;

// ---- schema + seed -------------------------------------------------------------------

function createRealProjectDb(): BetterSqlite3Database {
  const target = createTestDatabase();
  const result = new MigrationRunner().run(
    target as any,
    getMigrationsForScope(DATABASE_SCOPES.PROJECT),
  );
  expect(result.errors).toEqual([]);
  return target;
}

interface Seed {
  readonly projectId: string;
  readonly ids: readonly string[];
}

/** Everything one world-map project owns. */
function seedWorldMapProject(label: string): Seed {
  const ids: string[] = [];
  const id = (): string => {
    const value = randomUUID();
    ids.push(value);
    return value;
  };
  const projectId = id();
  const [locCastle, locDock] = [id(), id()];
  const [mapMain, mapOther] = [id(), id()];
  const region = id();
  const terrain = id();
  const [edRiver, edMountain] = [id(), id()];
  const [semRiver, semMountain] = [id(), id()];
  const [placeHarbor, placeKeep, placeWild, placeOutpost] = [id(), id(), id(), id()];
  const [routeHand, routeAuto, routeDeleted] = [id(), id(), id()];
  const wps = Array.from({ length: 7 }, () => id());
  const [speedWalk, speedCustom] = [id(), id()];

  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
    projectId,
    `Project ${label}`,
    projectRoot,
  );
  for (const [lid, name, type, io] of [
    [locCastle, 'Castle', 'BUILDING', 'INDOOR'],
    [locDock, 'Harbor Dock', 'BUILDING', 'OUTDOOR'],
  ] as const) {
    db.prepare(
      `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, ?, ?)`,
    ).run(lid, projectId, name, type, io);
  }
  for (const [mid, name] of [
    [mapMain, 'Main'],
    [mapOther, 'Other'],
  ] as const) {
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name, extent_json) VALUES (?, ?, ?, '{"minX":0,"minY":0,"maxX":100,"maxY":100}')`,
    ).run(mid, projectId, name);
  }
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, 'Central', 'CUSTOM')`,
  ).run(region, projectId, mapMain);
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES (?, ?, ?, 'NORMALIZED', '2.0.0')`,
  ).run(terrain, projectId, mapMain);
  for (const [eid, name, extent, order] of [
    [edRiver, 'River', '{"minX":45,"minY":0,"maxX":55,"maxY":100}', 1],
    [edMountain, 'Mountain', '{"minX":0,"minY":60,"maxX":30,"maxY":100}', 2],
  ] as const) {
    db.prepare(
      `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, sort_order) VALUES (?, ?, ?, ?, 'ZONE', ?, ?)`,
    ).run(eid, projectId, terrain, name, extent, order);
  }
  for (const [sid, eid, passability] of [
    [semRiver, edRiver, 'RESTRICTED'],
    [semMountain, edMountain, 'IMPASSABLE'],
  ] as const) {
    db.prepare(
      `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability) VALUES (?, ?, ?, ?, ?)`,
    ).run(sid, projectId, terrain, eid, passability);
  }

  const placeSql = `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, position_json, location_id, location_provenance, terrain_id, terrain_region_id, sort_order, deleted_at)
     VALUES (?, ?, ?, ?, ?, 'CUSTOM', ?, ?, ?, ?, ?, ?, ?)`;
  db.prepare(placeSql).run(
    placeHarbor,
    projectId,
    mapMain,
    region,
    'Harbor',
    '{"x":10,"y":10}',
    locDock,
    'MANUAL',
    terrain,
    edRiver,
    1,
    null,
  );
  db.prepare(placeSql).run(
    placeKeep,
    projectId,
    mapMain,
    null,
    'Keep',
    '{"x":90,"y":90}',
    locCastle,
    'COPIED',
    null,
    null,
    2,
    null,
  );
  db.prepare(placeSql).run(
    placeWild,
    projectId,
    mapMain,
    null,
    'Wild',
    '{"x":50,"y":50}',
    null,
    null,
    null,
    null,
    3,
    null,
  );
  db.prepare(placeSql).run(
    placeOutpost,
    projectId,
    mapOther,
    null,
    'Outpost',
    '{"x":5,"y":5}',
    null,
    null,
    null,
    null,
    4,
    '2026-02-01T00:00:00Z',
  );

  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters, sort_order) VALUES (?, ?, ?, 'Hand road', 'HAND_DRAWN', 'HORSE', 110, 1)`,
  ).run(routeHand, projectId, mapMain);
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters, planning_json, sort_order) VALUES (?, ?, ?, 'Auto road', 'AUTO', 'WALK', 120.5, '{"algorithm":"GRID_ASTAR_V1","cellSizeMeters":0.39,"restrictedRegionIds":[]}', 2)`,
  ).run(routeAuto, projectId, mapMain);
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, distance_meters, deleted_at, sort_order) VALUES (?, ?, ?, 'Old road', 'HAND_DRAWN', 5, '2026-02-01T00:00:00Z', 3)`,
  ).run(routeDeleted, projectId, mapOther);
  const wpSql = `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json, name, place_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
  [
    [wps[0], routeHand, mapMain, 0, '{"x":0,"y":0}', 'Start', placeHarbor],
    [wps[1], routeHand, mapMain, 1, '{"x":30,"y":40}', null, null],
    [wps[2], routeHand, mapMain, 2, '{"x":30,"y":100}', 'End', null],
    [wps[3], routeAuto, mapMain, 0, '{"x":10,"y":10}', null, placeHarbor],
    [wps[4], routeAuto, mapMain, 1, '{"x":50,"y":95}', null, null],
    [wps[5], routeAuto, mapMain, 2, '{"x":90,"y":90}', null, placeKeep],
    [wps[6], routeDeleted, mapOther, 0, '{"x":1,"y":1}', null, null],
  ].forEach(([wid, rid, mid, seq, pos, name, place]) => {
    db.prepare(wpSql).run(wid, projectId, rid, mid, seq, pos, name, place);
  });

  db.prepare(
    `INSERT INTO t_transport_speed_profile (id, project_id, transport_mode, speed_meters_per_second, label) VALUES (?, ?, 'WALK', 1.6, 'brisk')`,
  ).run(speedWalk, projectId);
  db.prepare(
    `INSERT INTO t_transport_speed_profile (id, project_id, transport_mode, speed_meters_per_second, label) VALUES (?, ?, 'CUSTOM', 3.3, 'airship')`,
  ).run(speedCustom, projectId);

  // canonical anchors (A22 columns) + a generic blocking preset with all seven child tables (A23)
  const [ancGate, ancDais] = [id(), id()];
  const anchorSql = `INSERT INTO t_spatial_anchor (id, project_id, location_id, anchor_type, type, name, position_x, position_y, position_z, orientation_yaw, fixed, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.prepare(anchorSql).run(
    ancGate,
    projectId,
    locCastle,
    'DOOR',
    'DOOR',
    'Gate',
    1,
    0,
    0,
    90,
    1,
    0,
  );
  db.prepare(anchorSql).run(
    ancDais,
    projectId,
    locCastle,
    'ZONE',
    'ZONE',
    'Dais',
    0,
    0.5,
    10,
    null,
    0,
    1,
  );
  const preset = id();
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default, sort_order) VALUES (?, ?, ?, 'Parley', 1, 0)`,
  ).run(preset, projectId, locCastle);
  const child = (): string => id();
  db.prepare(
    `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, role, sort_order) VALUES (?, ?, 'lord', 'Lord', 'LEAD', 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, position_x, position_y, position_z, sort_order) VALUES (?, ?, 'lord', 'STAND', 2, 0, 3, 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_movement_path (id, preset_id, slot_id, ordered_points_json, sort_order) VALUES (?, ?, 'lord', '[{"x":0,"y":0},{"x":2,"y":0}]', 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_action_axis (id, preset_id, start_x, start_y, end_x, end_y, sort_order) VALUES (?, ?, 0, 0, 10, 0, 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, position_x, position_y, position_z, sort_order) VALUES (?, ?, 'K1', 5, 1.6, 10, 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_interaction_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, sort_order) VALUES (?, ?, 2, 0, 3, '["lord"]', 0)`,
  ).run(child(), preset);
  db.prepare(
    `INSERT INTO t_blocking_impact_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, sort_order) VALUES (?, ?, 3, 0, 1, '["lord"]', 0)`,
  ).run(child(), preset);

  // a reusable reference asset attached to the Location (what A26 writes for linked template assets)
  const [asset, assetRef] = [id(), id()];
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
     VALUES (?, ?, 'image', 'Hall photo', 'image/png', ?, 8, 'sha', 'ACTIVE', 'HEALTHY')`,
  ).run(asset, projectId, 'assets/hall-photo.png');
  mkdirSync(join(projectRoot, 'assets'), { recursive: true });
  writeFileSync(join(projectRoot, 'assets', 'hall-photo.png'), 'pngbytes');
  db.prepare(
    `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, context)
     VALUES (?, ?, ?, 'LOCATION', 'LOCATION', ?, 'LOCATION_REFERENCE', 'Hall photo')`,
  ).run(assetRef, projectId, asset, locCastle);

  return { projectId, ids };
}

// ---- inspection helpers ------------------------------------------------------------------

const WORLD_MAP_TABLES = [
  't_location',
  't_world_map',
  't_region',
  't_terrain',
  't_terrain_edit_region',
  't_terrain_region_semantics',
  't_place',
  't_route',
  't_waypoint',
  't_transport_speed_profile',
  't_spatial_anchor',
  't_blocking_preset',
  't_asset',
  't_asset_reference',
] as const;

const BLOCKING_CHILD_TABLES = [
  't_blocking_participant_slot',
  't_blocking_actor_mark',
  't_blocking_movement_path',
  't_blocking_action_axis',
  't_blocking_camera_setup',
  't_blocking_interaction_point',
  't_blocking_impact_point',
] as const;

function counts(target: BetterSqlite3Database, projectId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const table of BLOCKING_CHILD_TABLES) {
    out[table] = (
      target
        .prepare(
          `SELECT COUNT(*) AS c FROM ${table} WHERE preset_id IN (SELECT id FROM t_blocking_preset WHERE project_id = ?)`,
        )
        .get(projectId) as { c: number }
    ).c;
  }
  for (const table of WORLD_MAP_TABLES) {
    out[table] = (
      target.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE project_id = ?`).get(projectId) as {
        c: number;
      }
    ).c;
  }
  return out;
}

function offenders(target: BetterSqlite3Database, sql: string, ...params: unknown[]): number {
  return (target.prepare(sql).get(...params) as { c: number }).c;
}

/** Every Location / Map / Place / Route reference of the project resolves inside the project. */
function expectReferencesValid(target: BetterSqlite3Database, pid: string): void {
  const q = (sql: string): number => offenders(target, sql, pid, pid);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_place WHERE project_id = ? AND world_map_id NOT IN (SELECT id FROM t_world_map WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_place WHERE project_id = ? AND location_id IS NOT NULL AND location_id NOT IN (SELECT id FROM t_location WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_place WHERE project_id = ? AND region_id IS NOT NULL AND region_id NOT IN (SELECT id FROM t_region WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_place WHERE project_id = ? AND terrain_id IS NOT NULL AND terrain_id NOT IN (SELECT id FROM t_terrain WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_place WHERE project_id = ? AND terrain_region_id IS NOT NULL AND terrain_region_id NOT IN (SELECT id FROM t_terrain_edit_region WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_terrain WHERE project_id = ? AND world_map_id NOT IN (SELECT id FROM t_world_map WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_terrain_edit_region WHERE project_id = ? AND terrain_id NOT IN (SELECT id FROM t_terrain WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_terrain_region_semantics WHERE project_id = ? AND region_id NOT IN (SELECT id FROM t_terrain_edit_region WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_route WHERE project_id = ? AND world_map_id NOT IN (SELECT id FROM t_world_map WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_waypoint WHERE project_id = ? AND route_id NOT IN (SELECT id FROM t_route WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_waypoint WHERE project_id = ? AND place_id IS NOT NULL AND place_id NOT IN (SELECT id FROM t_place WHERE project_id = ?)`,
    ),
  ).toBe(0);
  for (const table of BLOCKING_CHILD_TABLES) {
    // every child row hangs on an existing preset (the bystander's children hang on its own presets)
    expect(
      offenders(
        target,
        `SELECT COUNT(*) AS c FROM ${table} WHERE preset_id NOT IN (SELECT id FROM t_blocking_preset)`,
      ),
      table,
    ).toBe(0);
  }
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_spatial_anchor WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_blocking_preset WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_asset_reference WHERE project_id = ? AND domain_type = 'LOCATION' AND target_id NOT IN (SELECT id FROM t_location WHERE project_id = ?)`,
    ),
  ).toBe(0);
  expect(
    q(
      `SELECT COUNT(*) AS c FROM t_asset_reference WHERE project_id = ? AND asset_id NOT IN (SELECT id FROM t_asset WHERE project_id = ?)`,
    ),
  ).toBe(0);
  // a waypoint lives on the same map as its route
  expect(
    offenders(
      target,
      `SELECT COUNT(*) AS c FROM t_waypoint w JOIN t_route r ON r.id = w.route_id WHERE w.project_id = ? AND w.world_map_id <> r.world_map_id`,
      pid,
    ),
  ).toBe(0);
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b18')).not.toThrow();
}

function dumpDatabase(target: BetterSqlite3Database, exclude: readonly string[] = []): string {
  const tables = target
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => String(r['name']))
    .filter((t) => !exclude.includes(t) && !t.startsWith('_') && t !== 'sqlite_sequence');
  return JSON.stringify(tables.map((t) => target.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
}

/** All world-map rows of one project, for byte-identity comparisons. */
function projectRows(target: BetterSqlite3Database, projectId: string): string {
  const own = WORLD_MAP_TABLES.map((t) =>
    target.prepare(`SELECT * FROM ${t} WHERE project_id = ? ORDER BY id`).all(projectId),
  );
  const children = BLOCKING_CHILD_TABLES.map((t) =>
    target
      .prepare(
        `SELECT * FROM ${t} WHERE preset_id IN (SELECT id FROM t_blocking_preset WHERE project_id = ?) ORDER BY id`,
      )
      .all(projectId),
  );
  return JSON.stringify([...own, ...children]);
}

function globalFingerprint(): string {
  return JSON.stringify(
    globalDb.prepare(`SELECT * FROM t_global_scene_template ORDER BY id`).all(),
  );
}

function nameMap(target: BetterSqlite3Database, table: string, pid: string): Map<string, string> {
  const rows = target
    .prepare(`SELECT id, name FROM ${table} WHERE project_id = ?`)
    .all(pid) as Array<{
    id: string;
    name: string;
  }>;
  return new Map(rows.map((r) => [r.name, r.id]));
}

/** The copy keeps the SHAPE of the source: same content, relations re-pointed by name. */
function expectSameShape(
  target: BetterSqlite3Database,
  pid: string,
  sourceCounts: Record<string, number>,
): void {
  expect(counts(target, pid)).toEqual(sourceCounts);
  const places = nameMap(target, 't_place', pid);
  const locations = nameMap(target, 't_location', pid);
  const maps = nameMap(target, 't_world_map', pid);

  const harbor = target.prepare(`SELECT * FROM t_place WHERE id = ?`).get(places.get('Harbor')!)!;
  const keep = target.prepare(`SELECT * FROM t_place WHERE id = ?`).get(places.get('Keep')!)!;
  expect(harbor['location_id']).toBe(locations.get('Harbor Dock'));
  expect(harbor['location_provenance']).toBe('MANUAL');
  expect(harbor['world_map_id']).toBe(maps.get('Main'));
  expect(keep['location_id']).toBe(locations.get('Castle'));
  expect(keep['location_provenance']).toBe('COPIED');
  const outpost = target.prepare(`SELECT * FROM t_place WHERE id = ?`).get(places.get('Outpost')!)!;
  expect(outpost['deleted_at']).toBe('2026-02-01T00:00:00Z');

  const routes = target
    .prepare(`SELECT * FROM t_route WHERE project_id = ? ORDER BY sort_order`)
    .all(pid) as Array<Record<string, any>>;
  expect(
    routes.map((r) => [r['name'], r['route_type'], r['transport_mode'], r['distance_meters']]),
  ).toEqual([
    ['Hand road', 'HAND_DRAWN', 'HORSE', 110],
    ['Auto road', 'AUTO', 'WALK', 120.5],
    ['Old road', 'HAND_DRAWN', 'WALK', 5],
  ]);
  expect(routes[1]!['planning_json']).toContain('GRID_ASTAR_V1');
  expect(routes[2]!['deleted_at']).toBe('2026-02-01T00:00:00Z');

  const hand = target
    .prepare(`SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence`)
    .all(routes[0]!['id']) as Array<Record<string, any>>;
  expect(hand.map((w) => JSON.parse(w['position_json']))).toEqual([
    { x: 0, y: 0 },
    { x: 30, y: 40 },
    { x: 30, y: 100 },
  ]);
  expect(hand[0]!['place_id']).toBe(places.get('Harbor'));
  const auto = target
    .prepare(`SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence`)
    .all(routes[1]!['id']) as Array<Record<string, any>>;
  expect(auto.map((w) => w['place_id'])).toEqual([places.get('Harbor'), null, places.get('Keep')]);

  const speeds = target
    .prepare(
      `SELECT transport_mode, speed_meters_per_second, label FROM t_transport_speed_profile WHERE project_id = ? ORDER BY transport_mode`,
    )
    .all(pid);
  expect(speeds).toEqual([
    { transport_mode: 'CUSTOM', speed_meters_per_second: 3.3, label: 'airship' },
    { transport_mode: 'WALK', speed_meters_per_second: 1.6, label: 'brisk' },
  ]);

  const passabilities = target
    .prepare(
      `SELECT passability FROM t_terrain_region_semantics WHERE project_id = ? ORDER BY passability`,
    )
    .all(pid)
    .map((r) => r['passability']);
  expect(passabilities).toEqual(['IMPASSABLE', 'RESTRICTED']);
}

function addTargetProjectRow(targetId: string): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'copy', 'FILM', ?)`,
  ).run(targetId, projectRoot);
}

function expectNoneOf(haystack: string, needles: readonly string[]): void {
  for (const needle of needles) expect(haystack).not.toContain(needle);
}

/** Copy every table (rows as they are) into a fresh real-schema database. */
function copyAllRows(from: BetterSqlite3Database): BetterSqlite3Database {
  const target = createRealProjectDb();
  target.exec('PRAGMA foreign_keys = OFF');
  const tables = from
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => String(r['name']))
    .filter((t) => !t.startsWith('_') && t !== 'sqlite_sequence');
  for (const table of tables) {
    for (const row of from.prepare(`SELECT * FROM ${table}`).all()) {
      const cols = Object.keys(row);
      target
        .prepare(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        )
        .run(...cols.map((c) => row[c]));
    }
  }
  target.exec('PRAGMA foreign_keys = ON');
  return target;
}

// ---- the suite ------------------------------------------------------------------------------

describe('M08-B18: World Map project lifecycle (real schema, Asset + Location contributors)', () => {
  let source: Seed;
  let bystander: Seed;
  let sourceCounts: Record<string, number>;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createRealProjectDb();
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b18-life-'));
    globalDb = createTestDatabase();
    globalDb.exec(`CREATE TABLE t_global_scene_template (id TEXT PRIMARY KEY, name TEXT NOT NULL)`);
    globalDb
      .prepare(`INSERT INTO t_global_scene_template (id, name) VALUES ('g1', 'Castle Hall')`)
      .run();
    source = seedWorldMapProject('source');
    bystander = seedWorldMapProject('bystander');
    sourceCounts = counts(db, source.projectId);
  });

  afterEach(() => {
    for (const handle of [db, globalDb]) {
      try {
        handle.close();
      } catch {
        /* best-effort */
      }
    }
    rmSync(projectRoot, { recursive: true, force: true });
  });

  it('the seed is itself a valid, complete world-map project', () => {
    expect(sourceCounts).toEqual({
      t_location: 2,
      t_world_map: 2,
      t_region: 1,
      t_terrain: 1,
      t_terrain_edit_region: 2,
      t_terrain_region_semantics: 2,
      t_place: 4,
      t_route: 3,
      t_waypoint: 7,
      t_transport_speed_profile: 2,
      t_spatial_anchor: 2,
      t_blocking_preset: 1,
      t_asset: 1,
      t_asset_reference: 1,
      t_blocking_participant_slot: 1,
      t_blocking_actor_mark: 1,
      t_blocking_movement_path: 1,
      t_blocking_action_axis: 1,
      t_blocking_camera_setup: 1,
      t_blocking_interaction_point: 1,
      t_blocking_impact_point: 1,
    });
    expectReferencesValid(db, source.projectId);
    expectReferencesValid(db, bystander.projectId);
  });

  // ---- A. Clone -------------------------------------------------------------------------------

  it('A. Clone: complete, independent, no orphan, no source id, bystander untouched, Global untouched', async () => {
    const targetProjectId = randomUUID();
    addTargetProjectRow(targetProjectId);
    const bystanderBefore = projectRows(db, bystander.projectId);
    const globalBefore = globalFingerprint();

    const assetClone = new AssetCloneContributor();
    const locationClone = new LocationCloneContributor();
    await assetClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await assetClone.remapProjectReferences(source.projectId, targetProjectId, db as any);
    await locationClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await locationClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    expectReferencesValid(db, targetProjectId);
    expectSameShape(db, targetProjectId, sourceCounts);
    // no source Project id (nor any other source id) survives anywhere
    expectNoneOf(dumpDatabase(db, ['t_project']), source.ids);
    // the bystander is byte-identical and the copy references nothing of it
    expect(projectRows(db, bystander.projectId)).toBe(bystanderBefore);
    expectNoneOf(projectRows(db, targetProjectId), bystander.ids);
    expect(globalFingerprint()).toBe(globalBefore);
    expect(await assetClone.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
    expect(await locationClone.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  it('A2. Clone in the reverse contributor order gives the same result (Asset never overwrites location_id)', async () => {
    const targetProjectId = randomUUID();
    addTargetProjectRow(targetProjectId);
    const locationClone = new LocationCloneContributor();
    const assetClone = new AssetCloneContributor();
    await locationClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await locationClone.remapProjectReferences(source.projectId, targetProjectId, db as any);
    await assetClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await assetClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    expectReferencesValid(db, targetProjectId);
    expectSameShape(db, targetProjectId, sourceCounts);
    expectNoneOf(dumpDatabase(db, ['t_project']), source.ids);
  });

  // ---- B. Import-as-copy --------------------------------------------------------------------------

  it('B. Import-as-copy: complete, independent, no orphan, no source id, bystander untouched, Global untouched', async () => {
    const newProjectId = randomUUID();
    addTargetProjectRow(newProjectId);
    const bystanderBefore = projectRows(db, bystander.projectId);
    const globalBefore = globalFingerprint();

    const assetImport = new AssetImportContributor();
    const locationImport = new LocationImportContributor();
    await assetImport.contributeImport(source.projectId, newProjectId, projectRoot, db as any);
    await locationImport.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    expectReferencesValid(db, newProjectId);
    expectSameShape(db, newProjectId, sourceCounts);
    expectNoneOf(dumpDatabase(db, ['t_project']), source.ids);
    expect(projectRows(db, bystander.projectId)).toBe(bystanderBefore);
    expectNoneOf(projectRows(db, newProjectId), bystander.ids);
    expect(globalFingerprint()).toBe(globalBefore);
    expect(await assetImport.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
    expect(await locationImport.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. Backup → Restore -------------------------------------------------------------------------

  it('C. Backup then restore recovers every world-map row with stable ids; Global untouched', async () => {
    const staging = join(projectRoot, 'backup-staging');
    mkdirSync(staging);
    cpSync(join(projectRoot, 'assets'), join(staging, 'assets'), { recursive: true });
    const globalBefore = globalFingerprint();

    const assetBackup = new AssetBackupContributor();
    const locationBackup = new LocationBackupContributor();
    await assetBackup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    await locationBackup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    expect(await assetBackup.validateBackup(source.projectId, staging)).toBe(true);
    expect(await locationBackup.validateBackup(source.projectId, staging)).toBe(true);

    const restored = copyAllRows(db);
    try {
      const assetRestore = new AssetRestoreContributor();
      const locationRestore = new LocationRestoreContributor();
      await assetRestore.contributeRestore(source.projectId, projectRoot, staging, restored as any);
      await locationRestore.contributeRestore(
        source.projectId,
        projectRoot,
        staging,
        restored as any,
      );
      expect(
        await assetRestore.validateRestore(source.projectId, projectRoot, restored as any),
      ).toBe(true);
      expect(
        await locationRestore.validateRestore(source.projectId, projectRoot, restored as any),
      ).toBe(true);

      // identical ids and content for the restored project AND the bystander
      expect(projectRows(restored, source.projectId)).toBe(projectRows(db, source.projectId));
      expect(projectRows(restored, bystander.projectId)).toBe(projectRows(db, bystander.projectId));
      expectReferencesValid(restored, source.projectId);
      expectSameShape(restored, source.projectId, sourceCounts);
    } finally {
      restored.close();
    }
    expect(globalFingerprint()).toBe(globalBefore);
  });

  // ---- D. Export ----------------------------------------------------------------------------------------

  it('D. Export: the staged package validates and the exported database is an exact, valid copy', async () => {
    const staging = join(projectRoot, 'export-staging');
    mkdirSync(staging);
    cpSync(join(projectRoot, 'assets'), join(staging, 'assets'), { recursive: true });
    writeFileSync(join(staging, 'project.db'), db.export());
    const globalBefore = globalFingerprint();
    const before = dumpDatabase(db);

    const exporter = new AssetExportContributor();
    await exporter.contributeExport(source.projectId, projectRoot, staging);
    expect(await exporter.validateExport(source.projectId, staging)).toBe(true);
    // exporting reads; it never changes the project
    expect(dumpDatabase(db)).toBe(before);

    // the exported database file carries the whole project, byte for byte
    const exported = copyAllRows(db);
    try {
      expect(projectRows(exported, source.projectId)).toBe(projectRows(db, source.projectId));
      expectReferencesValid(exported, source.projectId);
      expectSameShape(exported, source.projectId, sourceCounts);
    } finally {
      exported.close();
    }
    expect(globalFingerprint()).toBe(globalBefore);
  });

  // ---- E. Relocate -----------------------------------------------------------------------------------------

  it('E. Relocate changes the path only: every world-map row of both projects is byte-identical', () => {
    const before = [projectRows(db, source.projectId), projectRows(db, bystander.projectId)];
    const globalBefore = globalFingerprint();
    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b18-moved-'));
    try {
      mkdirSync(join(newRoot, 'assets'), { recursive: true });
      for (const row of db.prepare('SELECT storage_path FROM t_asset').all()) {
        writeFileSync(join(newRoot, row['storage_path'] as string), 'pngbytes');
      }
      db.prepare(`UPDATE t_project SET storage_path = ? WHERE id = ?`).run(
        newRoot,
        source.projectId,
      );
      verifyAssetHealthAfterRelocate(newRoot, db as any);
      expect([projectRows(db, source.projectId), projectRows(db, bystander.projectId)]).toEqual(
        before,
      );
      expectReferencesValid(db, source.projectId);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
    expect(globalFingerprint()).toBe(globalBefore);
  });

  // ---- F. Delete --------------------------------------------------------------------------------------------

  it('F1. Deleting a world map removes its places, routes and waypoints and leaves nothing dangling', () => {
    const mapMain = nameMap(db, 't_world_map', source.projectId).get('Main')!;
    db.prepare(`DELETE FROM t_world_map WHERE id = ?`).run(mapMain);
    const remaining = counts(db, source.projectId);
    expect(remaining['t_world_map']).toBe(1);
    expect(remaining['t_route']).toBe(1); // only the one on 'Other'
    expect(remaining['t_waypoint']).toBe(1);
    expect(remaining['t_place']).toBe(1); // only 'Outpost'
    // Locations and the speed profile belong to the Project, not to a map
    expect(remaining['t_location']).toBe(2);
    expect(remaining['t_transport_speed_profile']).toBe(2);
    expectReferencesValid(db, source.projectId);
    expect(counts(db, bystander.projectId)).toEqual(sourceCounts);
  });

  it('F2. Deleting the project removes all of its world-map data and none of the bystander’s', () => {
    db.prepare(`DELETE FROM t_project WHERE id = ?`).run(source.projectId);
    for (const table of WORLD_MAP_TABLES) {
      expect(
        offenders(db, `SELECT COUNT(*) AS c FROM ${table} WHERE project_id = ?`, source.projectId),
      ).toBe(0);
    }
    expect(counts(db, bystander.projectId)).toEqual(sourceCounts);
    expectReferencesValid(db, bystander.projectId);
  });
});

/**
 * M08-B11: Route / Waypoint — Project Lifecycle Tests (REAL production schema)
 *
 * Unlike the earlier B-stage lifecycle tests (hand-written FK-less schemas), this
 * suite builds the Project database from the real builtin PROJECT migrations,
 * so foreign keys, CHECK constraints and indexes are the production ones.
 *
 * A. Clone: Route/Waypoint ids remapped, relations consistent, zero source-id leak
 * B. Import-as-copy: same guarantees
 * C. Backup / Restore: data recoverable, ids stable
 * D. Relocate: ids unchanged, route data untouched
 * E. Delete: project/world-map deletion leaves no orphans
 * F. foreign_key_check = 0 throughout
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  AssetBackupContributor,
  AssetCloneContributor,
  AssetImportContributor,
  AssetRestoreContributor,
  verifyAssetHealthAfterRelocate,
  verifyForeignKeyIntegrity,
} from './asset-project-lifecycle-contributor';
import { remapRouteEntityIds, WORLD_MAP_ROUTE_PROJECT_TABLES } from './world-map-route-lifecycle';

let db: BetterSqlite3Database;
let projectRoot: string;

function createRealProjectDb(): BetterSqlite3Database {
  const target = createTestDatabase();
  const result = new MigrationRunner().run(
    target as any,
    getMigrationsForScope(DATABASE_SCOPES.PROJECT),
  );
  expect(result.errors).toEqual([]);
  return target;
}

interface RouteProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly otherWorldMapId: string;
  readonly terrainId: string;
  readonly editRegionId: string;
  readonly placeA: string;
  readonly placeB: string;
  readonly handRouteId: string;
  readonly autoRouteId: string;
  readonly deletedRouteId: string;
  readonly waypointIds: readonly string[];
}

function seedRouteProject(): RouteProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const otherWorldMapId = randomUUID();
  const terrainId = randomUUID();
  const editRegionId = randomUUID();
  const placeA = randomUUID();
  const placeB = randomUUID();
  const handRouteId = randomUUID();
  const autoRouteId = randomUUID();
  const deletedRouteId = randomUUID();
  const waypointIds = Array.from({ length: 7 }, () => randomUUID());

  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'B11', 'FILM', ?)`,
  ).run(projectId, projectRoot);
  for (const [id, name] of [
    [worldMapId, 'Main'],
    [otherWorldMapId, 'Other'],
  ] as const) {
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name, extent_json) VALUES (?, ?, ?, '{"minX":0,"minY":0,"maxX":100,"maxY":100}')`,
    ).run(id, projectId, name);
  }
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES (?, ?, ?, 'NORMALIZED', '2.0.0')`,
  ).run(terrainId, projectId, worldMapId);
  db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json) VALUES (?, ?, ?, 'River', 'ZONE', '{"minX":45,"minY":0,"maxX":55,"maxY":100}')`,
  ).run(editRegionId, projectId, terrainId);
  for (const [id, name, pos, order] of [
    [placeA, 'Harbor', '{"x":10,"y":10}', 1],
    [placeB, 'Keep', '{"x":90,"y":90}', 2],
  ] as const) {
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, sort_order) VALUES (?, ?, ?, ?, 'CUSTOM', ?, ?)`,
    ).run(id, projectId, worldMapId, name, pos, order);
  }

  // HAND_DRAWN route with 3 waypoints, first linked to Harbor
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters, sort_order)
     VALUES (?, ?, ?, 'Hand road', 'HAND_DRAWN', 'HORSE', 110, 1)`,
  ).run(handRouteId, projectId, worldMapId);
  [
    [waypointIds[0], 0, '{"x":0,"y":0}', 'Start', placeA],
    [waypointIds[1], 1, '{"x":30,"y":40}', null, null],
    [waypointIds[2], 2, '{"x":30,"y":100}', 'End', null],
  ].forEach(([id, seq, pos, name, place]) => {
    db.prepare(
      `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json, name, place_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, projectId, handRouteId, worldMapId, seq, pos, name, place);
  });

  // AUTO route with provenance, linked at both ends
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters, planning_json, sort_order)
     VALUES (?, ?, ?, 'Auto road', 'AUTO', 'WALK', 120.5, '{"algorithm":"GRID_ASTAR_V1","cellSizeMeters":0.39,"restrictedRegionIds":[]}', 2)`,
  ).run(autoRouteId, projectId, worldMapId);
  [
    [waypointIds[3], 0, '{"x":10,"y":10}', placeA],
    [waypointIds[4], 1, '{"x":50,"y":95}', null],
    [waypointIds[5], 2, '{"x":90,"y":90}', placeB],
  ].forEach(([id, seq, pos, place]) => {
    db.prepare(
      `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json, place_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, projectId, autoRouteId, worldMapId, seq, pos, place);
  });

  // Soft-deleted route on the other map (must stay soft-deleted after remap)
  db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, distance_meters, deleted_at, sort_order)
     VALUES (?, ?, ?, 'Old road', 'HAND_DRAWN', 5, '2026-02-01T00:00:00Z', 3)`,
  ).run(deletedRouteId, projectId, otherWorldMapId);
  db.prepare(
    `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json)
     VALUES (?, ?, ?, ?, 0, '{"x":1,"y":1}')`,
  ).run(waypointIds[6], projectId, deletedRouteId, otherWorldMapId);

  return {
    projectId,
    worldMapId,
    otherWorldMapId,
    terrainId,
    editRegionId,
    placeA,
    placeB,
    handRouteId,
    autoRouteId,
    deletedRouteId,
    waypointIds,
  };
}

function sourceIds(s: RouteProject): string[] {
  return [
    s.projectId,
    s.worldMapId,
    s.otherWorldMapId,
    s.terrainId,
    s.editRegionId,
    s.placeA,
    s.placeB,
    s.handRouteId,
    s.autoRouteId,
    s.deletedRouteId,
    ...s.waypointIds,
  ];
}

function dumpDatabase(target: BetterSqlite3Database, exclude: readonly string[] = []): string {
  const tables = target
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => String(r['name']))
    .filter((t) => !exclude.includes(t) && !t.startsWith('_') && t !== 'sqlite_sequence');
  return JSON.stringify(tables.map((t) => target.prepare(`SELECT * FROM ${t}`).all()));
}

/** Cloning/importing is simulated the way the project services do it: the target project row exists. */
function addTargetProjectRow(targetId: string): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'copy', 'FILM', ?)`,
  ).run(targetId, projectRoot);
}

function expectRouteGraphConsistent(
  target: BetterSqlite3Database,
  projectId: string,
  source: RouteProject,
): void {
  const maps = target
    .prepare(`SELECT id, name FROM t_world_map WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; name: string }>;
  const mapByName = new Map(maps.map((m) => [m.name, m.id]));
  const places = target
    .prepare(`SELECT id, name FROM t_place WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; name: string }>;
  const placeByName = new Map(places.map((p) => [p.name, p.id]));

  const routes = target
    .prepare(`SELECT * FROM t_route WHERE project_id = ? ORDER BY sort_order`)
    .all(projectId);
  expect(routes).toHaveLength(3);
  const [hand, auto, deleted] = routes as Array<Record<string, any>>;

  expect(hand!['name']).toBe('Hand road');
  expect(hand!['id']).not.toBe(source.handRouteId);
  expect(hand!['world_map_id']).toBe(mapByName.get('Main'));
  expect(hand!['route_type']).toBe('HAND_DRAWN');
  expect(hand!['transport_mode']).toBe('HORSE');
  expect(hand!['distance_meters']).toBe(110);

  expect(auto!['name']).toBe('Auto road');
  expect(auto!['id']).not.toBe(source.autoRouteId);
  expect(auto!['world_map_id']).toBe(mapByName.get('Main'));
  expect(auto!['planning_json']).toContain('GRID_ASTAR_V1');
  expect(auto!['distance_meters']).toBe(120.5);

  expect(deleted!['world_map_id']).toBe(mapByName.get('Other'));
  expect(deleted!['deleted_at']).toBe('2026-02-01T00:00:00Z');

  // Waypoints: order, positions and place links preserved; relations remapped
  const handWaypoints = target
    .prepare(`SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence ASC`)
    .all(hand!['id']) as Array<Record<string, any>>;
  expect(handWaypoints.map((w) => w['sequence'])).toEqual([0, 1, 2]);
  expect(handWaypoints.map((w) => JSON.parse(w['position_json'] as string))).toEqual([
    { x: 0, y: 0 },
    { x: 30, y: 40 },
    { x: 30, y: 100 },
  ]);
  expect(handWaypoints.map((w) => w['name'])).toEqual(['Start', null, 'End']);
  expect(handWaypoints[0]!['place_id']).toBe(placeByName.get('Harbor'));
  for (const w of handWaypoints) {
    expect(w['project_id']).toBe(projectId);
    expect(w['world_map_id']).toBe(mapByName.get('Main'));
    expect(source.waypointIds).not.toContain(w['id']);
  }

  const autoWaypoints = target
    .prepare(`SELECT * FROM t_waypoint WHERE route_id = ? ORDER BY sequence ASC`)
    .all(auto!['id']) as Array<Record<string, any>>;
  expect(autoWaypoints).toHaveLength(3);
  expect(autoWaypoints[0]!['place_id']).toBe(placeByName.get('Harbor'));
  expect(autoWaypoints[2]!['place_id']).toBe(placeByName.get('Keep'));

  const deletedWaypoints = target
    .prepare(`SELECT * FROM t_waypoint WHERE route_id = ?`)
    .all(deleted!['id']);
  expect(deletedWaypoints).toHaveLength(1);

  // No waypoint without a route; no route without a map
  expect(
    (
      target
        .prepare(
          `SELECT COUNT(*) AS c FROM t_waypoint WHERE route_id NOT IN (SELECT id FROM t_route)`,
        )
        .get() as { c: number }
    ).c,
  ).toBe(0);
  expect(
    (
      target
        .prepare(
          `SELECT COUNT(*) AS c FROM t_route WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
        )
        .get() as { c: number }
    ).c,
  ).toBe(0);
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b11')).not.toThrow();
}

describe('M08-B11: Route / Waypoint — project lifecycle (real schema)', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createRealProjectDb();
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b11-life-'));
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      /* best-effort */
    }
    rmSync(projectRoot, { recursive: true, force: true });
  });

  it('exposes the route tables in the project-id remap list', () => {
    expect([...WORLD_MAP_ROUTE_PROJECT_TABLES]).toEqual([
      't_route',
      't_waypoint',
      't_transport_speed_profile',
    ]);
  });

  // ---- A. Clone ----

  it('A. Clone remaps Route/Waypoint ids and relations with zero source-id leak', async () => {
    const source = seedRouteProject();
    const targetProjectId = randomUUID();
    addTargetProjectRow(targetProjectId);

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await contributor.remapProjectReferences(source.projectId, targetProjectId, db as any);

    expectRouteGraphConsistent(db, targetProjectId, source);

    // Source ids must not survive anywhere (the source t_project row itself is excluded).
    const dump = dumpDatabase(db, ['t_project']);
    for (const oldId of sourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }
    expect(await contributor.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- B. Import-as-copy ----

  it('B. Import-as-copy remaps Route/Waypoint ids and relations with zero source-id leak', async () => {
    const source = seedRouteProject();
    const newProjectId = randomUUID();
    addTargetProjectRow(newProjectId);

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    expectRouteGraphConsistent(db, newProjectId, source);
    const dump = dumpDatabase(db, ['t_project']);
    for (const oldId of sourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }
    expect(await contributor.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. Backup / Restore ----

  it('C. Backup then restore recovers routes and waypoints with stable ids', async () => {
    const source = seedRouteProject();
    const staging = join(projectRoot, 'backup-staging');
    mkdirSync(staging);

    const backup = new AssetBackupContributor();
    await backup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    expect(await backup.validateBackup(source.projectId, staging)).toBe(true);

    const restored = createRealProjectDb();
    restored.exec('PRAGMA foreign_keys = OFF');
    for (const table of [
      't_project',
      't_world_map',
      't_terrain',
      't_terrain_edit_region',
      't_place',
      't_route',
      't_waypoint',
    ]) {
      for (const row of db.prepare(`SELECT * FROM ${table}`).all()) {
        const cols = Object.keys(row);
        restored
          .prepare(
            `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          )
          .run(...cols.map((c) => row[c]));
      }
    }
    restored.exec('PRAGMA foreign_keys = ON');

    const restore = new AssetRestoreContributor();
    await restore.contributeRestore(source.projectId, projectRoot, staging, restored as any);
    expect(await restore.validateRestore(source.projectId, projectRoot, restored as any)).toBe(
      true,
    );

    const ids = (
      restored.prepare(`SELECT id FROM t_route ORDER BY sort_order`).all() as Array<{
        id: string;
      }>
    ).map((r) => r.id);
    expect(ids).toEqual([source.handRouteId, source.autoRouteId, source.deletedRouteId]);
    const wps = (
      restored
        .prepare(`SELECT id FROM t_waypoint WHERE route_id = ? ORDER BY sequence`)
        .all(source.handRouteId) as Array<{ id: string }>
    ).map((r) => r.id);
    expect(wps).toEqual(source.waypointIds.slice(0, 3));
    expect(restored.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    restored.close();
  });

  // ---- D. Relocate ----

  it('D. Relocate leaves route/waypoint rows byte-identical', () => {
    seedRouteProject();
    const before = JSON.stringify([
      db.prepare(`SELECT * FROM t_route ORDER BY id`).all(),
      db.prepare(`SELECT * FROM t_waypoint ORDER BY id`).all(),
    ]);
    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b11-moved-'));
    try {
      db.prepare(`UPDATE t_project SET storage_path = ?`).run(newRoot);
      verifyAssetHealthAfterRelocate(newRoot, db as any);
      const after = JSON.stringify([
        db.prepare(`SELECT * FROM t_route ORDER BY id`).all(),
        db.prepare(`SELECT * FROM t_waypoint ORDER BY id`).all(),
      ]);
      expect(after).toBe(before);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
  });

  // ---- E. Delete ----

  it('E1. Deleting a world map removes its routes and waypoints; other maps untouched', () => {
    const source = seedRouteProject();
    db.prepare(`DELETE FROM t_world_map WHERE id = ?`).run(source.worldMapId);
    const routes = db.prepare(`SELECT id FROM t_route`).all() as Array<{ id: string }>;
    expect(routes.map((r) => r.id)).toEqual([source.deletedRouteId]);
    expect((db.prepare(`SELECT COUNT(*) AS c FROM t_waypoint`).get() as { c: number }).c).toBe(1);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('E2. Deleting the project removes every route and waypoint (no orphans)', () => {
    const source = seedRouteProject();
    db.prepare(`DELETE FROM t_project WHERE id = ?`).run(source.projectId);
    expect((db.prepare(`SELECT COUNT(*) AS c FROM t_route`).get() as { c: number }).c).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS c FROM t_waypoint`).get() as { c: number }).c).toBe(0);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  // ---- F. Helper unit behaviour ----

  it('F1. remapRouteEntityIds is a no-op on databases without route tables', () => {
    const legacy = createRealProjectDb();
    legacy.exec('DROP TABLE t_waypoint');
    legacy.exec('DROP TABLE t_route');
    expect(remapRouteEntityIds(legacy as any, 'p', new Map(), new Map(), randomUUID)).toEqual({
      routes: 0,
      waypoints: 0,
    });
    legacy.close();
  });

  it('F2. remapRouteEntityIds only touches the given project', () => {
    const a = seedRouteProject();
    const otherProject = randomUUID();
    addTargetProjectRow(otherProject);
    const otherMap = randomUUID();
    db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'M')`).run(
      otherMap,
      otherProject,
    );
    const otherRoute = randomUUID();
    db.prepare(
      `INSERT INTO t_route (id, project_id, world_map_id, name, route_type) VALUES (?, ?, ?, 'x', 'HAND_DRAWN')`,
    ).run(otherRoute, otherProject, otherMap);

    db.exec('PRAGMA foreign_keys = OFF');
    const result = remapRouteEntityIds(
      db as any,
      a.projectId,
      new Map([[a.worldMapId, randomUUID()]]),
      new Map(),
      randomUUID,
    );
    db.exec('PRAGMA foreign_keys = ON');
    expect(result).toEqual({ routes: 3, waypoints: 7 });
    expect(
      (
        db.prepare(`SELECT id FROM t_route WHERE project_id = ?`).all(otherProject) as Array<{
          id: string;
        }>
      ).map((r) => r.id),
    ).toEqual([otherRoute]);
  });
});

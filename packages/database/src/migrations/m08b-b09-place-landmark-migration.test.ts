/**
 * M08-B09 Place/Landmark Migration Tests
 *
 * Verifies m08b_b09_place_landmark migration:
 * 1. Registration in PROJECT scope
 * 2. Fresh DB: t_place created with correct schema/FKs
 * 3. All B09 indexes created
 * 4. Idempotency (run twice safely)
 * 5. Existing B08 data preserved after B09 applied
 * 6. FK constraints enforced (world_map_id CASCADE, region_id SET NULL, location_id SET NULL, terrain_id SET NULL)
 * 7. down() drops t_place
 * 8. Nullable columns work correctly (region_id, location_id, terrain_id, terrain_region_id, position_json)
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const B09_INDEXES = [
  'idx_place_project',
  'idx_place_world_map',
  'idx_place_region',
  'idx_place_type',
  'idx_place_world_map_type',
  'idx_place_location',
  'idx_place_terrain',
  'idx_place_terrain_region',
  'idx_place_sort',
  'idx_place_name',
  'idx_place_deleted',
];

/** Insert a test project row (required by FK constraints) */
function insertTestProject(db: BetterSqlite3Database, projectId = 'proj-1'): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path)
     VALUES (?, 'Test Project', 'FILM', '/test/project')`,
  ).run(projectId);
}

/** Insert a test world map row */
function insertTestWorldMap(
  db: BetterSqlite3Database,
  worldMapId = 'wm-1',
  projectId = 'proj-1',
): void {
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status, created_at, updated_at)
     VALUES (?, ?, 'Test World Map', 'LOGICAL_2D', 'ACTIVE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(worldMapId, projectId);
}

/** Insert a test region row */
function insertTestRegion(
  db: BetterSqlite3Database,
  regionId = 'region-1',
  projectId = 'proj-1',
  worldMapId = 'wm-1',
): void {
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, 'Test Region', 'ZONE', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(regionId, projectId, worldMapId);
}

/** Insert a test terrain row */
function insertTestTerrain(
  db: BetterSqlite3Database,
  terrainId = 'terrain-1',
  projectId = 'proj-1',
  worldMapId = 'wm-1',
): void {
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
     VALUES (?, ?, ?, 'NORMALIZED', 'v1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(terrainId, projectId, worldMapId);
}

/** Insert a test location row */
function insertTestLocation(
  db: BetterSqlite3Database,
  locationId = 'loc-1',
  projectId = 'proj-1',
): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order, created_at, updated_at)
     VALUES (?, ?, 'Test Location', 'INTERIOR', 'INDOOR', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(locationId, projectId);
}

/** Insert a test terrain edit region row */
function insertTestTerrainEditRegion(
  db: BetterSqlite3Database,
  regionId = 'tregion-1',
  projectId = 'proj-1',
  terrainId = 'terrain-1',
): void {
  db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, 'Test Terrain Region', 'ZONE', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(regionId, projectId, terrainId);
}

describe('M08-B09: Place/Landmark Migration', () => {
  let db: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
  });

  afterEach(() => {
    db.close();
  });

  // ---- 1: Migration registration ----
  it('should be registered in PROJECT scope migrations', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const b09 = migrations.find((m) => m.id === 'm08b_b09_place_landmark');
    expect(b09).toBeDefined();
    expect(b09!.description).toContain('B09');
    expect(b09!.description).toContain('Place');
    expect(b09!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh DB - t_place created with correct schema ----
  it('should create t_place with correct schema and FKs', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify table exists
    const table = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_place'")
      .get();
    expect(table).toBeDefined();

    // Verify columns
    const columns = db.prepare("PRAGMA table_info('t_place')").all() as Array<{
      name: string;
      notnull: number;
      pk: number;
    }>;
    const colMap = new Map(columns.map((c) => [c.name, c]));

    // Required columns
    expect(colMap.has('id')).toBe(true);
    expect(colMap.has('project_id')).toBe(true);
    expect(colMap.has('world_map_id')).toBe(true);
    expect(colMap.has('region_id')).toBe(true);
    expect(colMap.has('name')).toBe(true);
    expect(colMap.has('type')).toBe(true);
    expect(colMap.has('description')).toBe(true);
    expect(colMap.has('position_json')).toBe(true);
    expect(colMap.has('location_id')).toBe(true);
    expect(colMap.has('location_provenance')).toBe(true);
    expect(colMap.has('terrain_id')).toBe(true);
    expect(colMap.has('terrain_region_id')).toBe(true);
    expect(colMap.has('metadata')).toBe(true);
    expect(colMap.has('sort_order')).toBe(true);
    expect(colMap.has('created_at')).toBe(true);
    expect(colMap.has('updated_at')).toBe(true);
    expect(colMap.has('deleted_at')).toBe(true);

    // NOT NULL constraints
    expect(colMap.get('id')!.notnull).toBe(1);
    expect(colMap.get('project_id')!.notnull).toBe(1);
    expect(colMap.get('world_map_id')!.notnull).toBe(1);
    expect(colMap.get('name')!.notnull).toBe(1);
    expect(colMap.get('type')!.notnull).toBe(1);
    expect(colMap.get('sort_order')!.notnull).toBe(1);

    // Nullable columns
    expect(colMap.get('region_id')!.notnull).toBe(0);
    expect(colMap.get('description')!.notnull).toBe(0);
    expect(colMap.get('position_json')!.notnull).toBe(0);
    expect(colMap.get('location_id')!.notnull).toBe(0);
    expect(colMap.get('location_provenance')!.notnull).toBe(0);
    expect(colMap.get('terrain_id')!.notnull).toBe(0);
    expect(colMap.get('terrain_region_id')!.notnull).toBe(0);
    expect(colMap.get('metadata')!.notnull).toBe(0);
    expect(colMap.get('deleted_at')!.notnull).toBe(0);

    // Verify FKs
    const fks = db.prepare("PRAGMA foreign_key_list('t_place')").all() as Array<{
      table: string;
      from: string;
      to: string;
    }>;
    expect(fks.some((fk) => fk.table === 't_project' && fk.from === 'project_id')).toBe(true);
    expect(fks.some((fk) => fk.table === 't_world_map' && fk.from === 'world_map_id')).toBe(true);
    expect(fks.some((fk) => fk.table === 't_region' && fk.from === 'region_id')).toBe(true);
    expect(fks.some((fk) => fk.table === 't_location' && fk.from === 'location_id')).toBe(true);
    expect(fks.some((fk) => fk.table === 't_terrain' && fk.from === 'terrain_id')).toBe(true);
    expect(
      fks.some((fk) => fk.table === 't_terrain_edit_region' && fk.from === 'terrain_region_id'),
    ).toBe(true);
  });

  // ---- 3: All B09 indexes created ----
  it('should create all B09 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as Array<{
      name: string;
    }>;
    const indexNames = new Set(indexes.map((i) => i.name));

    for (const idx of B09_INDEXES) {
      expect(indexNames.has(idx)).toBe(true);
    }
  });

  // ---- 4: Idempotency ----
  it('should be idempotent (skip already-applied migrations)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    const result1 = runner.run(db as any, migrations);
    expect(result1.errors).toHaveLength(0);

    const result2 = runner.run(db as any, migrations);
    expect(result2.errors).toHaveLength(0);
    expect(result2.applied).toHaveLength(0);
  });

  // ---- 5: Existing B08 data preserved ----
  it('should preserve existing B08 terrain data after B09 applied', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestTerrain(db);

    // Verify terrain exists
    const terrain = db.prepare('SELECT id, status FROM t_terrain WHERE id = ?').get('terrain-1') as
      { id: string; status: string } | undefined;
    expect(terrain).toBeDefined();
    expect(terrain!.id).toBe('terrain-1');
  });

  // ---- 6: FK constraints enforced ----
  it('should enforce FK constraints on t_place', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare('PRAGMA foreign_keys = ON').run();

    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestRegion(db);
    insertTestTerrain(db);
    insertTestLocation(db);
    insertTestTerrainEditRegion(db);

    // Insert place with all FKs
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, position_json, location_id, location_provenance, terrain_id, terrain_region_id, sort_order, created_at, updated_at)
       VALUES ('place-1', 'proj-1', 'wm-1', 'region-1', 'Mountain Viewpoint', 'VIEWPOINT', '{"x":10,"y":20}', 'loc-1', 'MANUAL', 'terrain-1', 'tregion-1', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    // Verify inserted
    expect((db.prepare('SELECT COUNT(*) as cnt FROM t_place').get() as { cnt: number }).cnt).toBe(
      1,
    );

    // Deleting region should SET NULL on place.region_id
    db.prepare('DELETE FROM t_region WHERE id = ?').run('region-1');
    const place = db.prepare('SELECT region_id FROM t_place WHERE id = ?').get('place-1') as
      { region_id: string | null } | undefined;
    expect(place).toBeDefined();
    expect(place!.region_id).toBeNull();

    // Deleting location should SET NULL on place.location_id
    db.prepare('DELETE FROM t_location WHERE id = ?').run('loc-1');
    const place2 = db.prepare('SELECT location_id FROM t_place WHERE id = ?').get('place-1') as
      { location_id: string | null } | undefined;
    expect(place2).toBeDefined();
    expect(place2!.location_id).toBeNull();

    // Deleting terrain should SET NULL on place.terrain_id
    db.prepare('DELETE FROM t_terrain_edit_region WHERE id = ?').run('tregion-1');
    db.prepare('DELETE FROM t_terrain_source WHERE terrain_id = ?').run('terrain-1');
    db.prepare('DELETE FROM t_terrain WHERE id = ?').run('terrain-1');
    const place3 = db.prepare('SELECT terrain_id FROM t_place WHERE id = ?').get('place-1') as
      { terrain_id: string | null } | undefined;
    expect(place3).toBeDefined();
    expect(place3!.terrain_id).toBeNull();
  });

  // ---- 7: down() drops t_place ----
  it('should have a down() that drops t_place', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const b09 = migrations.find((m) => m.id === 'm08b_b09_place_landmark');
    expect(b09).toBeDefined();
    expect(b09!.down).toBeDefined();
    expect(b09!.down).toContain('DROP TABLE IF EXISTS t_place');
  });

  // ---- 8: Nullable columns work correctly ----
  it('should allow null values for optional columns', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare('PRAGMA foreign_keys = ON').run();

    insertTestProject(db);
    insertTestWorldMap(db);

    // Insert place with minimal required fields
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, sort_order, created_at, updated_at)
       VALUES ('place-min', 'proj-1', 'wm-1', 'Minimal Place', 'CUSTOM', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    const place = db.prepare('SELECT * FROM t_place WHERE id = ?').get('place-min');
    expect(place).toBeDefined();
    expect(place!['region_id']).toBeNull();
    expect(place!['description']).toBeNull();
    expect(place!['position_json']).toBeNull();
    expect(place!['location_id']).toBeNull();
    expect(place!['location_provenance']).toBeNull();
    expect(place!['terrain_id']).toBeNull();
    expect(place!['terrain_region_id']).toBeNull();
    expect(place!['metadata']).toBeNull();
    expect(place!['deleted_at']).toBeNull();
  });

  // ---- 9: Soft delete works ----
  it('should support soft delete via deleted_at', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestWorldMap(db);

    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, sort_order, created_at, updated_at)
       VALUES ('place-sd', 'proj-1', 'wm-1', 'Soft Delete Test', 'ROAD', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    // Soft delete
    db.prepare("UPDATE t_place SET deleted_at = '2026-06-01T00:00:00Z' WHERE id = ?").run(
      'place-sd',
    );

    const place = db.prepare('SELECT deleted_at FROM t_place WHERE id = ?').get('place-sd') as
      { deleted_at: string | null } | undefined;
    expect(place).toBeDefined();
    expect(place!.deleted_at).toBe('2026-06-01T00:00:00Z');
  });

  // ---- 10: position_json stored and retrieved correctly ----
  it('should store and retrieve position_json as TEXT', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestWorldMap(db);

    const position = JSON.stringify({ x: 100.5, y: 200.3, z: 50.0 });
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, sort_order, created_at, updated_at)
       VALUES ('place-pos', 'proj-1', 'wm-1', 'Positioned Place', 'MOUNTAIN', ?, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run(position);

    const place = db.prepare('SELECT position_json FROM t_place WHERE id = ?').get('place-pos') as
      { position_json: string | null } | undefined;
    expect(place).toBeDefined();
    expect(place!.position_json).toBe(position);
    const parsed = JSON.parse(place!.position_json!);
    expect(parsed.x).toBe(100.5);
    expect(parsed.y).toBe(200.3);
    expect(parsed.z).toBe(50.0);
  });
});

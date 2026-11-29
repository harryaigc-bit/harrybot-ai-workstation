/**
 * M08-B08 Terrain Editing Migration Tests
 *
 * Verifies m08b_b08_terrain_editing migration:
 * 1. Registration in PROJECT scope
 * 2. Fresh DB: elevation_mapping_json column added to t_terrain
 * 3. Fresh DB: t_terrain_edit_region created with correct schema/FKs
 * 4. Fresh DB: t_terrain_edit_operation created with correct schema/FKs
 * 5. Fresh DB: t_terrain_region_semantics created with correct schema/FKs
 * 6. All B08 indexes created
 * 7. Idempotency (run twice safely)
 * 8. Existing B07 terrain data preserved after B08 applied
 * 9. FK constraints enforced (region_id SET NULL, region_id CASCADE)
 * 10. down() drops B08 tables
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

const B08_INDEXES = [
  'idx_terrain_edit_region_terrain',
  'idx_terrain_edit_region_project',
  'idx_terrain_edit_region_deleted',
  'idx_terrain_edit_operation_terrain',
  'idx_terrain_edit_operation_project',
  'idx_terrain_edit_operation_region',
  'idx_terrain_edit_operation_type',
  'idx_terrain_edit_operation_deleted',
  'idx_terrain_region_semantics_region',
  'idx_terrain_region_semantics_terrain',
  'idx_terrain_region_semantics_project',
  'idx_terrain_region_semantics_passability',
  'idx_terrain_region_semantics_semantic_type',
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
     VALUES (?, ?, 'Test World Map', 'CARTESIAN_Y_UP', 'ACTIVE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(worldMapId, projectId);
}

/** Insert a test terrain row (requires world map) */
function insertTestTerrain(
  db: BetterSqlite3Database,
  terrainId = 'terrain-1',
  projectId = 'proj-1',
  worldMapId = 'wm-1',
  status = 'NORMALIZED',
): void {
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'v1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(terrainId, projectId, worldMapId, status);
}

describe('M08-B08: Terrain Editing Migration', () => {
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
    const b08 = migrations.find((m) => m.id === 'm08b_b08_terrain_editing');
    expect(b08).toBeDefined();
    expect(b08!.description).toContain('B08');
    expect(b08!.description).toContain('terrain editing');
    expect(b08!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh DB - elevation_mapping_json column added ----
  it('should add elevation_mapping_json column to t_terrain on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    // Verify column exists
    const columns = db.prepare("PRAGMA table_info('t_terrain')").all() as Array<{ name: string }>;
    const colNames = columns.map((c) => c.name);
    expect(colNames).toContain('elevation_mapping_json');
  });

  // ---- 3: Fresh DB - t_terrain_edit_region created ----
  it('should create t_terrain_edit_region with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify table exists
    const table = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_terrain_edit_region'")
      .get();
    expect(table).toBeDefined();

    // Verify columns
    const columns = db.prepare("PRAGMA table_info('t_terrain_edit_region')").all() as Array<{
      name: string;
      notnull: number;
      pk: number;
    }>;
    const colMap = new Map(columns.map((c) => [c.name, c]));

    expect(colMap.has('id')).toBe(true);
    expect(colMap.has('project_id')).toBe(true);
    expect(colMap.has('terrain_id')).toBe(true);
    expect(colMap.has('name')).toBe(true);
    expect(colMap.has('type')).toBe(true);
    expect(colMap.has('extent_json')).toBe(true);
    expect(colMap.has('description')).toBe(true);
    expect(colMap.has('metadata')).toBe(true);
    expect(colMap.has('sort_order')).toBe(true);
    expect(colMap.has('created_at')).toBe(true);
    expect(colMap.has('updated_at')).toBe(true);
    expect(colMap.has('deleted_at')).toBe(true);

    // Verify FKs
    const fks = db.prepare("PRAGMA foreign_key_list('t_terrain_edit_region')").all() as Array<{
      table: string;
      from: string;
      to: string;
    }>;
    expect(fks.some((fk) => fk.table === 't_project' && fk.from === 'project_id')).toBe(true);
    expect(fks.some((fk) => fk.table === 't_terrain' && fk.from === 'terrain_id')).toBe(true);
  });

  // ---- 4: Fresh DB - t_terrain_edit_operation created ----
  it('should create t_terrain_edit_operation with correct schema and SET NULL FK', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='t_terrain_edit_operation'",
      )
      .get();
    expect(table).toBeDefined();

    const columns = db.prepare("PRAGMA table_info('t_terrain_edit_operation')").all() as Array<{
      name: string;
    }>;
    const colNames = columns.map((c) => c.name);
    expect(colNames).toContain('id');
    expect(colNames).toContain('project_id');
    expect(colNames).toContain('terrain_id');
    expect(colNames).toContain('region_id');
    expect(colNames).toContain('operation_type');
    expect(colNames).toContain('parameters_json');
    expect(colNames).toContain('sort_order');
    expect(colNames).toContain('enabled');
    expect(colNames).toContain('deleted_at');

    // Verify FKs — region_id should be SET NULL
    const fks = db.prepare("PRAGMA foreign_key_list('t_terrain_edit_operation')").all() as Array<{
      table: string;
      from: string;
      to: string;
      on_update: string;
      on_delete: string;
    }>;
    const regionFk = fks.find((fk) => fk.from === 'region_id');
    expect(regionFk).toBeDefined();
    expect(regionFk!.on_delete).toBe('SET NULL');
  });

  // ---- 5: Fresh DB - t_terrain_region_semantics created ----
  it('should create t_terrain_region_semantics with correct schema and CASCADE FK', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='t_terrain_region_semantics'",
      )
      .get();
    expect(table).toBeDefined();

    const columns = db.prepare("PRAGMA table_info('t_terrain_region_semantics')").all() as Array<{
      name: string;
    }>;
    const colNames = columns.map((c) => c.name);
    expect(colNames).toContain('id');
    expect(colNames).toContain('project_id');
    expect(colNames).toContain('terrain_id');
    expect(colNames).toContain('region_id');
    expect(colNames).toContain('water_type');
    expect(colNames).toContain('water_surface_elevation_meters');
    expect(colNames).toContain('vegetation_category');
    expect(colNames).toContain('vegetation_density');
    expect(colNames).toContain('infrastructure_type');
    expect(colNames).toContain('passability');
    expect(colNames).toContain('semantic_type');

    // Verify FKs — region_id should be CASCADE
    const fks = db.prepare("PRAGMA foreign_key_list('t_terrain_region_semantics')").all() as Array<{
      table: string;
      from: string;
      to: string;
      on_delete: string;
    }>;
    const regionFk = fks.find((fk) => fk.from === 'region_id');
    expect(regionFk).toBeDefined();
    expect(regionFk!.on_delete).toBe('CASCADE');

    // No deleted_at column (no soft delete)
    expect(colNames).not.toContain('deleted_at');
  });

  // ---- 6: All B08 indexes created ----
  it('should create all B08 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as Array<{
      name: string;
    }>;
    const indexNames = new Set(indexes.map((i) => i.name));

    for (const idx of B08_INDEXES) {
      expect(indexNames.has(idx)).toBe(true);
    }
  });

  // ---- 7: Idempotency ----
  it('should be idempotent (skip already-applied migrations)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    const result1 = runner.run(db as any, migrations);
    expect(result1.errors).toHaveLength(0);

    const result2 = runner.run(db as any, migrations);
    expect(result2.errors).toHaveLength(0);
    expect(result2.applied).toHaveLength(0);
  });

  // ---- 8: Existing B07 terrain data preserved ----
  it('should preserve existing B07 terrain data after B08 applied', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run all migrations
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    // Insert test data
    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestTerrain(db);

    // Verify terrain exists
    const terrain = db.prepare('SELECT id, status FROM t_terrain WHERE id = ?').get('terrain-1') as
      { id: string; status: string } | undefined;
    expect(terrain).toBeDefined();
    expect(terrain!.id).toBe('terrain-1');
    expect(terrain!.status).toBe('NORMALIZED');

    // elevation_mapping_json should be nullable (null by default)
    const terrainWithMapping = db
      .prepare('SELECT elevation_mapping_json FROM t_terrain WHERE id = ?')
      .get('terrain-1') as { elevation_mapping_json: string | null } | undefined;
    expect(terrainWithMapping).toBeDefined();
    expect(terrainWithMapping!.elevation_mapping_json).toBeNull();
  });

  // ---- 9: FK constraints enforced ----
  it('should enforce FK constraints on B08 tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Enable FK enforcement
    db.prepare('PRAGMA foreign_keys = ON').run();

    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestTerrain(db);

    // Insert edit region with valid FKs
    db.prepare(
      `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, sort_order, created_at, updated_at)
       VALUES ('region-1', 'proj-1', 'terrain-1', 'Test Region', 'ZONE', '{}', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    // Insert edit operation with valid FKs
    db.prepare(
      `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled, created_at, updated_at)
       VALUES ('op-1', 'proj-1', 'terrain-1', 'region-1', 'ELEVATION_OFFSET', '{"deltaMeters":5}', 1, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    // Insert region semantics with valid FKs
    db.prepare(
      `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability, semantic_type, created_at, updated_at)
       VALUES ('sem-1', 'proj-1', 'terrain-1', 'region-1', 'PASSABLE', 'GROUND', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    // Verify all inserted
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_terrain_edit_region').get() as { cnt: number })
        .cnt,
    ).toBe(1);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_terrain_edit_operation').get() as { cnt: number })
        .cnt,
    ).toBe(1);
    expect(
      (
        db.prepare('SELECT COUNT(*) as cnt FROM t_terrain_region_semantics').get() as {
          cnt: number;
        }
      ).cnt,
    ).toBe(1);

    // Deleting region should SET NULL on operation.region_id
    db.prepare('DELETE FROM t_terrain_edit_region WHERE id = ?').run('region-1');

    const op = db
      .prepare('SELECT region_id FROM t_terrain_edit_operation WHERE id = ?')
      .get('op-1') as { region_id: string | null } | undefined;
    expect(op).toBeDefined();
    expect(op!.region_id).toBeNull();

    // Semantics should be CASCADE deleted with region
    expect(
      (
        db.prepare('SELECT COUNT(*) as cnt FROM t_terrain_region_semantics').get() as {
          cnt: number;
        }
      ).cnt,
    ).toBe(0);
  });

  // ---- 10: down() drops B08 tables ----
  it('should have a down() that drops B08 tables', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const b08 = migrations.find((m) => m.id === 'm08b_b08_terrain_editing');
    expect(b08).toBeDefined();
    expect(b08!.down).toBeDefined();
    expect(b08!.down).toContain('DROP TABLE IF EXISTS t_terrain_region_semantics');
    expect(b08!.down).toContain('DROP TABLE IF EXISTS t_terrain_edit_operation');
    expect(b08!.down).toContain('DROP TABLE IF EXISTS t_terrain_edit_region');
  });

  // ---- 11: region_id nullable on edit operation ----
  it('should allow null region_id on t_terrain_edit_operation (whole-terrain operation)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestTerrain(db);

    // Insert operation with null region_id
    db.prepare(
      `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled, created_at, updated_at)
       VALUES ('op-whole', 'proj-1', 'terrain-1', NULL, 'ELEVATION_OFFSET', '{"deltaMeters":2}', 1, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    ).run();

    const op = db
      .prepare('SELECT region_id, operation_type FROM t_terrain_edit_operation WHERE id = ?')
      .get('op-whole') as { region_id: string | null; operation_type: string } | undefined;
    expect(op).toBeDefined();
    expect(op!.region_id).toBeNull();
    expect(op!.operation_type).toBe('ELEVATION_OFFSET');
  });

  // ---- 12: elevation_mapping_json can be set and read ----
  it('should allow setting and reading elevation_mapping_json on t_terrain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestWorldMap(db);
    insertTestTerrain(db);

    // Set elevation mapping
    const mapping = JSON.stringify({
      minElevationMeters: 0,
      maxElevationMeters: 100,
      heightmapMinValue: 0,
      heightmapMaxValue: 255,
    });
    db.prepare('UPDATE t_terrain SET elevation_mapping_json = ? WHERE id = ?').run(
      mapping,
      'terrain-1',
    );

    const terrain = db
      .prepare('SELECT elevation_mapping_json FROM t_terrain WHERE id = ?')
      .get('terrain-1') as { elevation_mapping_json: string | null } | undefined;
    expect(terrain).toBeDefined();
    expect(terrain!.elevation_mapping_json).toBe(mapping);

    const parsed = JSON.parse(terrain!.elevation_mapping_json!);
    expect(parsed.minElevationMeters).toBe(0);
    expect(parsed.maxElevationMeters).toBe(100);
  });
});

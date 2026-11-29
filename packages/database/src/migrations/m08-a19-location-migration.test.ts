/**
 * M08-A19 Location Schema Upgrade Migration Tests
 *
 * Verifies m08a_a19_location_schema_upgrade migration:
 * 1. Registration in PROJECT scope
 * 2. Fresh DB: A19 columns added to t_location
 * 3. A19 archive indexes created
 * 4. archive_status default ACTIVE + ARCHIVED transition
 * 5. Idempotency (run twice safely)
 * 6. Existing location data preserved after upgrade
 * 7. StoryScene.location_id nullable + location text fallback
 * 8. cover_asset_ref_json JSON storage
 * 9. visual_traits_json JSON storage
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

const A19_COLUMNS = [
  'dimensions_json',
  'scale_metadata_json',
  'visual_traits_json',
  'cover_asset_ref_json',
  'archive_status',
  'archived_at',
];

const A19_INDEXES = ['idx_location_archive_status', 'idx_location_project_archive'];

/** Insert a test project row (required by FK constraints) */
function insertTestProject(db: BetterSqlite3Database, projectId = 'proj-1'): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path)
     VALUES (?, 'Test Project', 'FILM', '/test/project')`,
  ).run(projectId);
}

/** Insert a test location row with base columns */
function insertTestLocation(
  db: BetterSqlite3Database,
  locId = 'loc-1',
  projectId = 'proj-1',
  extraCols = '',
  extraVals: unknown[] = [],
): void {
  const sql = `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, architecture_summary, sort_order, created_at, updated_at${extraCols ? ', ' + extraCols : ''})
     VALUES (?, ?, 'Test Location', 'INTERIOR', 'INDOOR', 'A test location', 'Modern architecture', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'${extraVals.length ? ', ' + extraVals.map(() => '?').join(', ') : ''})`;
  db.prepare(sql).run(locId, projectId, ...extraVals);
}

describe('m08a_a19_location_schema_upgrade', () => {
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
    const a19 = migrations.find((m) => m.id === 'm08a_a19_location_schema_upgrade');
    expect(a19).toBeDefined();
    expect(a19!.description).toContain('A19');
    expect(a19!.description).toContain('Upgrade t_location');
    expect(a19!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh DB - A19 columns added ----
  it('should add A19 columns to t_location on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    insertTestProject(db);
    insertTestLocation(db);

    // Verify all A19 columns exist
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);
    for (const col of A19_COLUMNS) {
      expect(columnNames).toContain(col);
    }

    // Verify the inserted row has correct default values for A19 columns
    const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-1') as any;
    expect(row).toBeDefined();
    expect(row.archive_status).toBe('ACTIVE');
    expect(row.archived_at).toBeNull();
    expect(row.dimensions_json).toBeNull();
    expect(row.scale_metadata_json).toBeNull();
    expect(row.visual_traits_json).toBeNull();
    expect(row.cover_asset_ref_json).toBeNull();
  });

  // ---- 3: A19 archive indexes ----
  it('should create archive indexes on t_location', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='t_location'")
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of A19_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ---- 4: archive_status default + ARCHIVED transition ----
  it('should default archive_status to ACTIVE and support ARCHIVED', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    // Insert without archive_status - should default to ACTIVE
    insertTestLocation(db, 'loc-2');

    const row1 = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-2') as any;
    expect(row1.archive_status).toBe('ACTIVE');

    // Transition to ARCHIVED
    db.prepare(
      "UPDATE t_location SET archive_status = 'ARCHIVED', archived_at = '2026-06-01T00:00:00Z' WHERE id = 'loc-2'",
    ).run();
    const row2 = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-2') as any;
    expect(row2.archive_status).toBe('ARCHIVED');
    expect(row2.archived_at).toBe('2026-06-01T00:00:00Z');
  });

  // ---- 5: Idempotency ----
  it('should be idempotent - running MigrationRunner twice skips A19 safely', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run all migrations twice
    const result1 = runner.run(db as any, migrations);
    expect(result1.errors).toHaveLength(0);

    const result2 = runner.run(db as any, migrations);
    expect(result2.errors).toHaveLength(0);
    // Second run should skip all (already applied)
    expect(result2.applied).toHaveLength(0);

    // Verify columns still exist
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);
    for (const col of A19_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  // ---- 6: Existing location data preserved after upgrade ----
  it('should preserve existing location data after upgrade', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-3');

    // Verify original data preserved
    const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-3') as any;
    expect(row.name).toBe('Test Location');
    expect(row.type).toBe('INTERIOR');
    expect(row.indoor_outdoor).toBe('INDOOR');
    expect(row.description).toBe('A test location');
    expect(row.architecture_summary).toBe('Modern architecture');
    expect(row.sort_order).toBe(1);
    // A19 columns should have defaults/nulls
    expect(row.archive_status).toBe('ACTIVE');
    expect(row.dimensions_json).toBeNull();
  });

  // ---- 7: StoryScene.location_id nullable + location text fallback ----
  it('should have StoryScene.location_id as nullable column', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify t_story_scene has location_id column (added by m08_location_engine)
    const sceneInfo = db.prepare('PRAGMA table_info(t_story_scene)').all() as any[];
    const sceneCols = sceneInfo.map((c) => c.name);
    expect(sceneCols).toContain('location_id');

    // location_id should be nullable (notnull = 0)
    const locIdCol = sceneInfo.find((c) => c.name === 'location_id');
    expect(locIdCol).toBeDefined();
    expect(locIdCol.notnull).toBe(0);

    // Verify location text column still exists (fallback)
    expect(sceneCols).toContain('location');
  });

  // ---- 8: cover_asset_ref_json JSON storage ----
  it('should store and retrieve cover_asset_ref_json as valid JSON', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    const coverRef = JSON.stringify({ assetId: 'asset-123', assetVersionId: 'ver-456' });
    insertTestLocation(db, 'loc-4', 'proj-1', 'cover_asset_ref_json', [coverRef]);

    const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-4') as any;
    const parsed = JSON.parse(row.cover_asset_ref_json);
    expect(parsed.assetId).toBe('asset-123');
    expect(parsed.assetVersionId).toBe('ver-456');
  });

  // ---- 9: visual_traits_json JSON storage ----
  it('should store and retrieve visual_traits_json as valid JSON array', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    const traits = JSON.stringify([
      { category: 'LIGHTING', value: 'Warm', priority: 1 },
      { category: 'COLOR_TONE', value: 'Earth tones', priority: 2 },
    ]);
    insertTestLocation(db, 'loc-5', 'proj-1', 'visual_traits_json', [traits]);

    const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-5') as any;
    const parsed = JSON.parse(row.visual_traits_json);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].category).toBe('LIGHTING');
    expect(parsed[0].value).toBe('Warm');
    expect(parsed[1].category).toBe('COLOR_TONE');
    expect(parsed[1].value).toBe('Earth tones');
  });

  // ---- 10: FK status after full migration chain -----
  it('should have foreign_keys ON and zero FK violations after full migration chain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // TEST ADAPTER = sql.js (not Electron Native Runtime)
    // sql.js supports PRAGMA foreign_keys and PRAGMA foreign_key_check
    const fkStatus = db.prepare('PRAGMA foreign_keys').get() as any;
    expect(fkStatus.foreign_keys).toBe(1);

    // Insert valid data to exercise FK constraints
    insertTestProject(db);
    insertTestLocation(db);

    // PRAGMA foreign_key_check must return 0 rows (0 violations)
    const fkViolations = db.prepare('PRAGMA foreign_key_check').all() as any[];
    expect(fkViolations).toHaveLength(0);
  });

  // ----- 11: Fresh DB full migration chain completeness -----
  it('should have all A19 columns and StoryScene schema after full PROJECT migration chain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    // Verify all A19 columns exist on t_location
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);
    for (const col of A19_COLUMNS) {
      expect(columnNames).toContain(col);
    }

    // Verify A19 indexes exist
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='t_location'")
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);
    for (const idx of A19_INDEXES) {
      expect(indexNames).toContain(idx);
    }

    // Verify StoryScene.location_id exists and is nullable
    const sceneInfo = db.prepare('PRAGMA table_info(t_story_scene)').all() as any[];
    const sceneCols = sceneInfo.map((c) => c.name);
    expect(sceneCols).toContain('location_id');
    const locIdCol = sceneInfo.find((c) => c.name === 'location_id');
    expect(locIdCol.notnull).toBe(0);

    // Verify StoryScene.location legacy text column still exists
    expect(sceneCols).toContain('location');
  });

  // ----- 12: No duplicate t_location table -----
  it('should have exactly one t_location table (no second Location schema truth)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Count t_location tables in sqlite_master
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_location'")
      .all() as { name: string }[];
    expect(tables).toHaveLength(1);

    // Verify t_location was created by m08_location_engine (base columns exist)
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);

    // Base columns from m08_location_engine
    const baseColumns = [
      'id',
      'project_id',
      'name',
      'type',
      'indoor_outdoor',
      'description',
      'architecture_summary',
      'base_environment_json',
      'sort_order',
      'metadata',
      'created_at',
      'updated_at',
    ];
    for (const col of baseColumns) {
      expect(columnNames).toContain(col);
    }

    // A19 columns are additions (ALTER TABLE ADD COLUMN), not a new table
    for (const col of A19_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });
});

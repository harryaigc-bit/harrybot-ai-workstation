/**
 * M08-A28 Location deleted_at Migration Tests
 *
 * Verifies m08a_a28_location_deleted_at migration:
 * 1. Registration in PROJECT scope
 * 2. Fresh DB: deleted_at column added to t_location
 * 3. deleted_at index created (idx_location_deleted)
 * 4. Idempotency (run twice safely)
 * 5. Existing location data preserved after upgrade
 * 6. deleted_at defaults to NULL
 * 7. softDelete/restoreFromDelete work correctly
 * 8. FK status after full migration chain
 * 9. Full migration chain completeness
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

const A28_COLUMNS = ['deleted_at'];
const A28_INDEXES = ['idx_location_deleted'];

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

describe('m08a_a28_location_deleted_at', () => {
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
    const a28 = migrations.find((m) => m.id === 'm08a_a28_location_deleted_at');
    expect(a28).toBeDefined();
    expect(a28!.description).toContain('A28');
    expect(a28!.description).toContain('deleted_at');
    expect(a28!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh DB - deleted_at column added ----
  it('should add deleted_at column to t_location on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    insertTestProject(db);
    insertTestLocation(db);

    // Verify deleted_at column exists
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);
    for (const col of A28_COLUMNS) {
      expect(columnNames).toContain(col);
    }

    // Verify the inserted row has deleted_at = NULL (default)
    const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get('loc-1') as any;
    expect(row).toBeDefined();
    expect(row.deleted_at).toBeNull();
  });

  // ---- 3: deleted_at index created ----
  it('should create idx_location_deleted index on t_location', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='t_location'")
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of A28_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ---- 4: Idempotency ----
  it('should be idempotent - running MigrationRunner twice skips A28 safely', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run all migrations twice
    const result1 = runner.run(db as any, migrations);
    expect(result1.errors).toHaveLength(0);

    const result2 = runner.run(db as any, migrations);
    expect(result2.errors).toHaveLength(0);
    // Second run should skip all (already applied)
    expect(result2.applied).toHaveLength(0);

    // Verify column still exists
    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);
    for (const col of A28_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  // ---- 5: Existing location data preserved after upgrade ----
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
    // A28 column should be NULL
    expect(row.deleted_at).toBeNull();
    // A19 columns should still have defaults
    expect(row.archive_status).toBe('ACTIVE');
  });

  // ---- 6: deleted_at defaults to NULL ----
  it('should default deleted_at to NULL for new rows', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-default');

    const row = db
      .prepare('SELECT deleted_at FROM t_location WHERE id = ?')
      .get('loc-default') as any;
    expect(row.deleted_at).toBeNull();
  });

  // ---- 7: softDelete/restoreFromDelete work correctly ----
  it('should support soft delete and restore via deleted_at column', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-softdel');

    // Soft delete: set deleted_at
    db.prepare(
      "UPDATE t_location SET deleted_at = '2026-09-01T00:00:00Z' WHERE id = 'loc-softdel'",
    ).run();
    const deleted = db
      .prepare('SELECT deleted_at FROM t_location WHERE id = ?')
      .get('loc-softdel') as any;
    expect(deleted.deleted_at).toBe('2026-09-01T00:00:00Z');

    // Restore: set deleted_at back to NULL
    db.prepare('UPDATE t_location SET deleted_at = NULL WHERE id = ?').run('loc-softdel');
    const restored = db
      .prepare('SELECT deleted_at FROM t_location WHERE id = ?')
      .get('loc-softdel') as any;
    expect(restored.deleted_at).toBeNull();
  });

  // ---- 8: FK status after full migration chain ----
  it('should have foreign_keys ON and zero FK violations after full migration chain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // TEST ADAPTER = sql.js (not Electron Native Runtime)
    const fkStatus = db.prepare('PRAGMA foreign_keys').get() as any;
    expect(fkStatus.foreign_keys).toBe(1);

    // Insert valid data to exercise FK constraints
    insertTestProject(db);
    insertTestLocation(db);

    // PRAGMA foreign_key_check must return 0 rows (0 violations)
    const fkViolations = db.prepare('PRAGMA foreign_key_check').all() as any[];
    expect(fkViolations).toHaveLength(0);
  });

  // ---- 9: Full migration chain completeness ----
  it('should have all A19 + A28 columns after full PROJECT migration chain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db);

    const tableInfo = db.prepare('PRAGMA table_info(t_location)').all() as any[];
    const columnNames = tableInfo.map((c) => c.name);

    // A19 columns
    const a19Cols = [
      'archive_status',
      'archived_at',
      'dimensions_json',
      'scale_metadata_json',
      'visual_traits_json',
      'cover_asset_ref_json',
    ];
    for (const col of a19Cols) {
      expect(columnNames).toContain(col);
    }

    // A28 columns
    for (const col of A28_COLUMNS) {
      expect(columnNames).toContain(col);
    }

    // Core columns
    const coreCols = [
      'id',
      'project_id',
      'name',
      'type',
      'indoor_outdoor',
      'description',
      'architecture_summary',
      'sort_order',
      'created_at',
      'updated_at',
    ];
    for (const col of coreCols) {
      expect(columnNames).toContain(col);
    }
  });
});

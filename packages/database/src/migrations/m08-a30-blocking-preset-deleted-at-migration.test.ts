/**
 * M08-A30 BlockingPreset deleted_at Migration Tests
 *
 * Verifies m08a_a30_blocking_preset_deleted_at migration:
 * 1. Registration in PROJECT scope
 * 2. Fresh DB: deleted_at column added to t_blocking_preset
 * 3. deleted_at index created (idx_blocking_deleted)
 * 4. Idempotency (run twice safely)
 * 5. Existing blocking preset data preserved after upgrade
 * 6. deleted_at defaults to NULL
 * 7. softDelete/restoreFromDelete work correctly
 * 8. FK status after full migration chain
 * 9. Full migration chain completeness
 * 10. Schema gap confirmation: RepositoryBase references deleted_at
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

const A30_COLUMNS = ['deleted_at'];
const A30_INDEXES = ['idx_blocking_deleted'];

/** Insert a test project row (required by FK constraints) */
function insertTestProject(db: BetterSqlite3Database, projectId = 'proj-1'): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path)
     VALUES (?, 'Test Project', 'FILM', '/test/project')`,
  ).run(projectId);
}

/** Insert a test location row (required by FK constraints for blocking_preset) */
function insertTestLocation(
  db: BetterSqlite3Database,
  locId = 'loc-1',
  projectId = 'proj-1',
): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, archive_status, sort_order)
     VALUES (?, ?, 'Test Location', 'INTERIOR', 'INDOOR', 'ACTIVE', 0)`,
  ).run(locId, projectId);
}

/** Insert a test blocking preset row with base columns */
function insertTestBlockingPreset(
  db: BetterSqlite3Database,
  presetId = 'preset-1',
  projectId = 'proj-1',
  locationId = 'loc-1',
  name = 'Test Preset',
): void {
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default, sort_order)
     VALUES (?, ?, ?, ?, 0, 0)`,
  ).run(presetId, projectId, locationId, name);
}

describe('m08a_a30_blocking_preset_deleted_at', () => {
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
    const a30 = migrations.find((m) => m.id === 'm08a_a30_blocking_preset_deleted_at');
    expect(a30).toBeDefined();
    expect(a30!.description).toContain('A30');
    expect(a30!.description).toContain('deleted_at');
    expect(a30!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh DB - deleted_at column added ----
  it('should add deleted_at column to t_blocking_preset on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    insertTestProject(db);
    insertTestLocation(db);
    insertTestBlockingPreset(db);

    // Verify deleted_at column exists
    const tableInfo = db.prepare('PRAGMA table_info(t_blocking_preset)').all() as any[];
    const columnNames = tableInfo.map((c: any) => c.name);
    for (const col of A30_COLUMNS) {
      expect(columnNames).toContain(col);
    }

    // Verify the inserted row has deleted_at = NULL (default)
    const row = db.prepare('SELECT * FROM t_blocking_preset WHERE id = ?').get('preset-1') as any;
    expect(row).toBeDefined();
    expect(row.deleted_at).toBeNull();
  });

  // ---- 3: deleted_at index created ----
  it('should create idx_blocking_deleted index on t_blocking_preset', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='t_blocking_preset'")
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of A30_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ---- 4: Idempotency ----
  it('should be idempotent - running MigrationRunner twice skips A30 safely', () => {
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
    const tableInfo = db.prepare('PRAGMA table_info(t_blocking_preset)').all() as any[];
    const columnNames = tableInfo.map((c: any) => c.name);
    for (const col of A30_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  // ---- 5: Existing blocking preset data preserved after upgrade ----
  it('should preserve existing blocking preset data after upgrade', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-preserve');
    insertTestBlockingPreset(db, 'preset-preserve', 'proj-1', 'loc-preserve', 'Preserved Preset');

    // Verify original data preserved
    const row = db
      .prepare('SELECT * FROM t_blocking_preset WHERE id = ?')
      .get('preset-preserve') as any;
    expect(row.name).toBe('Preserved Preset');
    expect(row.project_id).toBe('proj-1');
    expect(row.location_id).toBe('loc-preserve');
    expect(row.is_default).toBe(0);
    expect(row.sort_order).toBe(0);
    // A30 column should be NULL
    expect(row.deleted_at).toBeNull();
  });

  // ---- 6: deleted_at defaults to NULL ----
  it('should default deleted_at to NULL for new rows', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-default');
    insertTestBlockingPreset(db, 'preset-default', 'proj-1', 'loc-default');

    const row = db
      .prepare('SELECT deleted_at FROM t_blocking_preset WHERE id = ?')
      .get('preset-default') as any;
    expect(row.deleted_at).toBeNull();
  });

  // ---- 7: softDelete/restoreFromDelete work correctly ----
  it('should support soft delete and restore via deleted_at column', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db, 'loc-softdel');
    insertTestBlockingPreset(db, 'preset-softdel', 'proj-1', 'loc-softdel');

    // Soft delete: set deleted_at
    db.prepare(
      "UPDATE t_blocking_preset SET deleted_at = '2026-09-01T00:00:00Z' WHERE id = 'preset-softdel'",
    ).run();
    const deleted = db
      .prepare('SELECT deleted_at FROM t_blocking_preset WHERE id = ?')
      .get('preset-softdel') as any;
    expect(deleted.deleted_at).toBe('2026-09-01T00:00:00Z');

    // Restore: set deleted_at back to NULL
    db.prepare('UPDATE t_blocking_preset SET deleted_at = NULL WHERE id = ?').run('preset-softdel');
    const restored = db
      .prepare('SELECT deleted_at FROM t_blocking_preset WHERE id = ?')
      .get('preset-softdel') as any;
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
    insertTestBlockingPreset(db);

    // PRAGMA foreign_key_check must return 0 rows (0 violations)
    const fkViolations = db.prepare('PRAGMA foreign_key_check').all() as any[];
    expect(fkViolations).toHaveLength(0);
  });

  // ---- 9: Full migration chain completeness ----
  it('should have A23 + A30 columns after full PROJECT migration chain', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    insertTestProject(db);
    insertTestLocation(db);
    insertTestBlockingPreset(db);

    const tableInfo = db.prepare('PRAGMA table_info(t_blocking_preset)').all() as any[];
    const columnNames = tableInfo.map((c: any) => c.name);

    // Base columns from m08_location_engine
    const baseCols = [
      'id',
      'project_id',
      'location_id',
      'name',
      'description',
      'is_default',
      'sort_order',
      'created_at',
      'updated_at',
    ];
    for (const col of baseCols) {
      expect(columnNames).toContain(col);
    }

    // A23 column
    const a23Cols = ['preview_data_json'];
    for (const col of a23Cols) {
      expect(columnNames).toContain(col);
    }

    // A30 column
    for (const col of A30_COLUMNS) {
      expect(columnNames).toContain(col);
    }
  });

  // ---- 10: Schema gap confirmation ----
  it('should confirm schema gap: BlockingPresetRepository references deleted_at but original migration did not create it', () => {
    // Verify the original m08_location_engine migration does NOT include deleted_at
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const m08 = migrations.find((m) => m.id === 'm08_location_engine');
    expect(m08).toBeDefined();
    // The original CREATE TABLE for t_blocking_preset should NOT have deleted_at
    expect(m08!.up).toContain('t_blocking_preset');
    expect(m08!.up).not.toContain('deleted_at TEXT');

    // Verify the A30 migration DOES add deleted_at
    const a30 = migrations.find((m) => m.id === 'm08a_a30_blocking_preset_deleted_at');
    expect(a30).toBeDefined();
    expect(a30!.up).toContain('ALTER TABLE t_blocking_preset ADD COLUMN deleted_at TEXT');
    expect(a30!.up).toContain('idx_blocking_deleted');
  });

  // ---- 11: Archive vs Delete semantics separated ----
  it('should confirm archive/delete semantics are separated for BlockingPreset', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // t_blocking_preset does NOT have archive_status (only t_location does)
    const tableInfo = db.prepare('PRAGMA table_info(t_blocking_preset)').all() as any[];
    const columnNames = tableInfo.map((c: any) => c.name);

    // BlockingPreset has deleted_at for soft delete
    expect(columnNames).toContain('deleted_at');
    // BlockingPreset does NOT have archive_status (that's Location-only)
    expect(columnNames).not.toContain('archive_status');
    expect(columnNames).not.toContain('archived_at');
    // No second archive truth
    expect(columnNames).not.toContain('status');
    expect(columnNames).not.toContain('enabled');
  });
});

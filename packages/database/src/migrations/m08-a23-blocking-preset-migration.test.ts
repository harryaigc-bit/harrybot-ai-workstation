/**
 * M08-A23 BlockingPreset Migration Tests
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

const A23_SUBTABLES = [
  't_blocking_participant_slot',
  't_blocking_actor_mark',
  't_blocking_movement_path',
  't_blocking_action_axis',
  't_blocking_camera_setup',
  't_blocking_interaction_point',
  't_blocking_impact_point',
];
describe('m08a_a23_blocking_preset_upgrade', () => {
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

  //---- 1: Registration -----
  it('should have m08a_a23_blocking_preset_upgrade migration in PROJECT scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const a23 = migrations.find((m) => m.id === 'm08a_a23_blocking_preset_upgrade');
    expect(a23).toBeDefined();
    expect(a23!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  //---- 2: Fresh DB - all A23 tables created -----
  it('should create preview_data_json column and 7 sub-tables on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);
    expect(result.errors).toHaveLength(0);

    const tables = db
      .prepare('SELECT name FROM sqlite_master WHERE type="table" ORDER BY name')
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of A23_SUBTABLES) {
      expect(tableNames).toContain(table);
    }
    expect(tableNames).toContain('t_blocking_preset');

    const columns = db.prepare('PRAGMA table_info(t_blocking_preset)').all() as { name: string }[];
    const columnNames = columns.map((c) => c.name);
    expect(columnNames).toContain('preview_data_json');
  });

  //---- 3: FK CASCADE delete -----
  it('should cascade delete sub-table rows when preset is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);
    db.prepare('PRAGMA foreign_keys = ON').run();

    db.prepare('INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)').run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('loc-1', 'proj-1', 'Test Location', 'INTERIOR', 'INDOOR', 0);
    db.prepare(
      'INSERT INTO t_blocking_preset (id, project_id, location_id, name, sort_order) VALUES (?, ?, ?, ?, ?)',
    ).run('preset-1', 'proj-1', 'loc-1', 'Test Preset', 0);
    db.prepare(
      'INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, ?)',
    ).run('slot-1', 'preset-1', 'SLOT-A', 'Actor A', 0);
    db.prepare(
      'INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('mark-1', 'preset-1', 'SLOT-A', 'START', 1.0, 2.0, 3.0, 0, 0, 0, 0);

    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_blocking_participant_slot').get() as any).cnt,
    ).toBe(1);
    expect((db.prepare('SELECT COUNT(*) as cnt FROM t_blocking_actor_mark').get() as any).cnt).toBe(
      1,
    );

    db.prepare('DELETE FROM t_blocking_preset WHERE id = ?').run('preset-1');

    for (const table of A23_SUBTABLES) {
      const row = db.prepare('SELECT COUNT(*) as cnt FROM ' + table).get() as any;
      expect(row.cnt).toBe(0);
    }
  });

  //---- 4: PRAGMA foreign_key_check -----
  it('should have no FK violations after migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);
    const violations = db.prepare('PRAGMA foreign_key_check').all();
    expect(violations).toHaveLength(0);
  });

  //---- 5: Idempotent -----
  it('should be idempotent', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result1 = runner.run(db as any, migrations);
    expect(result1.errors).toHaveLength(0);
    const result2 = runner.run(db as any, migrations);
    expect(result2.applied).toHaveLength(0);
    expect(result2.errors).toHaveLength(0);
  });

  //---- 6: Existing DB upgrade -----
  it('should preserve A19 t_blocking_preset data through A23 upgrade', () => {
    const runner = new MigrationRunner();
    const allMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const preA23 = allMigrations.filter((m) => !m.id.startsWith('m08a_a23'));
    const result1 = runner.run(db as any, preA23);
    expect(result1.errors).toHaveLength(0);

    db.prepare('INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)').run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('loc-1', 'proj-1', 'Test Location', 'INTERIOR', 'INDOOR', 0);
    db.prepare(
      'INSERT INTO t_blocking_preset (id, project_id, location_id, name, sort_order) VALUES (?, ?, ?, ?, ?)',
    ).run('preset-1', 'proj-1', 'loc-1', 'A19 Preset', 0);

    const a23Only = allMigrations.filter((m) => m.id === 'm08a_a23_blocking_preset_upgrade');
    const result2 = runner.run(db as any, a23Only);
    expect(result2.applied).toHaveLength(1);
    expect(result2.errors).toHaveLength(0);

    const row = db
      .prepare('SELECT * FROM t_blocking_preset WHERE id = ?')
      .get('preset-1') as Record<string, unknown>;
    expect(row['name']).toBe('A19 Preset');
    expect(row['preview_data_json']).toBeNull();
  });
});

/**
 * A37 Migration Verification Tests
 *
 * Verifies migration integrity across all database scopes:
 * 1. GLOBAL scope: fresh DB → all tables created, idempotent re-run
 * 2. PROJECT scope: fresh DB → all tables created, idempotent re-run
 * 3. APP_REGISTRY scope: fresh DB → all tables created
 * 4. Schema version tracking in _migrations table
 * 5. FK enforcement after migration
 * 6. Data preservation across migration re-runs
 * 7. Cross-scope independence (GLOBAL tables not in PROJECT DB, etc.)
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

// Key tables per scope (not exhaustive, but covers critical ones)
const GLOBAL_TABLES = [
  't_database_entry',
  't_database_entry_tag',
  't_facs_unit',
  't_facs_extension',
  't_facs_extension_set',
  't_facs_extension_item',
  't_expression',
  't_expression_au',
  't_expression_phase',
  't_expression_phase_au',
  't_expression_asset_reference',
  't_expression_action',
  't_action',
  't_action_asset_reference',
  't_action_body_part',
  't_action_participant_slot',
  't_action_phase',
  't_dialogue_case',
  't_dialogue_turn',
  't_dialogue_participant_slot',
  't_global_scene_template',
  't_character_expression_reference',
  't_character_expression_snapshot',
  't_database_entry_asset_ref',
  't_database_entry_version',
  't_template_spatial_anchor',
  't_template_blocking_preset',
];

const PROJECT_TABLES = [
  't_project',
  't_project_ai_settings',
  't_asset',
  't_asset_version',
  't_asset_reference',
  't_asset_tag',
  't_asset_link',
  't_character_collection',
  't_character',
  't_character_state',
  't_story',
  't_story_act',
  't_story_sequence',
  't_story_scene',
  't_story_beat',
  't_scene_character_reference',
  't_script_document',
  't_script_block',
  't_script_reference',
  't_script_version',
  't_location',
  't_scene_environment_state',
  't_spatial_anchor',
  't_blocking_preset',
  't_blocking_participant_slot',
  't_database_entry_binding_snapshot',
];

const APP_REGISTRY_TABLES = [
  't_registered_project',
  't_app_setting',
  't_ai_provider_profile',
  't_ai_model_profile',
  't_credential_reference',
];

describe('A37 Migration Verification', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  // ========================================================================
  // 1. GLOBAL Scope
  // ========================================================================

  describe('GLOBAL scope migrations', () => {
    let db: BetterSqlite3Database;

    beforeEach(() => {
      db = createTestDatabase();
    });

    afterEach(() => {
      db.close();
    });

    it('should create all GLOBAL tables on fresh DB', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      const result = runner.run(db as any, migrations);

      // Report migration errors for debugging
      if (result.errors.length > 0) {
        const errorDetails = result.errors.map((e) => `${e.migrationId}: ${e.message}`).join('\n');
        throw new Error(
          `Migration errors:\n${errorDetails}\n\nApplied: ${result.applied.map((m) => m.id).join(', ')}\nSkipped: ${result.skipped.map((m) => m.id).join(', ')}`,
        );
      }

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      for (const table of GLOBAL_TABLES) {
        expect(tables).toContain(table);
      }
    });

    it('should record migrations in _migrations table', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      runner.run(db as any, migrations);

      const recorded = db
        .prepare('SELECT id FROM _migrations ORDER BY id')
        .all()
        .map((r: any) => r.id);

      expect(recorded.length).toBeGreaterThan(0);
      // Each migration should be recorded
      for (const m of migrations) {
        expect(recorded).toContain(m.id);
      }
    });

    it('should be idempotent — re-running migrations is safe', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);

      // First run
      runner.run(db as any, migrations);
      const tablesAfterFirst = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all().length;

      // Insert test data
      db.prepare(
        'INSERT INTO t_database_entry (id, category, name, source_identity) VALUES (?, ?, ?, ?)',
      ).run('test-entry-1', 'EXPRESSION', 'Test Entry', 'USER_CREATED');

      // Second run — should not fail, should not lose data
      runner.run(db as any, migrations);

      const tablesAfterSecond = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all().length;
      expect(tablesAfterSecond).toBe(tablesAfterFirst);

      // Data should be preserved
      const entry = db.prepare('SELECT * FROM t_database_entry WHERE id = ?').get('test-entry-1');
      expect(entry).toBeDefined();
      expect((entry as any).name).toBe('Test Entry');
    });

    it('should have foreign_keys enabled after migration', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      runner.run(db as any, migrations);

      const result = db.prepare('PRAGMA foreign_keys').get();
      expect((result as any).foreign_keys).toBe(1);
    });

    it('should enforce FK constraints after migration', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      runner.run(db as any, migrations);

      // Insert a valid entry first
      db.prepare(
        'INSERT INTO t_database_entry (id, category, name, source_identity) VALUES (?, ?, ?, ?)',
      ).run('entry-for-fk', 'EXPRESSION', 'FK Test', 'USER_CREATED');

      // FK violation: tag referencing non-existent entry
      expect(() => {
        db.prepare(
          'INSERT INTO t_database_entry_tag (id, entry_id, tag, namespace) VALUES (?, ?, ?, ?)',
        ).run('tag-fk', 'non-existent-entry', 'test', 'default');
      }).toThrow();

      // Valid FK: tag referencing existing entry
      expect(() => {
        db.prepare(
          'INSERT INTO t_database_entry_tag (id, entry_id, tag, namespace) VALUES (?, ?, ?, ?)',
        ).run('tag-ok', 'entry-for-fk', 'test', 'default');
      }).not.toThrow();
    });

    it('should have indexes on critical columns', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      runner.run(db as any, migrations);

      const indexes = db
        .prepare("SELECT name FROM sqlite_master WHERE type='index' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      // Verify key indexes exist
      expect(indexes).toContain('idx_db_entry_category');
      expect(indexes).toContain('idx_db_entry_name');
      expect(indexes).toContain('idx_facs_unit_au');
      expect(indexes).toContain('idx_expr_au_expression');
    });
  });

  // ========================================================================
  // 2. PROJECT Scope
  // ========================================================================

  describe('PROJECT scope migrations', () => {
    let db: BetterSqlite3Database;

    beforeEach(() => {
      db = createTestDatabase();
    });

    afterEach(() => {
      db.close();
    });

    it('should create all PROJECT tables on fresh DB', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      runner.run(db as any, migrations);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      for (const table of PROJECT_TABLES) {
        expect(tables).toContain(table);
      }
    });

    it('should be idempotent — re-running PROJECT migrations is safe', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

      runner.run(db as any, migrations);
      const tableCountAfterFirst = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all().length;

      // Second run
      runner.run(db as any, migrations);

      const tableCountAfterSecond = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all().length;
      expect(tableCountAfterSecond).toBe(tableCountAfterFirst);
    });

    it('should NOT contain GLOBAL tables in PROJECT DB', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      runner.run(db as any, migrations);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      // GLOBAL-specific tables should NOT be in PROJECT DB
      expect(tables).not.toContain('t_database_entry');
      expect(tables).not.toContain('t_expression');
      expect(tables).not.toContain('t_facs_unit');
    });
  });

  // ========================================================================
  // 3. APP_REGISTRY Scope
  // ========================================================================

  describe('APP_REGISTRY scope migrations', () => {
    let db: BetterSqlite3Database;

    beforeEach(() => {
      db = createTestDatabase();
    });

    afterEach(() => {
      db.close();
    });

    it('should create all APP_REGISTRY tables on fresh DB', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
      runner.run(db as any, migrations);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      for (const table of APP_REGISTRY_TABLES) {
        expect(tables).toContain(table);
      }
    });

    it('should NOT contain GLOBAL or PROJECT tables in APP_REGISTRY DB', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
      runner.run(db as any, migrations);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      expect(tables).not.toContain('t_database_entry');
      expect(tables).not.toContain('t_project');
      expect(tables).not.toContain('t_asset');
    });
  });

  // ========================================================================
  // 4. Cross-Scope Independence
  // ========================================================================

  describe('Cross-scope independence', () => {
    it('should have different table sets for GLOBAL vs PROJECT vs APP_REGISTRY', () => {
      // GLOBAL
      const globalDb = createTestDatabase();
      const globalRunner = new MigrationRunner();
      globalRunner.run(globalDb as any, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
      const globalTables = globalDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      // PROJECT
      const projectDb = createTestDatabase();
      const projectRunner = new MigrationRunner();
      projectRunner.run(projectDb as any, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
      const projectTables = projectDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      // APP_REGISTRY
      const appDb = createTestDatabase();
      const appRunner = new MigrationRunner();
      appRunner.run(appDb as any, getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY));
      const appTables = appDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r: any) => r.name);

      // _migrations and sqlite internals are shared
      const globalOnly = globalTables.filter((t) => !t.startsWith('_') && !t.startsWith('sqlite'));
      const projectOnly = projectTables.filter(
        (t) => !t.startsWith('_') && !t.startsWith('sqlite'),
      );
      const appOnly = appTables.filter((t) => !t.startsWith('_') && !t.startsWith('sqlite'));

      // GLOBAL should have t_database_entry, PROJECT should not
      expect(globalOnly).toContain('t_database_entry');
      expect(projectOnly).not.toContain('t_database_entry');

      // PROJECT should have t_project, GLOBAL should not
      expect(projectOnly).toContain('t_project');
      expect(globalOnly).not.toContain('t_project');

      // APP_REGISTRY should have t_registered_project, others should not
      expect(appOnly).toContain('t_registered_project');
      expect(globalOnly).not.toContain('t_registered_project');
      expect(projectOnly).not.toContain('t_registered_project');

      globalDb.close();
      projectDb.close();
      appDb.close();
    });
  });

  // ========================================================================
  // 5. Schema Version Tracking
  // ========================================================================

  describe('Schema version tracking', () => {
    let db: BetterSqlite3Database;

    beforeEach(() => {
      db = createTestDatabase();
    });

    afterEach(() => {
      db.close();
    });

    it('should track each migration with id and timestamp in _migrations', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      runner.run(db as any, migrations);

      const rows = db.prepare('SELECT id, applied_at FROM _migrations ORDER BY applied_at').all();

      expect(rows.length).toBe(migrations.length);
      for (const row of rows as any[]) {
        expect(row.id).toBeDefined();
        expect(row.applied_at).toBeDefined();
        expect(typeof row.id).toBe('string');
        expect(typeof row.applied_at).toBe('string');
      }
    });

    it('should not re-apply already-applied migrations', () => {
      const runner = new MigrationRunner();
      const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);

      // First run
      runner.run(db as any, migrations);
      const firstCount = (db.prepare('SELECT COUNT(*) as cnt FROM _migrations').get() as any).cnt;

      // Second run
      runner.run(db as any, migrations);
      const secondCount = (db.prepare('SELECT COUNT(*) as cnt FROM _migrations').get() as any).cnt;

      // Should not double-record
      expect(secondCount).toBe(firstCount);
    });
  });
});

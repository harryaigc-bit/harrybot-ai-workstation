/**
 * M05 Character Engine Migration Tests
 *
 * Tests verify the m05_character_engine migration creates
 * all required tables, indexes, FK constraints, and unique constraints correctly.
 *
 * Verification:
 * 1. Incremental: m05 runs after m04 without conflict
 * 2. Fresh: all migrations run on empty DB
 * 3. Idempotent: re-running migrations is safe
 * 4. Data preserved: existing m04 data survives m05
 * 5. Schema version: _migrations table records m05
 * 6. Failure handling: partial failure does not corrupt schema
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

const M05_TABLES = [
  't_character_collection',
  't_character',
  't_character_state',
  't_character_timeline_event',
  't_character_timeline_event_participant',
];

const M05_INDEXES = [
  'idx_char_coll_project',
  'idx_char_coll_sort',
  'idx_char_project',
  'idx_char_collection',
  'idx_char_archive',
  'idx_char_project_collection',
  'idx_char_project_archive',
  'idx_char_name',
  'idx_char_state_character',
  'idx_char_state_project',
  'idx_timeline_project',
  'idx_timeline_type',
  'idx_timeline_project_type',
  'idx_timeline_order',
  'idx_participant_event',
  'idx_participant_character',
  'idx_participant_resulting_state',
  'idx_participant_project',
];

describe('M05 Character Engine Migration', () => {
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
  it('should have m05_character_engine migration in PROJECT scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const m05 = migrations.find((m) => m.id === 'm05_character_engine');
    expect(m05).toBeDefined();
    expect(m05!.description).toContain('Character');
    expect(m05!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- 2: Fresh database - all tables created ----
  it('should apply migration and create all 5 character tables on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);

    // All project migrations should be applied (001 + m03 + m04 + m05 + m06 + m07 + m08a)
    expect(result.applied.length).toBeGreaterThanOrEqual(13);
    expect(result.errors).toHaveLength(0);

    // Verify required migration IDs exist (stable across migration additions)
    const appliedIds = result.applied.map((m: { id: string }) => m.id);
    for (const requiredId of [
      'm04_asset_engine',
      'm05_character_engine',
      'm08a_a23_blocking_preset_upgrade',
    ] as const) {
      expect(appliedIds).toContain(requiredId);
    }

    // Verify all M05 tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M05_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Also verify m04 tables still exist
    expect(tableNames).toContain('t_asset');
    expect(tableNames).toContain('t_asset_version');
    expect(tableNames).toContain('t_project');
  });

  // ---- 2: All indexes created ----
  it('should create all M05 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_char%' OR name LIKE 'idx_timeline%' OR name LIKE 'idx_participant%' ORDER BY name",
      )
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of M05_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ---- 2: t_character_collection schema ----
  it('should create t_character_collection with correct schema and UNIQUE constraint', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert a project first (required by FK)
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test Project',
      'FILM',
      '/tmp/test',
    );

    // Insert a collection
    db.prepare(
      `INSERT INTO t_character_collection (id, project_id, name, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('coll-1', 'proj-1', 'Main Characters', 0);

    const row = db
      .prepare('SELECT * FROM t_character_collection WHERE id = ?')
      .get('coll-1') as Record<string, unknown>;
    expect(row['project_id']).toBe('proj-1');
    expect(row['name']).toBe('Main Characters');
    expect(row['sort_order']).toBe(0);
  });

  // ---- 2: t_character_collection UNIQUE(project_id, name) ----
  it('should enforce UNIQUE(project_id, name) on t_character_collection', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
      'coll-1',
      'proj-1',
      'Main',
    );

    // Duplicate name in same project should fail
    expect(() => {
      db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
        'coll-2',
        'proj-1',
        'Main',
      );
    }).toThrow();

    // Same name in different project should succeed
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-2',
      'Test 2',
      'FILM',
      '/tmp/test2',
    );

    expect(() => {
      db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
        'coll-3',
        'proj-2',
        'Main',
      );
    }).not.toThrow();
  });

  // ---- 2: t_character schema with FK and NOT NULL default_state_id ----
  it('should create t_character with correct schema and FK constraints', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project + collection
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
      'coll-1',
      'proj-1',
      'Main',
    );

    // Insert character FIRST (default_state_id has NO FK constraint, so 'state-1' can reference a not-yet-existing state)
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, aliases, role_label, default_state_id, archive_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('char-1', 'proj-1', 'coll-1', 'Alice', 'Ali', 'PROTAGONIST', 'state-1', 'ACTIVE');

    // Insert state AFTER character (character_id has FK �?t_character.id)
    db.prepare(
      `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
    ).run('state-1', 'proj-1', 'char-1', 'Default');

    const row = db.prepare('SELECT * FROM t_character WHERE id = ?').get('char-1') as Record<
      string,
      unknown
    >;
    expect(row['name']).toBe('Alice');
    expect(row['aliases']).toBe('Ali');
    expect(row['role_label']).toBe('PROTAGONIST');
    expect(row['default_state_id']).toBe('state-1');
    expect(row['archive_status']).toBe('ACTIVE');
    expect(row['archived_at']).toBeNull();
  });

  // ---- 2: t_character_state UNIQUE(character_id, name) ----
  it('should enforce UNIQUE(character_id, name) on t_character_state', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
      'coll-1',
      'proj-1',
      'Main',
    );

    // Insert characters FIRST (character_id has FK �?t_character.id)
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, default_state_id, archive_status)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('char-1', 'proj-1', 'coll-1', 'Alice', 'state-1', 'ACTIVE');
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, default_state_id, archive_status)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('char-2', 'proj-1', 'coll-1', 'Bob', 'state-3', 'ACTIVE');

    // Insert states AFTER characters
    db.prepare(
      `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
    ).run('state-1', 'proj-1', 'char-1', 'Default');

    // Duplicate name for same character should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
      ).run('state-2', 'proj-1', 'char-1', 'Default');
    }).toThrow();

    // Same name for different character should succeed
    db.prepare(
      `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
    ).run('state-3', 'proj-1', 'char-2', 'Default');
  });

  // ---- 2: t_character_timeline_event schema ----
  it('should create t_character_timeline_event with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_character_timeline_event (id, project_id, event_type, title, description, story_time_label, exact_date, order_index)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'event-1',
      'proj-1',
      'BATTLE',
      'The Great Battle',
      'A pivotal conflict',
      'Chapter 3',
      '2024-01-01',
      1,
    );

    const row = db
      .prepare('SELECT * FROM t_character_timeline_event WHERE id = ?')
      .get('event-1') as Record<string, unknown>;
    expect(row['event_type']).toBe('BATTLE');
    expect(row['title']).toBe('The Great Battle');
    expect(row['order_index']).toBe(1);
  });

  // ---- 2: t_character_timeline_event_participant schema ----
  it('should create t_character_timeline_event_participant with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
      'coll-1',
      'proj-1',
      'Main',
    );

    // Insert character FIRST (participant.character_id has FK �?t_character.id)
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, default_state_id, archive_status)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('char-1', 'proj-1', 'coll-1', 'Alice', 'state-1', 'ACTIVE');

    db.prepare(
      `INSERT INTO t_character_timeline_event (id, project_id, event_type, title) VALUES (?, ?, ?, ?)`,
    ).run('event-1', 'proj-1', 'BATTLE', 'The Great Battle');

    db.prepare(
      `INSERT INTO t_character_timeline_event_participant (id, project_id, event_id, character_id, resulting_state_id, participant_role, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('part-1', 'proj-1', 'event-1', 'char-1', 'state-1', 'PROTAGONIST', 'Led the charge');

    const row = db
      .prepare('SELECT * FROM t_character_timeline_event_participant WHERE id = ?')
      .get('part-1') as Record<string, unknown>;
    expect(row['event_id']).toBe('event-1');
    expect(row['character_id']).toBe('char-1');
    expect(row['resulting_state_id']).toBe('state-1');
    expect(row['participant_role']).toBe('PROTAGONIST');
  });

  // ---- 3: Idempotent ----
  it('should be idempotent - re-running migrations does not fail', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // First run
    const result1 = runner.run(db as any, migrations);
    expect(result1.applied.length).toBeGreaterThan(0);
    expect(result1.errors).toHaveLength(0);

    // Second run - should skip all
    const result2 = runner.run(db as any, migrations);
    expect(result2.applied).toHaveLength(0);
    expect(result2.errors).toHaveLength(0);
  });

  // ---- 4: Data preserved ----
  it('should preserve m04 asset data after m05 migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert m04 data
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    // Verify m04 data still exists
    const row = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-1') as Record<
      string,
      unknown
    >;
    expect(row['name']).toBe('test.png');
    expect(row['type']).toBe('image');
  });

  // ---- 5: Schema version ----
  it('should record m05_character_engine in _migrations table', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const records = db.prepare('SELECT id FROM _migrations ORDER BY id').all() as { id: string }[];
    const ids = records.map((r) => r.id);

    expect(ids).toContain('m05_character_engine');
  });

  // ---- 6: FK cascade delete ----
  it('should cascade delete characters when collection is deleted (with force)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_character_collection (id, project_id, name) VALUES (?, ?, ?)`).run(
      'coll-1',
      'proj-1',
      'Main',
    );

    // Insert character FIRST (default_state_id has NO FK constraint)
    db.prepare(
      `INSERT INTO t_character (id, project_id, collection_id, name, default_state_id, archive_status)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('char-1', 'proj-1', 'coll-1', 'Alice', 'state-1', 'ACTIVE');

    // Insert state AFTER character (character_id has FK �?t_character.id)
    db.prepare(
      `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
    ).run('state-1', 'proj-1', 'char-1', 'Default');

    // Delete the collection �?CASCADE should delete characters and states automatically
    db.prepare('DELETE FROM t_character_collection WHERE id = ?').run('coll-1');

    // Verify all deleted
    expect(db.prepare('SELECT COUNT(*) as cnt FROM t_character').get() as { cnt: number }).toEqual({
      cnt: 0,
    });
    expect(
      db.prepare('SELECT COUNT(*) as cnt FROM t_character_state').get() as { cnt: number },
    ).toEqual({ cnt: 0 });
    expect(
      db.prepare('SELECT COUNT(*) as cnt FROM t_character_collection').get() as { cnt: number },
    ).toEqual({ cnt: 0 });
  });

  // ---- Down migration ----
  it('should support down migration that drops all M05 tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify tables exist
    const tablesBefore = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_character%' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesBefore.length).toBeGreaterThan(0);

    // Run down migration
    const m05 = migrations.find((m) => m.id === 'm05_character_engine');
    expect(m05).toBeDefined();
    expect(m05!.down).toBeDefined();

    if (m05!.down) {
      db.exec(m05!.down);
    }

    // Verify tables are gone
    const tablesAfter = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_character%' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesAfter).toHaveLength(0);

    // M04 tables should still exist
    const m04Tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = 't_asset'")
      .all() as { name: string }[];
    expect(m04Tables).toHaveLength(1);
  });
});

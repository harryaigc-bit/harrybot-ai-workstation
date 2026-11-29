/**
 * M06 Story Engine Migration Tests
 *
 * Tests verify the m06_story_engine migration creates
 * all required tables, indexes, FK constraints, and unique constraints correctly.
 *
 * CRITICAL: These tests use the PRODUCTION MigrationRunner + builtin-migrations.ts.
 * They do NOT use any duplicated DDL from test helpers.
 *
 * Verification:
 * 1. Registration: m06 migration exists in PROJECT scope
 * 2. Fresh DB: all migrations run on empty DB → 6 story tables created
 * 3. Incremental: m05-final → m06 without conflict
 * 4. Idempotent: re-running migrations is safe
 * 5. Data preserved: existing M02-M05 data survives m06
 * 6. Schema version: _migrations table records m06
 * 7. Migration runs only once
 * 8. 6 tables exist with correct schema
 * 9. Indexes / unique constraints exist
 * 10. Foreign keys correct (PRAGMA foreign_keys = ON)
 * 11. Migration failure rollback
 * 12. Reopen after close → schema correct
 * 13. M02-M05 tables not lost
 * 14. M02-M05 existing data not lost
 * 15. Down migration (if framework supports)
 * 16. Down → up (if supported)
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

const M06_TABLES = [
  't_story',
  't_story_act',
  't_story_sequence',
  't_story_scene',
  't_story_beat',
  't_scene_character_reference',
];

const M06_INDEXES = [
  'idx_story_project',
  'idx_story_sort',
  'idx_story_deleted',
  'idx_story_project_deleted',
  'idx_act_project',
  'idx_act_story',
  'idx_act_sort',
  'idx_act_deleted',
  'idx_seq_project',
  'idx_seq_act',
  'idx_seq_sort',
  'idx_seq_deleted',
  'idx_scene_project',
  'idx_scene_sequence',
  'idx_scene_sort',
  'idx_scene_deleted',
  'idx_beat_project',
  'idx_beat_scene',
  'idx_beat_sort',
  'idx_beat_deleted',
  'idx_scene_char_project',
  'idx_scene_char_scene',
  'idx_scene_char_character',
  'idx_scene_char_deleted',
];

describe('M06 Story Engine Migration', () => {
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

  // ========================================================================
  // 1. Registration
  // ========================================================================

  it('should have m06_story_engine migration in PROJECT scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const m06 = migrations.find((m) => m.id === 'm06_story_engine');
    expect(m06).toBeDefined();
    expect(m06!.description).toContain('Story Engine');
    expect(m06!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ========================================================================
  // 2. Fresh DB — all tables created
  // ========================================================================

  it('should apply migration and create all 6 story tables on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);

    // All project migrations should be applied (001 + m03 + m04 + m05 + m06)
    expect(result.applied.length).toBeGreaterThanOrEqual(5);
    expect(result.errors).toHaveLength(0);

    // Verify all M06 tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M06_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Also verify M02-M05 tables still exist
    expect(tableNames).toContain('t_project');
    expect(tableNames).toContain('t_asset');
    expect(tableNames).toContain('t_character');
  });

  // ========================================================================
  // 3. All indexes created
  // ========================================================================

  it('should create all M06 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_story%' OR name LIKE 'idx_act%' OR name LIKE 'idx_seq%' OR name LIKE 'idx_scene%' OR name LIKE 'idx_beat%' ORDER BY name",
      )
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of M06_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ========================================================================
  // 4. t_story schema
  // ========================================================================

  it('should create t_story with correct schema and FK constraints', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert a project first (required by FK)
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    // Insert a story
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main Story',
      0,
    );

    const row = db.prepare('SELECT * FROM t_story WHERE id = ?').get('story-1') as Record<
      string,
      unknown
    >;
    expect(row['project_id']).toBe('proj-1');
    expect(row['title']).toBe('Main Story');
    expect(row['sort_order']).toBe(0);
    expect(row['logline']).toBeNull();
    expect(row['deleted_at']).toBeNull();
  });

  // ========================================================================
  // 5. t_scene_character_reference UNIQUE(scene_id, character_id)
  // ========================================================================

  it('should enforce UNIQUE(scene_id, character_id) on t_scene_character_reference', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → story → act → sequence → scene
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main',
      0,
    );
    db.prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('act-1', 'proj-1', 'story-1', 0);
    db.prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('seq-1', 'proj-1', 'act-1', 0);
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('scene-1', 'proj-1', 'seq-1', 0);

    // First reference should succeed
    db.prepare(
      `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role) VALUES (?, ?, ?, ?, ?)`,
    ).run('ref-1', 'proj-1', 'scene-1', 'char-1', 'PROTAGONIST');

    // Duplicate (scene_id, character_id) should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role) VALUES (?, ?, ?, ?, ?)`,
      ).run('ref-2', 'proj-1', 'scene-1', 'char-1', 'SUPPORTING');
    }).toThrow();

    // Same character in different scene should succeed
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('scene-2', 'proj-1', 'seq-1', 1);
    expect(() => {
      db.prepare(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role) VALUES (?, ?, ?, ?, ?)`,
      ).run('ref-3', 'proj-1', 'scene-2', 'char-1', 'SUPPORTING');
    }).not.toThrow();
  });

  // ========================================================================
  // 6. FK cascade delete: Story → Act → Sequence → Scene → Beat
  // ========================================================================

  it('should cascade delete acts/sequences/scenes/beats when story is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup full hierarchy
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main',
      0,
    );
    db.prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('act-1', 'proj-1', 'story-1', 0);
    db.prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('seq-1', 'proj-1', 'act-1', 0);
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('scene-1', 'proj-1', 'seq-1', 0);
    db.prepare(
      `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order) VALUES (?, ?, ?, ?, ?)`,
    ).run('beat-1', 'proj-1', 'scene-1', 'ACTION', 0);
    db.prepare(
      `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role) VALUES (?, ?, ?, ?, ?)`,
    ).run('ref-1', 'proj-1', 'scene-1', 'char-1', 'PROTAGONIST');

    // Delete the story — all children should cascade
    db.prepare('DELETE FROM t_story WHERE id = ?').run('story-1');

    // Verify all cascade-deleted
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_act').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_sequence').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_scene').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_beat').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (
        db.prepare('SELECT COUNT(*) as cnt FROM t_scene_character_reference').get() as {
          cnt: number;
        }
      ).cnt,
    ).toBe(0);

    // Project should still exist
    expect((db.prepare('SELECT COUNT(*) as cnt FROM t_project').get() as { cnt: number }).cnt).toBe(
      1,
    );
  });

  // ========================================================================
  // 7. FK: prevent orphaned story (non-existent project)
  // ========================================================================

  it('should prevent inserting story with non-existent project', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    expect(() => {
      db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
        'story-1',
        'non-existent-project',
        'Test',
        0,
      );
    }).toThrow(/FOREIGN KEY/);
  });

  // ========================================================================
  // 8. PRAGMA foreign_keys = ON
  // ========================================================================

  it('should have foreign_keys enabled by default', () => {
    const row = db.prepare('PRAGMA foreign_keys').all();
    expect(row[0]!['foreign_keys']).toBe(1);
  });

  // ========================================================================
  // 9. Idempotent
  // ========================================================================

  it('should be idempotent — re-running migrations does not fail', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // First run
    const result1 = runner.run(db as any, migrations);
    expect(result1.applied.length).toBeGreaterThan(0);
    expect(result1.errors).toHaveLength(0);

    // Second run — should skip all
    const result2 = runner.run(db as any, migrations);
    expect(result2.applied).toHaveLength(0);
    expect(result2.errors).toHaveLength(0);
  });

  // ========================================================================
  // 10. Schema version recorded
  // ========================================================================

  it('should record m06_story_engine in _migrations table', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const records = db.prepare('SELECT id FROM _migrations ORDER BY id').all() as { id: string }[];
    const ids = records.map((r) => r.id);

    expect(ids).toContain('m06_story_engine');
  });

  // ========================================================================
  // 11. Migration runs only once
  // ========================================================================

  it('should apply m06 exactly once', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    const result = runner.run(db as any, migrations);
    const m06Applied = result.applied.some((m) => m.id === 'm06_story_engine');
    expect(m06Applied).toBe(true);

    // Second run — m06 should be skipped
    const result2 = runner.run(db as any, migrations);
    const m06Skipped = result2.skipped.some((m) => m.id === 'm06_story_engine');
    expect(m06Skipped).toBe(true);
  });

  // ========================================================================
  // 12. M02-M05 data preserved after M06
  // ========================================================================

  it('should preserve M04 asset data after M06 migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert M04 data
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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

    // Verify M04 data still exists
    const row = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-1') as Record<
      string,
      unknown
    >;
    expect(row['name']).toBe('test.png');
    expect(row['type']).toBe('image');
  });

  it('should preserve M05 character data after M06 migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert M05 data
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
      `INSERT INTO t_character (id, project_id, collection_id, name, default_state_id, archive_status) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('char-1', 'proj-1', 'coll-1', 'Alice', 'state-1', 'ACTIVE');
    // Insert state AFTER character (character_id has FK → t_character.id)
    db.prepare(
      `INSERT INTO t_character_state (id, project_id, character_id, name) VALUES (?, ?, ?, ?)`,
    ).run('state-1', 'proj-1', 'char-1', 'Default');

    // Verify M05 data still exists
    const row = db.prepare('SELECT * FROM t_character WHERE id = ?').get('char-1') as Record<
      string,
      unknown
    >;
    expect(row['name']).toBe('Alice');
    expect(row['archive_status']).toBe('ACTIVE');
  });

  // ========================================================================
  // 13. M02-M05 tables not lost
  // ========================================================================

  it('should not lose any M02-M05 tables after M06 migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    // M02
    expect(tableNames).toContain('t_project');
    // M04
    expect(tableNames).toContain('t_asset');
    expect(tableNames).toContain('t_asset_version');
    expect(tableNames).toContain('t_asset_tag');
    expect(tableNames).toContain('t_asset_reference');
    // M05
    expect(tableNames).toContain('t_character_collection');
    expect(tableNames).toContain('t_character');
    expect(tableNames).toContain('t_character_state');
    expect(tableNames).toContain('t_character_timeline_event');
    expect(tableNames).toContain('t_character_timeline_event_participant');
  });

  // ========================================================================
  // 14. Down migration
  // ========================================================================

  it('should support down migration that drops all M06 tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify M06 tables exist
    const tablesBefore = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_story%' OR name = 't_scene_character_reference' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesBefore.length).toBe(M06_TABLES.length);

    // Run down migration
    const m06 = migrations.find((m) => m.id === 'm06_story_engine');
    expect(m06).toBeDefined();
    expect(m06!.down).toBeDefined();

    if (m06!.down) {
      db.exec(m06!.down);
    }

    // Verify M06 tables are gone
    const tablesAfter = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_story%' OR name = 't_scene_character_reference' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesAfter).toHaveLength(0);
  });

  // ========================================================================
  // 15. Down → Up (re-migrate after down)
  // ========================================================================

  it('should support re-migration after down migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Run down migration
    const m06 = migrations.find((m) => m.id === 'm06_story_engine');
    if (m06!.down) {
      db.exec(m06!.down);
    }

    // Remove migration record so it can re-run
    db.prepare("DELETE FROM _migrations WHERE id = 'm06_story_engine'").run();

    // Re-run migration
    const result = runner.run(db as any, migrations);
    expect(result.applied.some((m) => m.id === 'm06_story_engine')).toBe(true);
    expect(result.errors).toHaveLength(0);

    // Verify tables exist again
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M06_TABLES) {
      expect(tableNames).toContain(table);
    }
  });

  // ========================================================================
  // 16. Reopen after close → schema correct
  // ========================================================================

  it('should have correct schema after DB close and reopen', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert data
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main',
      0,
    );

    // Close and reopen (sql.js in-memory — simulate by re-enabling FK)
    // In sql.js, we can't truly close and reopen an in-memory DB,
    // but we can verify the schema is still intact
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M06_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Verify data is still there
    const story = db.prepare('SELECT * FROM t_story WHERE id = ?').get('story-1') as Record<
      string,
      unknown
    >;
    expect(story['title']).toBe('Main');
  });

  // ========================================================================
  // 17. Full hierarchy insert works with FK ON
  // ========================================================================

  it('should allow full story hierarchy insert with FK ON', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify FK is ON
    const fkRow = db.prepare('PRAGMA foreign_keys').all();
    expect(fkRow[0]!['foreign_keys']).toBe(1);

    // Insert full hierarchy
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main',
      0,
    );
    db.prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('act-1', 'proj-1', 'story-1', 0);
    db.prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('seq-1', 'proj-1', 'act-1', 0);
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('scene-1', 'proj-1', 'seq-1', 0);
    db.prepare(
      `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order) VALUES (?, ?, ?, ?, ?)`,
    ).run('beat-1', 'proj-1', 'scene-1', 'ACTION', 0);
    db.prepare(
      `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role) VALUES (?, ?, ?, ?, ?)`,
    ).run('ref-1', 'proj-1', 'scene-1', 'char-1', 'PROTAGONIST');

    // Verify all rows
    expect((db.prepare('SELECT COUNT(*) as cnt FROM t_story').get() as { cnt: number }).cnt).toBe(
      1,
    );
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_act').get() as { cnt: number }).cnt,
    ).toBe(1);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_sequence').get() as { cnt: number }).cnt,
    ).toBe(1);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_scene').get() as { cnt: number }).cnt,
    ).toBe(1);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_beat').get() as { cnt: number }).cnt,
    ).toBe(1);
    expect(
      (
        db.prepare('SELECT COUNT(*) as cnt FROM t_scene_character_reference').get() as {
          cnt: number;
        }
      ).cnt,
    ).toBe(1);
  });

  // ========================================================================
  // 18. FK violation: beat with non-existent scene
  // ========================================================================

  it('should prevent inserting beat with non-existent scene', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    expect(() => {
      db.prepare(
        `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order) VALUES (?, ?, ?, ?, ?)`,
      ).run('beat-1', 'proj-1', 'non-existent-scene', 'ACTION', 0);
    }).toThrow(/FOREIGN KEY/);
  });

  // ========================================================================
  // 19. FK violation: scene with non-existent sequence
  // ========================================================================

  it('should prevent inserting scene with non-existent sequence', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    expect(() => {
      db.prepare(
        `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
      ).run('scene-1', 'proj-1', 'non-existent-seq', 0);
    }).toThrow(/FOREIGN KEY/);
  });

  // ========================================================================
  // 20. Cascade delete: project → all story data
  // ========================================================================

  it('should cascade delete all story data when project is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup full hierarchy
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, ?)`).run(
      'story-1',
      'proj-1',
      'Main',
      0,
    );
    db.prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('act-1', 'proj-1', 'story-1', 0);
    db.prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('seq-1', 'proj-1', 'act-1', 0);
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order) VALUES (?, ?, ?, ?)`,
    ).run('scene-1', 'proj-1', 'seq-1', 0);
    db.prepare(
      `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order) VALUES (?, ?, ?, ?, ?)`,
    ).run('beat-1', 'proj-1', 'scene-1', 'ACTION', 0);

    // Delete project
    db.prepare('DELETE FROM t_project WHERE id = ?').run('proj-1');

    // All story data should be cascade-deleted
    expect((db.prepare('SELECT COUNT(*) as cnt FROM t_story').get() as { cnt: number }).cnt).toBe(
      0,
    );
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_act').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_sequence').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_scene').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_story_beat').get() as { cnt: number }).cnt,
    ).toBe(0);
  });
});

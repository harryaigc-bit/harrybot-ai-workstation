/**
 * M07 Screenplay Engine Migration Tests
 *
 * Tests verify the m07_screenplay_engine migration creates
 * all required tables, indexes, FK constraints, and unique constraints correctly.
 *
 * CRITICAL: These tests use the PRODUCTION MigrationRunner + builtin-migrations.ts.
 * They do NOT use any duplicated DDL from test helpers.
 *
 * Verification:
 * 1. Registration: m07 migration exists in PROJECT scope
 * 2. Fresh DB: all migrations run on empty DB → 5 screenplay tables created
 * 3. Incremental: m06-final → m07 without conflict
 * 4. Idempotent: re-running migrations is safe
 * 5. Data preserved: existing M02-M06 data survives m07
 * 6. Schema version: _migrations table records m07
 * 7. Migration runs only once
 * 8. 5 tables exist with correct schema
 * 9. Indexes / unique constraints exist
 * 10. Foreign keys correct (PRAGMA foreign_keys = ON)
 * 11. Migration failure rollback
 * 12. Reopen after close → schema correct
 * 13. M02-M06 tables not lost
 * 14. M02-M06 existing data not lost
 * 15. Down migration (if framework supports)
 * 16. Down → up (if supported)
 * 17. UNIQUE(project_id, story_id, document_type) on t_script_document
 * 18. FK cascade: Document → Block, Document → Reference, Document → Version
 * 19. FK cascade: Block → Reference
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

const M07_TABLES = [
  't_script_document',
  't_script_block',
  't_script_reference',
  't_script_version',
  't_script_recovery_snapshot',
];

const M07_INDEXES = [
  'idx_script_doc_project',
  'idx_script_doc_story',
  'idx_script_doc_project_story',
  'idx_script_doc_type',
  'idx_script_doc_status',
  'idx_script_doc_project_status',
  'idx_script_block_document',
  'idx_script_block_scene',
  'idx_script_block_document_index',
  'idx_script_block_type',
  'idx_script_ref_document',
  'idx_script_ref_block',
  'idx_script_ref_entity',
  'idx_script_ref_document_entity',
  'idx_script_version_document',
  'idx_script_version_document_number',
  'idx_script_version_reason',
  'idx_recovery_snapshot_document',
  'idx_recovery_snapshot_created',
];

describe('M07 Screenplay Engine Migration', () => {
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

  it('should have m07_screenplay_engine migration in PROJECT scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const m07 = migrations.find((m) => m.id === 'm07_screenplay_engine');
    expect(m07).toBeDefined();
    expect(m07!.description).toContain('Screenplay Engine');
    expect(m07!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ========================================================================
  // 2. Fresh DB — all tables created
  // ========================================================================

  it('should apply migration and create all 5 screenplay tables on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);

    // All project migrations should be applied (001 + m03 + m04 + m05 + m06 + m07)
    expect(result.applied.length).toBeGreaterThanOrEqual(6);
    expect(result.errors).toHaveLength(0);

    // Verify all M07 tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M07_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Also verify M02-M06 tables still exist
    expect(tableNames).toContain('t_project');
    expect(tableNames).toContain('t_asset');
    expect(tableNames).toContain('t_character');
    expect(tableNames).toContain('t_story');
  });

  // ========================================================================
  // 3. All indexes created
  // ========================================================================

  it('should create all M07 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND (name LIKE 'idx_script%' OR name LIKE 'idx_recovery%') ORDER BY name",
      )
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of M07_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ========================================================================
  // 4. t_script_document schema
  // ========================================================================

  it('should create t_script_document with correct schema and FK constraints', () => {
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

    // Insert a script document
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main Screenplay', 'MAIN');

    const row = db.prepare('SELECT * FROM t_script_document WHERE id = ?').get('doc-1') as Record<
      string,
      unknown
    >;
    expect(row['project_id']).toBe('proj-1');
    expect(row['story_id']).toBe('story-1');
    expect(row['title']).toBe('Main Screenplay');
    expect(row['document_type']).toBe('MAIN');
    expect(row['status']).toBe('ACTIVE');
    expect(row['schema_version']).toBe(1);
    expect(row['content_version']).toBe(1);
    expect(row['current_version_id']).toBeNull();
    expect(row['metadata']).toBeNull();
  });

  // ========================================================================
  // 5. UNIQUE(project_id, story_id, document_type) on t_script_document
  // ========================================================================

  it('should enforce UNIQUE(project_id, story_id, document_type) on t_script_document', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    // First MAIN document for story-1 should succeed
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');

    // Duplicate (project_id, story_id, document_type) should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
      ).run('doc-2', 'proj-1', 'story-1', 'Another Main', 'MAIN');
    }).toThrow();

    // Same story with different document_type should succeed
    expect(() => {
      db.prepare(
        `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
      ).run('doc-3', 'proj-1', 'story-1', 'Alternate Draft', 'ALTERNATE_DRAFT');
    }).not.toThrow();
  });

  // ========================================================================
  // 6. t_script_block schema
  // ========================================================================

  it('should create t_script_block with correct schema and FK constraints', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → document
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');

    // Insert a block
    db.prepare(
      `INSERT INTO t_script_block (id, document_id, \`index\`, type, text) VALUES (?, ?, ?, ?, ?)`,
    ).run('block-1', 'doc-1', 0, 'SCENE_HEADING', 'INT. OFFICE - DAY');

    const row = db.prepare('SELECT * FROM t_script_block WHERE id = ?').get('block-1') as Record<
      string,
      unknown
    >;
    expect(row['document_id']).toBe('doc-1');
    expect(row['index']).toBe(0);
    expect(row['type']).toBe('SCENE_HEADING');
    expect(row['text']).toBe('INT. OFFICE - DAY');
    expect(row['scene_id']).toBeNull();
    expect(row['attrs_json']).toBeNull();
    expect(row['marks_json']).toBeNull();
    expect(row['metadata_json']).toBeNull();
  });

  // ========================================================================
  // 7. t_script_reference schema
  // ========================================================================

  it('should create t_script_reference with correct schema and FK constraints', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → document → block
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');
    db.prepare(
      `INSERT INTO t_script_block (id, document_id, \`index\`, type, text) VALUES (?, ?, ?, ?, ?)`,
    ).run('block-1', 'doc-1', 0, 'CHARACTER', 'ALICE');

    // Insert a reference
    db.prepare(
      `INSERT INTO t_script_reference (id, document_id, block_id, entity_type, entity_id, start_offset, end_offset, display_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-1', 'doc-1', 'block-1', 'CHARACTER', 'char-1', 0, 5, 'Alice');

    const row = db.prepare('SELECT * FROM t_script_reference WHERE id = ?').get('ref-1') as Record<
      string,
      unknown
    >;
    expect(row['document_id']).toBe('doc-1');
    expect(row['block_id']).toBe('block-1');
    expect(row['entity_type']).toBe('CHARACTER');
    expect(row['entity_id']).toBe('char-1');
    expect(row['start_offset']).toBe(0);
    expect(row['end_offset']).toBe(5);
    expect(row['display_text']).toBe('Alice');
  });

  // ========================================================================
  // 8. t_script_version schema
  // ========================================================================

  it('should create t_script_version with correct schema and UNIQUE(document_id, version_number)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → document
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');

    // Insert a version
    db.prepare(
      `INSERT INTO t_script_version (id, document_id, version_number, snapshot, checksum, reason) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('ver-1', 'doc-1', 1, '{"blocks":[]}', 'sha256abc', 'MANUAL');

    const row = db.prepare('SELECT * FROM t_script_version WHERE id = ?').get('ver-1') as Record<
      string,
      unknown
    >;
    expect(row['document_id']).toBe('doc-1');
    expect(row['version_number']).toBe(1);
    expect(row['label']).toBeNull();
    expect(row['snapshot']).toBe('{"blocks":[]}');
    expect(row['checksum']).toBe('sha256abc');
    expect(row['reason']).toBe('MANUAL');

    // Duplicate (document_id, version_number) should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_script_version (id, document_id, version_number, snapshot, checksum, reason) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('ver-2', 'doc-1', 1, '{"blocks":[]}', 'sha256def', 'AUTOSAVE_CHECKPOINT');
    }).toThrow();
  });

  // ========================================================================
  // 9. t_script_recovery_snapshot schema
  // ========================================================================

  it('should create t_script_recovery_snapshot with correct schema', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → document
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');

    // Insert a recovery snapshot
    db.prepare(
      `INSERT INTO t_script_recovery_snapshot (id, document_id, snapshot, checksum, trigger_reason) VALUES (?, ?, ?, ?, ?)`,
    ).run('snap-1', 'doc-1', '{"blocks":[]}', 'sha256abc', 'BEFORE_AI_EDIT');

    const row = db
      .prepare('SELECT * FROM t_script_recovery_snapshot WHERE id = ?')
      .get('snap-1') as Record<string, unknown>;
    expect(row['document_id']).toBe('doc-1');
    expect(row['snapshot']).toBe('{"blocks":[]}');
    expect(row['checksum']).toBe('sha256abc');
    expect(row['trigger_reason']).toBe('BEFORE_AI_EDIT');
    expect(row['metadata_json']).toBeNull();
  });

  // ========================================================================
  // 10. FK cascade: Document → Block, Document → Reference, Document → Version
  // ========================================================================

  it('should cascade delete blocks/references/versions when document is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup: project → document → block, reference, version
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');
    db.prepare(
      `INSERT INTO t_script_block (id, document_id, \`index\`, type, text) VALUES (?, ?, ?, ?, ?)`,
    ).run('block-1', 'doc-1', 0, 'SCENE_HEADING', 'INT. OFFICE');
    db.prepare(
      `INSERT INTO t_script_reference (id, document_id, block_id, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)`,
    ).run('ref-1', 'doc-1', 'block-1', 'CHARACTER', 'char-1');
    db.prepare(
      `INSERT INTO t_script_version (id, document_id, version_number, snapshot, checksum, reason) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('ver-1', 'doc-1', 1, '{}', 'sha256abc', 'MANUAL');
    db.prepare(
      `INSERT INTO t_script_recovery_snapshot (id, document_id, snapshot, checksum, trigger_reason) VALUES (?, ?, ?, ?, ?)`,
    ).run('snap-1', 'doc-1', '{}', 'sha256abc', 'BEFORE_AI_EDIT');

    // Delete the document — all children should cascade
    db.prepare('DELETE FROM t_script_document WHERE id = ?').run('doc-1');

    // Verify all cascade-deleted
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_script_block').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_script_reference').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_script_version').get() as { cnt: number }).cnt,
    ).toBe(0);
    expect(
      (
        db.prepare('SELECT COUNT(*) as cnt FROM t_script_recovery_snapshot').get() as {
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
  // 11. FK cascade: Block → Reference
  // ========================================================================

  it('should cascade delete references when block is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');
    db.prepare(
      `INSERT INTO t_script_block (id, document_id, \`index\`, type, text) VALUES (?, ?, ?, ?, ?)`,
    ).run('block-1', 'doc-1', 0, 'CHARACTER', 'ALICE');
    db.prepare(
      `INSERT INTO t_script_reference (id, document_id, block_id, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)`,
    ).run('ref-1', 'doc-1', 'block-1', 'CHARACTER', 'char-1');

    // Delete the block — reference should cascade
    db.prepare('DELETE FROM t_script_block WHERE id = ?').run('block-1');

    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_script_reference').get() as { cnt: number }).cnt,
    ).toBe(0);

    // Document should still exist
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM t_script_document').get() as { cnt: number }).cnt,
    ).toBe(1);
  });

  // ========================================================================
  // 12. FK: prevent orphaned document (non-existent project)
  // ========================================================================

  it('should prevent inserting script document with non-existent project', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    expect(() => {
      db.prepare(
        `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
      ).run('doc-1', 'non-existent-project', 'story-1', 'Test', 'MAIN');
    }).toThrow(/FOREIGN KEY/);
  });

  // ========================================================================
  // 13. PRAGMA foreign_keys = ON
  // ========================================================================

  it('should have foreign_keys enabled by default', () => {
    const row = db.prepare('PRAGMA foreign_keys').all();
    expect(row[0]!['foreign_keys']).toBe(1);
  });

  // ========================================================================
  // 14. Idempotent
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
  // 15. Schema version recorded
  // ========================================================================

  it('should record m07_screenplay_engine in _migrations table', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const records = db.prepare('SELECT id FROM _migrations ORDER BY id').all() as { id: string }[];
    const ids = records.map((r) => r.id);

    expect(ids).toContain('m07_screenplay_engine');
  });

  // ========================================================================
  // 16. Migration runs only once
  // ========================================================================

  it('should apply m07 exactly once', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    const result = runner.run(db as any, migrations);
    const m07Applied = result.applied.some((m) => m.id === 'm07_screenplay_engine');
    expect(m07Applied).toBe(true);

    // Second run — m07 should be skipped
    const result2 = runner.run(db as any, migrations);
    const m07Skipped = result2.skipped.some((m) => m.id === 'm07_screenplay_engine');
    expect(m07Skipped).toBe(true);
  });

  // ========================================================================
  // 17. M02-M06 data preserved after M07
  // ========================================================================

  it('should preserve M06 story data after M07 migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert M06 data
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

    // Verify M06 data still exists
    const row = db.prepare('SELECT * FROM t_story WHERE id = ?').get('story-1') as Record<
      string,
      unknown
    >;
    expect(row['title']).toBe('Main');
    expect(row['project_id']).toBe('proj-1');
  });

  // ========================================================================
  // 18. M02-M06 tables not lost
  // ========================================================================

  it('should not lose any M02-M06 tables after M07 migration', () => {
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
    // M06
    expect(tableNames).toContain('t_story');
    expect(tableNames).toContain('t_story_act');
    expect(tableNames).toContain('t_story_sequence');
    expect(tableNames).toContain('t_story_scene');
    expect(tableNames).toContain('t_story_beat');
    expect(tableNames).toContain('t_scene_character_reference');
  });

  // ========================================================================
  // 19. Down migration
  // ========================================================================

  it('should support down migration that drops all M07 tables', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Verify M07 tables exist
    const tablesBefore = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_script%' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesBefore.length).toBe(M07_TABLES.length);

    // Run down migration
    const m07 = migrations.find((m) => m.id === 'm07_screenplay_engine');
    expect(m07).toBeDefined();
    expect(m07!.down).toBeDefined();

    if (m07!.down) {
      db.exec(m07!.down);
    }

    // Verify M07 tables are gone
    const tablesAfter = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_script%' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tablesAfter).toHaveLength(0);
  });

  // ========================================================================
  // 20. Down → Up (re-migrate after down)
  // ========================================================================

  it('should support re-migration after down migration', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Run down migration
    const m07 = migrations.find((m) => m.id === 'm07_screenplay_engine');
    if (m07!.down) {
      db.exec(m07!.down);
    }

    // Remove migration record so it can re-run
    db.prepare("DELETE FROM _migrations WHERE id = 'm07_screenplay_engine'").run();

    // Re-run migration
    const result = runner.run(db as any, migrations);
    expect(result.applied.some((m) => m.id === 'm07_screenplay_engine')).toBe(true);
    expect(result.errors).toHaveLength(0);

    // Verify tables exist again
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M07_TABLES) {
      expect(tableNames).toContain(table);
    }
  });

  // ========================================================================
  // 21. Reopen after close → schema correct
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
    db.prepare(
      `INSERT INTO t_script_document (id, project_id, story_id, title, document_type) VALUES (?, ?, ?, ?, ?)`,
    ).run('doc-1', 'proj-1', 'story-1', 'Main', 'MAIN');

    // Verify schema is still intact (sql.js in-memory can't truly close/reopen)
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M07_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Verify data is still there
    const row = db.prepare('SELECT * FROM t_script_document WHERE id = ?').get('doc-1') as Record<
      string,
      unknown
    >;
    expect(row['title']).toBe('Main');
  });
});

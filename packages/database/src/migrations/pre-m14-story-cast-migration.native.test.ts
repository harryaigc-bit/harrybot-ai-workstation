/**
 * Pre-M14 G-11 story cast migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: all PROJECT migrations apply, the table and its cascade keys exist
 * B. Upgrade of an existing project: stories and characters are untouched, no cast is invented
 * C. Repeated initialization is a no-op; rollback only drops the new table
 * D. Constraints: one cast row per (story, character), text limits, cascades
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_STORY_CAST_MIGRATION } from './pre-m14-story-cast-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_STORY_CAST_MIGRATION.id);
const NOW = '2026-10-17T00:00:00.000Z';

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_story (id, project_id, title) VALUES ('s1', 'p1', '雾港');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '主角');
    INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
      VALUES ('c1', 'p1', 'col1', '林夏', 'st1'), ('c2', 'p1', 'col1', '周叙', 'st2');
  `);
}

function cast(db: Database.Database, id: string, story: string, character: string): void {
  db.prepare(
    `INSERT INTO t_cast_member (id, project_id, story_id, character_id, created_at, updated_at)
     VALUES (?, 'p1', ?, ?, ?, ?)`,
  ).run(id, story, character, NOW, NOW);
}

describe('Pre-M14 G-11 story cast migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies with project / story / character cascade keys', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('pre_m14_g11_story_cast');
    const fks = (
      db.prepare('PRAGMA foreign_key_list(t_cast_member)').all() as Array<{
        from: string;
        table: string;
        on_delete: string;
      }>
    )
      .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
      .sort();
    expect(fks).toEqual([
      'character_id->t_character:CASCADE',
      'project_id->t_project:CASCADE',
      'story_id->t_story:CASCADE',
    ]);
  });

  it('B. upgrade keeps stories and characters verbatim and invents no cast', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const stories = db.prepare('SELECT * FROM t_story').all();
    const characters = db.prepare('SELECT * FROM t_character ORDER BY id').all();
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['pre_m14_g11_story_cast']);
    expect(db.prepare('SELECT * FROM t_story').all()).toEqual(stories);
    expect(db.prepare('SELECT * FROM t_character ORDER BY id').all()).toEqual(characters);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_cast_member').get()).toEqual({ n: 0 });
  });

  it('C. second run is a no-op; rollback drops only the new table', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    cast(db, 'm1', 's1', 'c1');
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(PRE_M14_STORY_CAST_MIGRATION.down);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 't_cast_member'").all()).toEqual(
      [],
    );
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_story').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_character').get()).toEqual({ n: 2 });
  });

  it('D. constraints and cascades', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    cast(db, 'm1', 's1', 'c1');
    cast(db, 'm2', 's1', 'c2');
    expect(() => cast(db, 'm3', 's1', 'c1')).toThrow(/UNIQUE/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_cast_member (id, project_id, story_id, character_id, goal, created_at, updated_at)
           VALUES ('m4', 'p1', 's1', 'c1x', ?, ?, ?)`,
        )
        .run('x', NOW, NOW),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      db.prepare('UPDATE t_cast_member SET goal = ? WHERE id = ?').run('x'.repeat(2001), 'm1'),
    ).toThrow(/CHECK/);
    db.prepare("DELETE FROM t_character WHERE id = 'c1'").run();
    expect(db.prepare('SELECT id FROM t_cast_member').all()).toEqual([{ id: 'm2' }]);
    db.prepare("DELETE FROM t_story WHERE id = 's1'").run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_cast_member').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_character').get()).toEqual({ n: 1 });
  });
});

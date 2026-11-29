/**
 * Pre-M14 G-11 work link migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: all PROJECT migrations apply, the table, its keys and both triggers exist
 * B. Upgrade of an existing project: stories and collections are untouched, no link is invented
 * C. Repeated initialization is a no-op; rollback drops only the table and the two triggers
 * D. Constraints: one link per story and per collection, category values, cascades
 * E. Triggers: story title ↔ bound collection name stay equal without looping; unbound rows untouched
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_WORK_LINK_MIGRATION } from './pre-m14-work-link-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_WORK_LINK_MIGRATION.id);
const NOW = '2026-10-17T00:00:00.000Z';

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_story (id, project_id, title) VALUES ('s1', 'p1', '雾港'), ('s2', 'p1', '灯塔');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '雾港'), ('col2', 'p1', '灯塔'), ('col3', 'p1', '无关');
  `);
}

function link(db: Database.Database, id: string, story: string, collection: string | null): void {
  db.prepare(
    `INSERT INTO t_work_link (id, project_id, story_id, category, collection_id, locked_at, created_at, updated_at)
     VALUES (?, 'p1', ?, 'MOVIE', ?, ?, ?, ?)`,
  ).run(id, story, collection, NOW, NOW, NOW);
}

const title = (db: Database.Database, id: string): string =>
  (db.prepare('SELECT title FROM t_story WHERE id = ?').get(id) as { title: string }).title;
const collectionName = (db: Database.Database, id: string): string =>
  (db.prepare('SELECT name FROM t_character_collection WHERE id = ?').get(id) as { name: string })
    .name;

describe('Pre-M14 G-11 work link migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies with cascade keys and both triggers', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('pre_m14_g11_work_link');
    const fks = (
      db.prepare('PRAGMA foreign_key_list(t_work_link)').all() as Array<{
        from: string;
        table: string;
        on_delete: string;
      }>
    )
      .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
      .sort();
    expect(fks).toEqual([
      'collection_id->t_character_collection:SET NULL',
      'project_id->t_project:CASCADE',
      'story_id->t_story:CASCADE',
    ]);
    const triggers = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_work_link%'",
        )
        .all() as Array<{
        name: string;
      }>
    ).map((t) => t.name);
    expect(triggers.sort()).toEqual(['trg_work_link_collection_name', 'trg_work_link_story_title']);
  });

  it('B. upgrade keeps stories and collections verbatim and invents no link', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const stories = db.prepare('SELECT * FROM t_story ORDER BY id').all();
    const collections = db.prepare('SELECT * FROM t_character_collection ORDER BY id').all();
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['pre_m14_g11_work_link']);
    expect(db.prepare('SELECT * FROM t_story ORDER BY id').all()).toEqual(stories);
    expect(db.prepare('SELECT * FROM t_character_collection ORDER BY id').all()).toEqual(
      collections,
    );
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_work_link').get()).toEqual({ n: 0 });
  });

  it('C. second run is a no-op; rollback drops only the table and the triggers', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    link(db, 'l1', 's1', 'col1');
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(PRE_M14_WORK_LINK_MIGRATION.down);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE name = 't_work_link' OR name LIKE 'trg_work_link%'",
        )
        .all(),
    ).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_story').get()).toEqual({ n: 2 });
    // without the triggers a rename no longer propagates
    db.prepare("UPDATE t_story SET title = '改名' WHERE id = 's1'").run();
    expect(collectionName(db, 'col1')).toBe('雾港');
  });

  it('D. constraints and cascades', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    link(db, 'l1', 's1', 'col1');
    expect(() => link(db, 'l2', 's1', 'col2')).toThrow(/UNIQUE/);
    expect(() => link(db, 'l3', 's2', 'col1')).toThrow(/UNIQUE/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_work_link (id, project_id, story_id, category, locked_at, created_at, updated_at)
           VALUES ('l4', 'p1', 's2', 'FILM', ?, ?, ?)`,
        )
        .run(NOW, NOW, NOW),
    ).toThrow(/CHECK/);
    link(db, 'l5', 's2', null);
    db.prepare("DELETE FROM t_character_collection WHERE id = 'col1'").run();
    expect(db.prepare("SELECT collection_id FROM t_work_link WHERE id = 'l1'").get()).toEqual({
      collection_id: null,
    });
    db.prepare("DELETE FROM t_story WHERE id = 's2'").run();
    expect(db.prepare('SELECT id FROM t_work_link').all()).toEqual([{ id: 'l1' }]);
  });

  it('E. triggers: names stay equal in both directions, once; unbound rows are untouched', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    link(db, 'l1', 's1', 'col1');
    db.prepare("UPDATE t_story SET title = '雾港 二稿' WHERE id = 's1'").run();
    expect(collectionName(db, 'col1')).toBe('雾港 二稿');
    db.prepare("UPDATE t_character_collection SET name = '雾港 终稿' WHERE id = 'col1'").run();
    expect(title(db, 's1')).toBe('雾港 终稿');
    expect(collectionName(db, 'col1')).toBe('雾港 终稿');
    // unbound story / collection: nothing propagates
    db.prepare("UPDATE t_story SET title = '灯塔 二稿' WHERE id = 's2'").run();
    expect(collectionName(db, 'col2')).toBe('灯塔');
    db.prepare("UPDATE t_character_collection SET name = '无关 二' WHERE id = 'col3'").run();
    expect(title(db, 's1')).toBe('雾港 终稿');
    // a name another collection already uses cannot be taken by the story
    expect(() => db.prepare("UPDATE t_story SET title = '灯塔' WHERE id = 's1'").run()).toThrow(
      /UNIQUE/,
    );
    expect(title(db, 's1')).toBe('雾港 终稿');
  });
});

/**
 * M14 C-2 collection platform scope and C-1 action link migrations — real better-sqlite3 + the
 * production MigrationRunner.
 *
 * A. Fresh project: both tables apply with their cascading keys and bounded columns
 * B. Upgrade of an existing project: nothing existing is changed, nothing is backfilled
 * C. Repeated initialization is a no-op; rollback drops only the new tables
 * D. Constraints: one platform per collection, one link per state and action, cascades
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { M14_CHARACTER_ACTION_LINK_MIGRATION } from './m14-character-action-link-migration';
import { M14_CHARACTER_COLLECTION_SCOPE_MIGRATION } from './m14-character-collection-scope-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const NEW_IDS = [
  M14_CHARACTER_COLLECTION_SCOPE_MIGRATION.id,
  M14_CHARACTER_ACTION_LINK_MIGRATION.id,
];
const BEFORE = ALL.filter((m) => !NEW_IDS.includes(m.id));
const NOW = '2026-10-21T00:00:00.000Z';

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'SHORT_DRAMA', '/p1');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '主角');
    INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
      VALUES ('c1', 'p1', 'col1', '林见月', 's1');
    INSERT INTO t_character_state (id, project_id, character_id, name)
      VALUES ('s1', 'p1', 'c1', '默认');
  `);
}

const scope = (db: Database.Database, id: string, platform: string, collection = 'col1'): void => {
  db.prepare(
    `INSERT INTO t_char_collection_scope (id, project_id, collection_id, platform, created_at)
     VALUES (?, 'p1', ?, ?, ?)`,
  ).run(id, collection, platform, NOW);
};
const link = (db: Database.Database, id: string, action: string, name = '行走'): void => {
  db.prepare(
    `INSERT INTO t_char_action_link (id, project_id, state_id, action_id, action_name, created_at)
     VALUES (?, 'p1', 's1', ?, ?, ?)`,
  ).run(id, action, name, NOW);
};

describe('M14 C-2 / C-1 character scope and action link migrations (native)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: both tables apply with project and parent cascade keys', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(expect.arrayContaining(NEW_IDS));
    for (const [table, parents] of [
      ['t_char_collection_scope', ['t_project', 't_character_collection']],
      ['t_char_action_link', ['t_project', 't_character_state']],
    ] as const) {
      const fks = db.prepare(`PRAGMA foreign_key_list(${table})`).all() as Array<{
        table: string;
        on_delete: string;
      }>;
      expect(fks.map((fk) => fk.table).sort()).toEqual([...parents].sort());
      expect(fks.every((fk) => fk.on_delete === 'CASCADE')).toBe(true);
    }
  });

  it('B. upgrade: existing data is unchanged and nothing is backfilled', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const before = db.prepare('SELECT * FROM t_character_state').all();
    expect(runner.run(db, ALL).errors).toEqual([]);
    expect(db.prepare('SELECT * FROM t_character_state').all()).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_collection_scope').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_action_link').get()).toEqual({ n: 0 });
  });

  it('C. repeated initialization is a no-op; rollback drops only the new tables', () => {
    runner.run(db, ALL);
    seed(db);
    expect(runner.run(db, ALL).applied).toEqual([]);
    for (const migration of [...ALL].reverse()) {
      if (!NEW_IDS.includes(migration.id)) continue;
      db.exec(migration.down);
    }
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string;
      }>
    ).map((row) => row.name);
    expect(tables).not.toContain('t_char_collection_scope');
    expect(tables).not.toContain('t_char_action_link');
    expect(tables).toContain('t_character_state');
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_character_state').get()).toEqual({ n: 1 });
  });

  it('D. one platform per collection, only the two platforms, cascades on delete', () => {
    runner.run(db, ALL);
    seed(db);
    scope(db, 'x1', 'SHORT_DRAMA');
    expect(() => scope(db, 'x2', 'MOVIE')).toThrow(/UNIQUE/);
    db.exec(
      `INSERT INTO t_character_collection (id, project_id, name) VALUES ('col2', 'p1', '备用')`,
    );
    expect(() => scope(db, 'x3', 'ADVERT', 'col2')).toThrow(/CHECK/);
    db.exec(`DELETE FROM t_character_collection WHERE id = 'col1'`);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_collection_scope').get()).toEqual({ n: 0 });
  });

  it('D. one link per state and action, bounded columns, removed with the state', () => {
    runner.run(db, ALL);
    seed(db);
    link(db, 'l1', 'a1');
    expect(() => link(db, 'l2', 'a1')).toThrow(/UNIQUE/);
    expect(() => link(db, 'l3', 'a2', '')).toThrow(/CHECK/);
    expect(() => link(db, 'l4', 'a3', '名'.repeat(201))).toThrow(/CHECK/);
    expect(() => link(db, 'l5', '')).toThrow(/CHECK/);
    db.exec(`UPDATE t_character SET default_state_id = 's1'`);
    db.exec(`DELETE FROM t_character_state WHERE id = 's1'`);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_action_link').get()).toEqual({ n: 0 });
  });
});

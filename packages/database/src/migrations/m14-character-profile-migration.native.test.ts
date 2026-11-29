/**
 * M14 C-1 character profile migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: the table applies with its cascading keys
 * B. Upgrade of an existing project (legacy characters and states): nothing is changed or invented
 * C. Repeated initialization is a no-op; rollback only drops the new table
 * D. Constraints: one row per state, every column bounded, cascades
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { M14_CHARACTER_PROFILE_MIGRATION } from './m14-character-profile-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const BEFORE = ALL.filter((m) => m.id !== M14_CHARACTER_PROFILE_MIGRATION.id);
const NOW = '2026-10-21T00:00:00.000Z';

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '主角');
    INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
      VALUES ('c1', 'p1', 'col1', '林见月', 's1');
    INSERT INTO t_character_state (id, project_id, character_id, name, age_label, core_biography_override)
      VALUES ('s1', 'p1', 'c1', '默认', '32', '调查记者'), ('s2', 'p1', 'c1', '少年', '12', NULL);
  `);
}

function profile(
  db: Database.Database,
  id: string,
  state: string,
  column = 'gender',
  value = '女',
): void {
  db.prepare(
    `INSERT INTO t_char_profile (id, project_id, state_id, ${column}, created_at, updated_at)
     VALUES (?, 'p1', ?, ?, ?, ?)`,
  ).run(id, state, value, NOW, NOW);
}

describe('M14 C-1 character profile migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies with project and state cascade keys and the 25 approved columns', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('m14_c01_character_profile');
    const fks = (
      db.prepare('PRAGMA foreign_key_list(t_char_profile)').all() as Array<{
        from: string;
        table: string;
        on_delete: string;
      }>
    )
      .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
      .sort();
    expect(fks).toEqual(['project_id->t_project:CASCADE', 'state_id->t_character_state:CASCADE']);
    const columns = (db.prepare('PRAGMA table_info(t_char_profile)').all() as { name: string }[])
      .map((c) => c.name)
      .filter(
        (name) => !['id', 'project_id', 'state_id', 'created_at', 'updated_at'].includes(name),
      );
    expect(columns).toHaveLength(25);
  });

  it('B. upgrade keeps legacy characters and states verbatim and invents no profile', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const characters = db.prepare('SELECT * FROM t_character ORDER BY id').all();
    const states = db.prepare('SELECT * FROM t_character_state ORDER BY id').all();
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['m14_c01_character_profile']);
    expect(db.prepare('SELECT * FROM t_character ORDER BY id').all()).toEqual(characters);
    expect(db.prepare('SELECT * FROM t_character_state ORDER BY id').all()).toEqual(states);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_profile').get()).toEqual({ n: 0 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('C. repeated initialization is a no-op; rollback drops only the new table', () => {
    runner.run(db, ALL);
    seed(db);
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(M14_CHARACTER_PROFILE_MIGRATION.down);
    expect(
      db.prepare("SELECT 1 FROM sqlite_master WHERE name = 't_char_profile'").get(),
    ).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_character_state').get()).toEqual({ n: 2 });
  });

  describe('D. constraints', () => {
    beforeEach(() => {
      runner.run(db, ALL);
      seed(db);
    });

    it('allows one row per state and refuses a second', () => {
      profile(db, 'f1', 's1');
      profile(db, 'f2', 's2');
      expect(() => profile(db, 'f3', 's1', 'identity', '记者')).toThrow(/UNIQUE/);
    });

    it('bounds every column', () => {
      expect(() => profile(db, 'a', 's1', 'gender', 'x'.repeat(101))).toThrow(/CHECK/);
      profile(db, 'b', 's1', 'gender', 'x'.repeat(100));
      expect(() => profile(db, 'c', 's2', 'face', 'x'.repeat(501))).toThrow(/CHECK/);
      profile(db, 'd', 's2', 'face', 'x'.repeat(500));
    });

    it('needs a real state and project; deleting a state removes only its profile', () => {
      expect(() => profile(db, 'g', 'ghost')).toThrow(/FOREIGN KEY/);
      profile(db, 'f1', 's1');
      profile(db, 'f2', 's2');
      db.exec("DELETE FROM t_character_state WHERE id = 's2'");
      expect(
        (db.prepare('SELECT id FROM t_char_profile').all() as { id: string }[]).map((r) => r.id),
      ).toEqual(['f1']);
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_character_state').get()).toEqual({ n: 1 });
    });
  });
});

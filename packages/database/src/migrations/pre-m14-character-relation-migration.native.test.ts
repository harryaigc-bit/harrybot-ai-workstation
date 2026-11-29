/**
 * Pre-M14 G-08 character relation migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: all PROJECT migrations apply, the table and its keys exist
 * B. Upgrade of an existing project: characters and their notes are untouched, no relation is invented
 * C. Repeated initialization is a no-op; rollback only drops the new table
 * D. Constraints: no self relation, unique (from, to, label), tone / label / note limits, cascades
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_CHARACTER_RELATION_MIGRATION } from './pre-m14-character-relation-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_CHARACTER_RELATION_MIGRATION.id);

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p2', 'P2', 'FILM', '/p2');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '主角');
    INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
      VALUES ('c1', 'p1', 'col1', '林夏', 's1'), ('c2', 'p1', 'col1', '陆沉舟', 's2');
  `);
}

const NOW = '2026-10-17T00:00:00.000Z';
function relation(
  db: Database.Database,
  id: string,
  from: string,
  to: string,
  label: string,
): void {
  db.prepare(
    `INSERT INTO t_char_relation (id, project_id, from_character_id, to_character_id, label, tone, created_at, updated_at)
     VALUES (?, 'p1', ?, ?, ?, 'NEUTRAL', ?, ?)`,
  ).run(id, from, to, label, NOW, NOW);
}

describe('Pre-M14 G-08 character relation migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies with project/character cascade keys', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('pre_m14_g08_character_relation');
    const fks = (
      db.prepare('PRAGMA foreign_key_list(t_char_relation)').all() as Array<{
        from: string;
        table: string;
        on_delete: string;
      }>
    )
      .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
      .sort();
    expect(fks).toEqual([
      'from_character_id->t_character:CASCADE',
      'project_id->t_project:CASCADE',
      'to_character_id->t_character:CASCADE',
    ]);
  });

  it('B. upgrade keeps existing characters verbatim and invents no relation', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const before = db.prepare('SELECT * FROM t_character ORDER BY id').all();
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['pre_m14_g08_character_relation']);
    expect(db.prepare('SELECT * FROM t_character ORDER BY id').all()).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_relation').get()).toEqual({ n: 0 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('C. repeated initialization is a no-op; rollback drops only the new table', () => {
    runner.run(db, ALL);
    seed(db);
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(PRE_M14_CHARACTER_RELATION_MIGRATION.down);
    expect(
      db.prepare("SELECT 1 FROM sqlite_master WHERE name = 't_char_relation'").get(),
    ).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_character').get()).toEqual({ n: 2 });
  });

  describe('D. constraints', () => {
    beforeEach(() => {
      runner.run(db, ALL);
      seed(db);
    });

    it('refuses a self relation and a duplicate (from, to, label)', () => {
      expect(() => relation(db, 'r0', 'c1', 'c1', '自己')).toThrow(/CHECK/);
      relation(db, 'r1', 'c1', 'c2', '同盟');
      expect(() => relation(db, 'r2', 'c1', 'c2', '同盟')).toThrow(/UNIQUE/);
      relation(db, 'r3', 'c2', 'c1', '同盟'); // the other direction is a different relation
      relation(db, 'r4', 'c1', 'c2', '旧识'); // another label is a different relation
    });

    it('limits tone, label and note', () => {
      const insert = (tone: string, label: string, note: string | null): unknown =>
        db
          .prepare(
            `INSERT INTO t_char_relation (id, project_id, from_character_id, to_character_id, label, tone, note, created_at, updated_at)
             VALUES (lower(hex(randomblob(8))), 'p1', 'c1', 'c2', ?, ?, ?, ?, ?)`,
          )
          .run(label, tone, note, NOW, NOW);
      expect(() => insert('LOVE', 'x', null)).toThrow(/CHECK/);
      expect(() => insert('NEUTRAL', '', null)).toThrow(/CHECK/);
      expect(() => insert('NEUTRAL', 'x'.repeat(41), null)).toThrow(/CHECK/);
      expect(() => insert('NEUTRAL', 'ok', 'n'.repeat(501))).toThrow(/CHECK/);
      expect(() => insert('POSITIVE', 'ok', 'n'.repeat(500))).not.toThrow();
    });

    it('endpoints must exist; deleting a character removes only its relations', () => {
      expect(() => relation(db, 'r9', 'c1', 'ghost', '同盟')).toThrow(/FOREIGN KEY/);
      db.exec(`INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
               VALUES ('c3', 'p1', 'col1', '阿岚', 's3')`);
      relation(db, 'r1', 'c1', 'c2', '同盟');
      relation(db, 'r2', 'c3', 'c1', '旧识');
      relation(db, 'r3', 'c2', 'c3', '对立');
      db.exec("DELETE FROM t_character WHERE id = 'c3'");
      expect(
        (db.prepare('SELECT id FROM t_char_relation ORDER BY id').all() as { id: string }[]).map(
          (r) => r.id,
        ),
      ).toEqual(['r1']);
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_character').get()).toEqual({ n: 2 });
    });
  });
});

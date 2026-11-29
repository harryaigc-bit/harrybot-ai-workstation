/**
 * Pre-M14 G-07 library catalog migration — real better-sqlite3 + production GLOBAL migrations
 *
 * A. Fresh Global database: the catalog exists, 5 shot + 6 lighting SYSTEM categories are seeded, nothing else
 * B. Upgrade of an existing Global database: entries are untouched and have no category
 * C. Repeated initialization is a no-op
 * D. Constraints: library keys, depth <= 3, parent/depth tie, unique sibling names, FK behaviour
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import {
  PRE_M14_LIBRARY_CATALOG_MIGRATION,
  LIBRARY_KEYS,
} from './pre-m14-library-catalog-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_LIBRARY_CATALOG_MIGRATION.id);
const NOW = '2026-10-17T00:00:00.000Z';

function category(
  db: Database.Database,
  id: string,
  key: string,
  parent: string | null,
  depth: number,
  name: string,
): void {
  db.prepare(
    `INSERT INTO t_library_category (id, library_key, parent_id, depth, name, origin, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'USER', 0, ?, ?)`,
  ).run(id, key, parent, depth, name, NOW, NOW);
}

describe('Pre-M14 G-07 library catalog migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh database: catalog table, entry column and the fixed structural categories only', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(LIBRARY_KEYS).toHaveLength(10);
    const rows = db
      .prepare(
        'SELECT library_key, name, origin, depth FROM t_library_category ORDER BY library_key, sort_order',
      )
      .all() as Array<{ library_key: string; name: string; origin: string; depth: number }>;
    expect(rows.filter((r) => r.library_key === 'SHOT').map((r) => r.name)).toEqual([
      '景别',
      '焦段',
      '运镜',
      '构图',
      '镜头目的',
    ]);
    expect(rows.filter((r) => r.library_key === 'LIGHTING').map((r) => r.name)).toEqual([
      '布光方案',
      '光位方向',
      '光质',
      '明暗关系',
      '色彩与色温',
      '叙事光影',
    ]);
    expect(rows).toHaveLength(11);
    expect(rows.every((r) => r.origin === 'SYSTEM' && r.depth === 1)).toBe(true);
    expect(
      (db.prepare('PRAGMA table_info(t_database_entry)').all() as Array<{ name: string }>).some(
        (c) => c.name === 'library_category_id',
      ),
    ).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_database_entry').get()).toEqual({ n: 0 });
  });

  it('B. upgrade keeps existing entries verbatim and gives them no category', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    db.exec(`INSERT INTO t_database_entry (id, category, name, description) VALUES ('e1', 'ACTION', '行走', '原有'),
             ('e2', 'EXPRESSION', '微笑', NULL)`);
    const before = db.prepare('SELECT * FROM t_database_entry ORDER BY id').all();
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['pre_m14_g07_library_catalog']);
    const after = db.prepare('SELECT * FROM t_database_entry ORDER BY id').all() as Array<
      Record<string, unknown>
    >;
    expect(after.map(({ library_category_id: _c, ...row }) => row)).toEqual(before);
    expect(after.every((r) => r['library_category_id'] === null)).toBe(true);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('C. repeated initialization is a no-op', () => {
    runner.run(db, ALL);
    expect(runner.run(db, ALL).applied).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_library_category').get()).toEqual({ n: 11 });
  });

  describe('D. constraints', () => {
    beforeEach(() => {
      runner.run(db, ALL);
    });

    it('library key, depth and the parent/depth tie are enforced', () => {
      expect(() => category(db, 'x1', 'WEAPONS', null, 1, '甲')).toThrow(/CHECK/);
      expect(() => category(db, 'x2', 'PROP', null, 2, '甲')).toThrow(/CHECK/); // root must be depth 1
      category(db, 'p1', 'PROP', null, 1, '甲');
      expect(() => category(db, 'x3', 'PROP', 'p1', 1, '乙')).toThrow(/CHECK/); // child cannot be depth 1
      category(db, 'p2', 'PROP', 'p1', 2, '乙');
      category(db, 'p3', 'PROP', 'p2', 3, '丙');
      expect(() => category(db, 'x4', 'PROP', 'p3', 4, '丁')).toThrow(/CHECK/); // depth <= 3
      expect(() => category(db, 'x5', 'PROP', 'ghost', 2, '戊')).toThrow(/FOREIGN KEY/);
    });

    it('sibling names are unique, also at the root (NULL parent), per library', () => {
      category(db, 'p1', 'PROP', null, 1, '甲');
      expect(() => category(db, 'p2', 'PROP', null, 1, '甲')).toThrow(/UNIQUE/);
      category(db, 'c1', 'COSTUME', null, 1, '甲'); // another library
      category(db, 'p3', 'PROP', 'p1', 2, '乙');
      expect(() => category(db, 'p4', 'PROP', 'p1', 2, '乙')).toThrow(/UNIQUE/);
      category(db, 'p5', 'PROP', 'p3', 3, '乙'); // another parent
    });

    it('a parent with children cannot be deleted; deleting a category keeps its entries', () => {
      category(db, 'p1', 'PROP', null, 1, '甲');
      category(db, 'p2', 'PROP', 'p1', 2, '乙');
      expect(() => db.exec("DELETE FROM t_library_category WHERE id = 'p1'")).toThrow(
        /FOREIGN KEY/,
      );
      db.exec(
        `INSERT INTO t_database_entry (id, category, name, library_category_id) VALUES ('e1', 'PROP', '剑', 'p2')`,
      );
      db.exec("DELETE FROM t_library_category WHERE id = 'p2'");
      expect(
        db.prepare("SELECT library_category_id AS c FROM t_database_entry WHERE id = 'e1'").get(),
      ).toEqual({
        c: null,
      });
    });
  });
});

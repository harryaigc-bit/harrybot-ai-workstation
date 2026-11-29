import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { getMigrationsForScope } from './builtin-migrations';
import { MigrationRunner } from './migration-runner';
import { DATABASE_SCOPES } from '../contexts/database-scope';

describe('Expression Library side-value migration', () => {
  it('upgrades existing expressions without changing scalar AUs, is idempotent, and rolls back', () => {
    const db = new Database(':memory:');
    try {
      const all = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
      const id = 'm08c_facs_final_expression_side_values';
      const runner = new MigrationRunner();
      expect(
        runner.run(
          db,
          all.filter((m) => m.id !== id),
        ).errors,
      ).toEqual([]);
      db.prepare("INSERT INTO t_expression(id,name,mode) VALUES ('e','Existing','STATIC')").run();
      db.prepare(
        "INSERT INTO t_expression_au(id,expression_id,au_number,intensity) VALUES ('a','e','AU12',0.6)",
      ).run();
      expect(runner.run(db, all).applied.map((m) => m.id)).toEqual([id]);
      expect(
        db.prepare('SELECT intensity,left_value,right_value FROM t_expression_au').get(),
      ).toEqual({ intensity: 0.6, left_value: null, right_value: null });
      expect(runner.run(db, all).applied).toEqual([]);
      expect(() => db.prepare('UPDATE t_expression_au SET left_value=.25').run()).toThrow();
      expect(() =>
        db.prepare('UPDATE t_expression_au SET left_value=.25,right_value=1.1').run(),
      ).toThrow();
      db.prepare('UPDATE t_expression_au SET left_value=.25,right_value=.8').run();
      expect(db.prepare('SELECT left_value,right_value FROM t_expression_au').get()).toEqual({
        left_value: 0.25,
        right_value: 0.8,
      });
      const migration = all.find((m) => m.id === id);
      if (!migration?.down) throw new Error('Missing rollback');
      db.exec(migration.down);
      expect(db.prepare('SELECT intensity FROM t_expression_au').get()).toEqual({ intensity: 0.6 });
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });
});

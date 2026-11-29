/**
 * MigrationRunner.rollback must undo the migration that was applied LAST, even when several migrations
 * carry an identical `applied_at` (millisecond resolution: on a fast machine the pre-M14 migration and its
 * CR-02a child are applied within the same millisecond). Before the insertion-order tie-breaker the answer
 * to "which one is last" was ambiguous and the pre-M14 rollback test failed intermittently.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

const migration = (id: string): MigrationDefinition => ({
  id,
  description: `migration ${id}`,
  scope: DATABASE_SCOPES.PROJECT,
  up: `CREATE TABLE t_${id} (id TEXT PRIMARY KEY);`,
  down: `DROP TABLE t_${id};`,
});
const MIGRATIONS = [migration('a'), migration('b'), migration('c')];
const tables = (db: Database.Database): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 't_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>
  ).map((r) => r.name);

describe('MigrationRunner.rollback order', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = new Database(':memory:');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-18T00:00:00.000Z')); // every applied_at is identical
  });
  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  it('rolls back the last-applied migration when all applied_at values are identical', () => {
    const runner = new MigrationRunner();
    runner.run(db, MIGRATIONS);
    const stamps = db.prepare('SELECT DISTINCT applied_at FROM _migrations').all();
    expect(stamps).toHaveLength(1); // the premise: a tie on the timestamp
    expect(tables(db)).toEqual(['t_a', 't_b', 't_c']);

    expect(runner.rollback(db, MIGRATIONS)).toBe(true);
    expect(tables(db)).toEqual(['t_a', 't_b']);
    expect(runner.rollback(db, MIGRATIONS)).toBe(true);
    expect(tables(db)).toEqual(['t_a']);
    expect(runner.rollback(db, MIGRATIONS)).toBe(true);
    expect(tables(db)).toEqual([]);
    expect(runner.rollback(db, MIGRATIONS)).toBe(false); // nothing left
  });

  it('still orders by time first: a later timestamp wins over insertion order', () => {
    const runner = new MigrationRunner();
    runner.run(db, [migration('a')]);
    vi.setSystemTime(new Date('2026-10-18T00:00:01.000Z'));
    runner.run(db, [migration('b')]);
    expect(runner.rollback(db, [migration('a'), migration('b')])).toBe(true);
    expect(tables(db)).toEqual(['t_a']);
  });
});

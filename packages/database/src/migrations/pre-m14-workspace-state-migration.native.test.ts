/**
 * Pre-M14 DEC-03 workspace state migration — real better-sqlite3 + production MigrationRunner
 * (application registry scope): fresh apply, upgrade keeps existing registry data, idempotent,
 * rollback drops only the new table, constraints.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_WORKSPACE_STATE_MIGRATION } from './pre-m14-workspace-state-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_WORKSPACE_STATE_MIGRATION.id);
const insert = (db: Database.Database, scope: string, json: string): void => {
  db.prepare(
    `INSERT INTO t_workspace_state (scope, project_id, story_id, state_json, updated_at) VALUES (?, 'p', 's', ?, 'n')`,
  ).run(scope, json);
};

describe('Pre-M14 workspace state migration (native, application registry)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('applies last in the registry scope and creates the table', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('pre_m14_workspace_state');
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE name = 't_workspace_state'").get(),
    ).toBeTruthy();
  });

  it('upgrade keeps registered projects and settings verbatim', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    db.prepare(
      `INSERT INTO t_registered_project (id, project_id, project_path, last_seen_at) VALUES ('r1', 'p1', '/x', 'n')`,
    ).run();
    db.prepare(`INSERT INTO t_app_setting (key, value) VALUES ('backup_root', '/b')`).run();
    const projects = db.prepare('SELECT * FROM t_registered_project').all();
    const settings = db.prepare('SELECT * FROM t_app_setting').all();
    expect(runner.run(db, ALL).applied.map((m) => m.id)).toEqual(['pre_m14_workspace_state']);
    expect(db.prepare('SELECT * FROM t_registered_project').all()).toEqual(projects);
    expect(db.prepare('SELECT * FROM t_app_setting').all()).toEqual(settings);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_workspace_state').get()).toEqual({ n: 0 });
  });

  it('second run is a no-op; rollback drops only the new table', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    insert(db, 'WRITING', '{}');
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(PRE_M14_WORKSPACE_STATE_MIGRATION.down);
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE name = 't_workspace_state'").get(),
    ).toBeUndefined();
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE name = 't_registered_project'").get(),
    ).toBeTruthy();
  });

  it('constraints: closed scope list, one row per (scope, project, story), size cap', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    insert(db, 'WRITING', '{"tab":"story"}');
    expect(() => insert(db, 'WRITING', '{}')).toThrow(/UNIQUE|PRIMARY/);
    expect(() => insert(db, 'CHARACTERS', '{}')).toThrow(/CHECK/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_workspace_state (scope, project_id, story_id, state_json, updated_at) VALUES ('WRITING', 'p', 's2', ?, 'n')`,
        )
        .run('x'.repeat(4097)),
    ).toThrow(/CHECK/);
  });
});

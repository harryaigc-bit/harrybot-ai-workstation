import { expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseClient, DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '../index';

it('appends a Project-only Prompt Workspace migration without backfilling legacy profiles', () => {
  const base = resolve('../../.tmp/m09/workspace-migrations');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  try {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    expect(new MigrationRunner().run(client.getDb(), migrations).errors).toEqual([]);
    expect(
      client
        .getDb()
        .prepare("SELECT name FROM sqlite_master WHERE name='t_prompt_workspace'")
        .get(),
    ).toBeDefined();
    expect(
      getMigrationsForScope(DATABASE_SCOPES.GLOBAL).some((migration) =>
        migration.id.startsWith('m09'),
      ),
    ).toBe(false);
    expect(
      getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY).some((migration) =>
        migration.id.startsWith('m09'),
      ),
    ).toBe(false);
    expect(new MigrationRunner().run(client.getDb(), migrations).applied).toEqual([]);
  } finally {
    client.disconnect();
    if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  }
});

it('upgrades a populated M08 project without rewriting its facts or adding a creative profile', () => {
  const base = resolve('../../.tmp/m09/workspace-migrations');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'legacy-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  try {
    const db = client.getDb();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const historical = migrations.filter((item) => !item.id.startsWith('m09'));
    const runner = new MigrationRunner();
    expect(runner.run(db, historical).errors).toEqual([]);
    const id = randomUUID();
    db.prepare('INSERT INTO t_project (id,name,type,storage_path,metadata) VALUES (?,?,?,?,?)').run(
      id,
      'legacy',
      'MOVIE',
      root,
      '{"authored":"M08"}',
    );
    const original = db.prepare('SELECT * FROM t_project WHERE id=?').get(id);
    expect(runner.run(db, migrations).applied.map((item) => item.id)).toEqual([
      'm09_a10_prompt_workspace',
    ]);
    expect(db.prepare('SELECT * FROM t_project WHERE id=?').get(id)).toEqual(original);
    expect(db.prepare('SELECT * FROM t_prompt_workspace').all()).toEqual([]);
    expect(runner.run(db, migrations).applied).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  } finally {
    client.disconnect();
    if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  }
});

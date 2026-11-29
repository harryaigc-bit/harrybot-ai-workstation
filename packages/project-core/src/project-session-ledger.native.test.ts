import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { getMigrationsForScope, DATABASE_SCOPES } from '@hairuibo/database';
import { ProjectService } from './project-service';
import { ProjectSessionService } from './project-session-service';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

const Database = createRequire(new URL('../../database/package.json', import.meta.url))(
  'better-sqlite3',
) as typeof import('better-sqlite3');

describe('H02 actual project migration ledger (native)', () => {
  let root: string;
  let session: ProjectSessionService;
  beforeEach(() => {
    const base = resolve('../../.tmp/m09/session-ledger');
    mkdirSync(base, { recursive: true });
    root = mkdtempSync(join(base, 'case-'));
    session = new ProjectSessionService();
  });
  afterEach(async () => {
    await session.close();
    vi.restoreAllMocks();
    if (!root.startsWith(resolve('../../.tmp/m09/session-ledger') + sep))
      throw new Error('Unsafe session-ledger cleanup path');
    rmSync(root, { recursive: true, force: true });
  });
  async function fixture() {
    const project = await new ProjectService().create({
      name: 'ledger',
      type: 'MOVIE',
      storageParent: root,
    });
    const db = new Database(project.projectDbPath);
    db.prepare(
      "INSERT INTO t_story(id,project_id,title,synopsis) VALUES ('story', ?, '正文', '原始内容')",
    ).run(project.project.id);
    db.close();
    return project;
  }
  function downgrade(path: string) {
    const db = new Database(path);
    const migrations = [...getMigrationsForScope(DATABASE_SCOPES.PROJECT)].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const last = migrations.at(-1)!;
    db.exec(last.down);
    db.prepare('DELETE FROM _migrations WHERE id = ?').run(last.id);
    db.close();
    return last;
  }
  it('migrates current-format old ledger before exposing populated services, then opens idempotently', async () => {
    const p = await fixture();
    const last = downgrade(p.projectDbPath);
    await session.open({ projectId: p.project.id, projectRoot: p.projectRoot });
    expect(session.getDb().prepare('SELECT id FROM _migrations WHERE id=?').get(last.id)).toEqual({
      id: last.id,
    });
    expect(session.getDb().prepare('SELECT synopsis FROM t_story').get()).toEqual({
      synopsis: '原始内容',
    });
    await session.close();
    await session.open({ projectId: p.project.id, projectRoot: p.projectRoot });
    expect(session.getDb().prepare('SELECT COUNT(*) n FROM _migrations').get()).toEqual({
      n: getMigrationsForScope(DATABASE_SCOPES.PROJECT).length,
    });
  });
  it.each([{ readOnly: true }, { autoMigrate: false }])(
    'rejects old ledger without changing the DB for %j',
    async (options) => {
      const p = await fixture();
      downgrade(p.projectDbPath);
      const before = readFileSync(p.projectDbPath);
      await expect(
        session.open({ projectId: p.project.id, projectRoot: p.projectRoot, ...options }),
      ).rejects.toMatchObject({ code: PROJECT_ERROR_CODES.PROJECT_MIGRATION_REQUIRED });
      expect(session.isOpen()).toBe(false);
      expect(readFileSync(p.projectDbPath)).toEqual(before);
    },
  );
  it('opens a current ledger read-only without changing lastOpenedAt and rejects actual SQL writes', async () => {
    const p = await fixture();
    const before = readFileSync(p.projectDbPath);
    await session.open({ projectId: p.project.id, projectRoot: p.projectRoot, readOnly: true });
    expect(() => session.getDb().prepare("UPDATE t_story SET title='changed'").run()).toThrow(
      /readonly/i,
    );
    await session.close();
    expect(readFileSync(p.projectDbPath)).toEqual(before);
  });
  it('rejects an unknown future ledger before publishing a session or updating any fact', async () => {
    const p = await fixture();
    const db = new Database(p.projectDbPath);
    db.prepare("INSERT INTO _migrations VALUES ('z_future', 'newer', 'now')").run();
    db.close();
    const before = readFileSync(p.projectDbPath);
    await expect(
      session.open({ projectId: p.project.id, projectRoot: p.projectRoot }),
    ).rejects.toMatchObject({ code: PROJECT_ERROR_CODES.PROJECT_FORMAT_UNSUPPORTED });
    expect(session.isOpen()).toBe(false);
    expect(readFileSync(p.projectDbPath)).toEqual(before);
  });
  it('rolls back all pending migrations if a later migration fails', async () => {
    const p = await fixture();
    const last = downgrade(p.projectDbPath);
    const db = new Database(p.projectDbPath);
    db.exec('CREATE TABLE h02_collision (id TEXT)');
    db.close();
    const database = await import('@hairuibo/database');
    vi.spyOn(database, 'getMigrationsForScope').mockReturnValue([
      ...getMigrationsForScope(DATABASE_SCOPES.PROJECT),
      {
        id: 'z_failure',
        description: 'forced SQL failure',
        scope: DATABASE_SCOPES.PROJECT,
        up: 'CREATE TABLE h02_collision (id TEXT)',
        down: '',
      },
    ]);
    await expect(
      session.open({ projectId: p.project.id, projectRoot: p.projectRoot }),
    ).rejects.toThrow(/Migration failed/);
    expect(session.isOpen()).toBe(false);
    const check = new Database(p.projectDbPath, { readonly: true });
    expect(check.prepare('SELECT id FROM _migrations WHERE id=?').get(last.id)).toBeUndefined();
    expect(check.prepare('SELECT synopsis FROM t_story').get()).toEqual({ synopsis: '原始内容' });
    check.close();
  });
});

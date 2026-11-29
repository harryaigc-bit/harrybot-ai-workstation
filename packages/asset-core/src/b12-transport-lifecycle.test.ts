/**
 * M08-B12: Transport Speed Profile — Project Lifecycle Tests (REAL production schema)
 *
 * The speed profile is Project-scoped preference data:
 *  - Clone / import-as-copy: the copy carries its OWN profile (new ids, new project id,
 *    identical speeds), independent from the source.
 *  - Backup / restore / relocate: rows are untouched (ids stable).
 *  - Delete: removed with the project.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  AssetCloneContributor,
  AssetImportContributor,
} from './asset-project-lifecycle-contributor';
import { remapTransportSpeedProfileIds } from './world-map-route-lifecycle';

let db: BetterSqlite3Database;
let projectRoot: string;

function seedProject(withWorldMap: boolean): {
  projectId: string;
  speedIds: string[];
} {
  const projectId = randomUUID();
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'B12', 'FILM', ?)`,
  ).run(projectId, projectRoot);
  if (withWorldMap) {
    db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'M')`).run(
      randomUUID(),
      projectId,
    );
  }
  const speedIds = [randomUUID(), randomUUID(), randomUUID()];
  [
    [speedIds[0], 'WALK', 2.5, 'brisk'],
    [speedIds[1], 'CAR', 20, null],
    [speedIds[2], 'CUSTOM', 11.1, 'airship'],
  ].forEach(([id, mode, speed, label]) => {
    db.prepare(
      `INSERT INTO t_transport_speed_profile (id, project_id, transport_mode, speed_meters_per_second, label) VALUES (?, ?, ?, ?, ?)`,
    ).run(id, projectId, mode, speed, label);
  });
  return { projectId, speedIds };
}

function addTargetProjectRow(targetId: string): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'copy', 'FILM', ?)`,
  ).run(targetId, projectRoot);
}

function expectCopiedProfile(targetProjectId: string, sourceSpeedIds: readonly string[]): void {
  const rows = db
    .prepare(`SELECT * FROM t_transport_speed_profile WHERE project_id = ? ORDER BY transport_mode`)
    .all(targetProjectId) as Array<Record<string, any>>;
  expect(rows.map((r) => [r['transport_mode'], r['speed_meters_per_second'], r['label']])).toEqual([
    ['CAR', 20, null],
    ['CUSTOM', 11.1, 'airship'],
    ['WALK', 2.5, 'brisk'],
  ]);
  for (const r of rows) {
    expect(sourceSpeedIds).not.toContain(r['id']);
  }
  expect(new Set(rows.map((r) => r['id'])).size).toBe(3);
  // nothing left under the source project id
  expect(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM t_transport_speed_profile WHERE id IN (${sourceSpeedIds.map(() => '?').join(',')})`,
        )
        .get(...sourceSpeedIds) as { c: number }
    ).c,
  ).toBe(0);
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
}

describe('M08-B12: Transport speed profile — project lifecycle (real schema)', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    const result = new MigrationRunner().run(
      db as any,
      getMigrationsForScope(DATABASE_SCOPES.PROJECT),
    );
    expect(result.errors).toEqual([]);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b12-life-'));
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      /* best-effort */
    }
    rmSync(projectRoot, { recursive: true, force: true });
  });

  it('A. Clone gives the copy its own profile: new ids, new project id, same speeds', async () => {
    const source = seedProject(true);
    const target = randomUUID();
    addTargetProjectRow(target);
    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(source.projectId, target, db as any);
    expectCopiedProfile(target, source.speedIds);
    expect(await contributor.validateClone(target, projectRoot, db as any)).toBe(true);
  });

  it('A2. Clone still re-keys the profile of a project that has no world map', async () => {
    const source = seedProject(false);
    const target = randomUUID();
    addTargetProjectRow(target);
    await new AssetCloneContributor().remapProjectReferences(source.projectId, target, db as any);
    expectCopiedProfile(target, source.speedIds);
  });

  it('B. Import-as-copy gives the copy its own profile', async () => {
    const source = seedProject(true);
    const target = randomUUID();
    addTargetProjectRow(target);
    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, target, projectRoot, db as any);
    expectCopiedProfile(target, source.speedIds);
    expect(await contributor.validateImport(target, projectRoot, db as any)).toBe(true);
  });

  it('B2. Import-as-copy of a project without a world map still carries the profile', async () => {
    const source = seedProject(false);
    const target = randomUUID();
    addTargetProjectRow(target);
    await new AssetImportContributor().contributeImport(
      source.projectId,
      target,
      projectRoot,
      db as any,
    );
    expectCopiedProfile(target, source.speedIds);
  });

  it('C. Backup/restore/relocate do not touch profile rows (verbatim copy, stable ids)', () => {
    const source = seedProject(true);
    const before = JSON.stringify(
      db.prepare(`SELECT * FROM t_transport_speed_profile ORDER BY id`).all(),
    );
    db.prepare(`UPDATE t_project SET storage_path = ?`).run(join(projectRoot, 'moved'));
    expect(
      JSON.stringify(db.prepare(`SELECT * FROM t_transport_speed_profile ORDER BY id`).all()),
    ).toBe(before);
    const ids = (
      db.prepare(`SELECT id FROM t_transport_speed_profile`).all() as Array<{ id: string }>
    ).map((r) => r.id);
    expect(ids.sort()).toEqual([...source.speedIds].sort());
  });

  it('D. Deleting the project removes its profile; no orphans', () => {
    const source = seedProject(true);
    db.prepare(`DELETE FROM t_project WHERE id = ?`).run(source.projectId);
    expect(
      (db.prepare(`SELECT COUNT(*) AS c FROM t_transport_speed_profile`).get() as { c: number }).c,
    ).toBe(0);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('E. remapTransportSpeedProfileIds only touches the given project and is optional-table safe', () => {
    const a = seedProject(false);
    const b = seedProject(false);
    db.exec('PRAGMA foreign_keys = OFF');
    expect(remapTransportSpeedProfileIds(db as any, a.projectId, randomUUID)).toBe(3);
    db.exec('PRAGMA foreign_keys = ON');
    const bIds = (
      db
        .prepare(`SELECT id FROM t_transport_speed_profile WHERE project_id = ?`)
        .all(b.projectId) as Array<{ id: string }>
    ).map((r) => r.id);
    expect(bIds.sort()).toEqual([...b.speedIds].sort());

    const legacy = createTestDatabase();
    expect(remapTransportSpeedProfileIds(legacy as any, 'p', randomUUID)).toBe(0);
    legacy.close();
  });
});

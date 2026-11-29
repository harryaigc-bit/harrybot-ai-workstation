/**
 * CR-07: the live spatial scene through the REAL project lifecycle (native)
 *
 * Real project databases (production migrations), a real imported Asset, a scene saved through the
 * production service, then full-project clone, export -> import and backup -> restore. Clone / import
 * remap every id (objects, parents, map, project, model asset references, also the one embedded in
 * representation_json); backup -> restore keeps rows exactly; an unresolvable model reference fails the
 * whole copy. B14 single-map packages: see cr04-b14-package-lifecycle.native.test.ts (package 1.1.0
 * carries the scene since CR-04 B14).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  WorldMapSpatialService,
  getMigrationsForScope,
} from '@hairuibo/database';
import { AssetImportService, registerAssetContributors } from '@hairuibo/asset-core';
import { registerCharacterContributors } from '@hairuibo/character-core';
import { registerStoryContributors } from '@hairuibo/story-engine';
import { registerLocationContributors } from '@hairuibo/location-core';
import { registerScreenplayContributors } from '@hairuibo/screenplay-engine';
import {
  ProjectBackupService,
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
  ProjectManifestService,
  ProjectRepository,
  ProjectRestoreService,
} from '@hairuibo/project-core';
import {
  createSpatialObject,
  replaceRepresentation,
  sceneToArray,
  type CreateSpatialInput,
  type SpatialKind,
  type SpatialObject,
  type SpatialScene,
} from '@hairuibo/shared-types';

const TMP_BASE = resolve('../../.tmp/cr07/lifecycle');
const SOURCE = randomUUID();
type Db = ReturnType<DatabaseClient['getDb']>;

let n = 0;
const oid = (): string => `life-${String(++n).padStart(8, '0')}`;

describe('CR-07 spatial scene lifecycle (native)', () => {
  let caseDir: string;
  let root: string;
  let client: DatabaseClient;
  let assetId: string;
  let assetVersionId: string;
  const clients: DatabaseClient[] = [];

  const open = (dir: string): DatabaseClient => {
    const c = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: dir });
    c.connect();
    clients.push(c);
    return c;
  };
  const services = () => {
    const all = [
      new ProjectDuplicateService(),
      new ProjectBackupService(),
      new ProjectRestoreService(),
      new ProjectExportService(),
      new ProjectImportService(),
    ] as const;
    for (const register of [
      registerAssetContributors,
      registerCharacterContributors,
      registerStoryContributors,
      registerLocationContributors,
      registerScreenplayContributors,
    ])
      register(...all);
    return all;
  };
  const rows = (db: Db, table: string): unknown[] =>
    db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
  const scene = (db: Db): SpatialObject[] => {
    const map = db.prepare('SELECT id, project_id FROM t_world_map').get() as {
      id: string;
      project_id: string;
    };
    return new WorldMapSpatialService(db).load(map.project_id, map.id).objects as SpatialObject[];
  };

  beforeEach(async () => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'source');
    const external = join(caseDir, 'user-files');
    mkdirSync(external, { recursive: true });
    client = open(root);
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'source', 'MOVIE', ?)`,
    ).run(SOURCE, root);
    db.exec(`INSERT INTO t_world_map (id, project_id, name) VALUES ('world', '${SOURCE}', '地图')`);
    db.prepare(
      "UPDATE t_project SET created_at = '2026-10-12T00:00:00.000Z', updated_at = '2026-10-12T00:00:00.000Z'",
    ).run();
    const manifests = new ProjectManifestService();
    manifests.writeManifest(
      root,
      manifests.createManifestFromProject(new ProjectRepository(db).findById(SOURCE)!),
    );

    const importer = new AssetImportService(db, { projectRoot: root });
    writeFileSync(join(external, 'chair.bin'), Buffer.from('chair-model-bytes'));
    const imported = await importer.importFile(SOURCE, join(external, 'chair.bin'));
    if (imported.status !== 'IMPORTED') throw new Error('import failed');
    assetId = imported.assetId;
    assetVersionId = (
      db.prepare('SELECT id FROM t_asset_version WHERE asset_id = ?').get(assetId) as { id: string }
    ).id;
    rmSync(external, { recursive: true, force: true });

    // a house with a chair whose geometry is a future model reference
    const ids = { b: oid(), f: oid(), r: oid(), c: oid(), o: oid(), rv: oid() };
    const add = (
      s: SpatialScene,
      kind: SpatialKind,
      extra: Partial<CreateSpatialInput>,
    ): SpatialScene => {
      const r = createSpatialObject(s, {
        id: oid(),
        projectId: SOURCE,
        worldMapId: 'world',
        kind,
        ...extra,
      });
      if (!r.ok) throw new Error(r.issue.message);
      return r.value;
    };
    let s: SpatialScene = new Map();
    s = add(s, 'BUILDING', {
      id: ids.b,
      name: '客栈',
      transform: { position: { x: 10, y: 20, z: 1 }, rotation: { yaw: 30, pitch: 2, roll: 1 } },
    });
    s = add(s, 'FLOOR', {
      id: ids.f,
      name: '一层',
      parentId: ids.b,
      transform: { position: { x: 0, y: 0, z: 0.5 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    });
    s = add(s, 'ROOM', {
      id: ids.r,
      name: '客房',
      parentId: ids.f,
      transform: { position: { x: 1, y: 1, z: 0.3 }, rotation: { yaw: 5, pitch: 0, roll: 0 } },
    });
    s = add(s, 'FURNITURE', {
      id: ids.c,
      name: '椅子',
      parentId: ids.r,
      transform: { position: { x: 2, y: 0, z: 0 }, rotation: { yaw: 45, pitch: 0, roll: 0 } },
    });
    s = add(s, 'OBSTACLE', { id: ids.o, name: '巨石' });
    s = add(s, 'RIVER', { id: ids.rv, name: '清河' });
    const withModel = replaceRepresentation(s, ids.c, {
      type: 'ASSET_MODEL',
      assetId,
      assetVersionId,
      fallbackShape: 'BOX',
      color: '#aa5533',
    });
    if (!withModel.ok) throw new Error(withModel.issue.message);
    new WorldMapSpatialService(db).save({
      projectId: SOURCE,
      worldMapId: 'world',
      expectedRevision: 0,
      objects: sceneToArray(withModel.value),
    });
  });

  afterEach(() => {
    for (const c of clients.splice(0)) {
      try {
        c.dispose();
      } catch {
        /* already closed */
      }
    }
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('close + reopen restores the exact scene', () => {
    const before = scene(client.getDb());
    expect(before).toHaveLength(6);
    client.dispose();
    client = open(root);
    expect(scene(client.getDb())).toEqual(before);
  });

  it.each(['clone', 'import'] as const)(
    '%s remaps every id consistently and keeps geometry, hierarchy and transforms',
    async (operation) => {
      const [duplicate, , , exporter, importer] = services();
      const original = scene(client.getDb());
      const outputDir = join(caseDir, 'results');
      const result =
        operation === 'clone'
          ? await duplicate.duplicate({
              sourceProjectId: SOURCE,
              sourceProjectRoot: root,
              targetParent: outputDir,
            })
          : await importer.importProject({
              archivePath: (
                await exporter.exportProject({ projectRoot: root, outputDir, appVersion: '1.0.0' })
              ).exportPath,
              targetParent: outputDir,
            });
      const copy = open(result.projectRoot);
      const db = copy.getDb();
      const newProject = (
        db.prepare('SELECT id FROM t_project WHERE id != ?').get(SOURCE) as { id: string }
      ).id;
      const newMap = (
        db.prepare('SELECT id FROM t_world_map WHERE project_id = ?').get(newProject) as {
          id: string;
        }
      ).id;
      const copied = new WorldMapSpatialService(db).load(newProject, newMap);
      expect(copied.objects).toHaveLength(original.length);
      expect(copied.revision).toBe(1);
      const byName = new Map(copied.objects.map((o) => [o.name, o]));
      const oldById = new Map(original.map((o) => [o.id, o]));
      for (const o of original) {
        const c = byName.get(o.name)!;
        expect(c.id).not.toBe(o.id); // new identity in the new project
        expect(c.projectId).toBe(newProject);
        expect(c.worldMapId).toBe(newMap);
        expect(c.kind).toBe(o.kind);
        expect(c.transform).toEqual(o.transform);
        expect(c.size).toEqual(o.size);
        expect(c.sortOrder).toBe(o.sortOrder);
        expect(
          c.parentId === null ? null : copied.objects.find((x) => x.id === c.parentId)!.name,
        ).toBe(o.parentId === null ? null : oldById.get(o.parentId)!.name);
      }
      // the model reference follows the COPIED asset (column and embedded JSON) and exists in the copy
      const chair = byName.get('椅子')!;
      expect(chair.representation.type).toBe('ASSET_MODEL');
      const rep = chair.representation as { assetId: string; assetVersionId: string };
      expect(rep.assetId).not.toBe(assetId);
      expect(rep.assetVersionId).not.toBe(assetVersionId);
      expect(
        db
          .prepare(
            'SELECT 1 FROM t_asset_version v JOIN t_asset a ON a.id = v.asset_id WHERE v.id = ? AND a.id = ? AND a.project_id = ?',
          )
          .get(rep.assetVersionId, rep.assetId, newProject),
      ).toBeDefined();
      expect(
        db
          .prepare('SELECT asset_id, asset_version_id FROM t_world_map_spatial_object WHERE id = ?')
          .get(chair.id),
      ).toEqual({ asset_id: rep.assetId, asset_version_id: rep.assetVersionId });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      // no row of the copy points at the source project and the source is untouched
      expect(
        db
          .prepare('SELECT COUNT(*) AS n FROM t_world_map_spatial_object WHERE project_id = ?')
          .get(SOURCE),
      ).toEqual({ n: 0 });
      expect(scene(client.getDb())).toEqual(original);
    },
  );

  it('a model reference that cannot be remapped fails the whole copy (clone and import)', async () => {
    const db = client.getDb();
    const row = db
      .prepare("SELECT id, representation_json FROM t_world_map_spatial_object WHERE name = '椅子'")
      .get() as { id: string; representation_json: string };
    db.prepare('UPDATE t_world_map_spatial_object SET representation_json = ? WHERE id = ?').run(
      JSON.stringify({ ...JSON.parse(row.representation_json), assetVersionId: 'ghost-version' }),
      row.id,
    );
    for (const operation of ['clone', 'import'] as const) {
      const [duplicate, , , exporter, importer] = services();
      const outputDir = join(caseDir, `results-${operation}`);
      const run = async (): Promise<unknown> =>
        operation === 'clone'
          ? duplicate.duplicate({
              sourceProjectId: SOURCE,
              sourceProjectRoot: root,
              targetParent: outputDir,
            })
          : importer.importProject({
              archivePath: (
                await exporter.exportProject({ projectRoot: root, outputDir, appVersion: '1.0.0' })
              ).exportPath,
              targetParent: outputDir,
            });
      await expect(run()).rejects.toThrow();
      const leftovers = existsSync(outputDir)
        ? readdirSync(outputDir).filter((x) => !x.endsWith('.hrproj') && !x.endsWith('.zip'))
        : [];
      for (const name of leftovers)
        expect(existsSync(join(outputDir, name, 'project.db'))).toBe(false);
    }
  });

  it('backup -> restore keeps the same ids and every row of both tables exactly', async () => {
    const [, backup, restore] = services();
    const db = client.getDb();
    const objects = rows(db, 't_world_map_spatial_object');
    const scenes = rows(db, 't_world_map_spatial_scene');
    expect(objects).toHaveLength(6);
    const outputDir = join(caseDir, 'backups');
    mkdirSync(outputDir, { recursive: true });
    const made = await backup.createBackup({
      projectId: SOURCE,
      projectRoot: root,
      outputDir,
      db,
      appVersion: '0.0.0-test',
    });
    const target = join(caseDir, 'restored');
    mkdirSync(target);
    const restored = await restore.restore({
      archivePath: made.backupPath,
      targetProjectRoot: target,
      createPreRestoreBackup: false,
    });
    const copy = open(restored.projectRoot);
    expect(rows(copy.getDb(), 't_world_map_spatial_object')).toEqual(objects);
    expect(rows(copy.getDb(), 't_world_map_spatial_scene')).toEqual(scenes);
  });
});

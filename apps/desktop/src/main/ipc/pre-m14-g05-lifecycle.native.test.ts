/**
 * Pre-M14 G-05: imported assets through the REAL project lifecycle (native)
 *
 * Assets enter through the real AssetImportService (verified copies of external files), one
 * is replaced (2 versions) and bound to a World Map terrain (pinned TerrainVersion). Then:
 * close + reopen, ProjectDuplicateService (clone), ProjectExportService → ProjectImportService.
 *
 * In every copy: new asset / version ids, versions remapped to the copied asset, every
 * storage path project-relative and resolving to a file INSIDE the copy with the recorded
 * SHA-256, health HEALTHY (and MISSING / CORRUPT when broken), terrain still PINNED, source
 * project rows and files untouched.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
} from '@hairuibo/database';
import {
  AssetHealthService,
  AssetImportService,
  registerAssetContributors,
} from '@hairuibo/asset-core';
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

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/g05-lifecycle');
const SOURCE = randomUUID();
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function stl(header: string): Uint8Array {
  const bytes = new Uint8Array(134);
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}
function png(width: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, 1);
  return bytes;
}
const V1 = stl('g05 lifecycle v1');
const V2 = stl('g05 lifecycle v2');
const IMG = png(64);

describe('Pre-M14 G-05 imported assets through real clone / export / import (native)', () => {
  let caseDir: string;
  let root: string;
  let client: DatabaseClient;
  let terrainAssetId: string;
  let imageAssetId: string;

  const open = (dir: string): DatabaseClient => {
    const c = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: dir });
    c.connect();
    return c;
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

    writeFileSync(join(external, 'terrain-v1.stl'), V1);
    writeFileSync(join(external, 'terrain-v2.stl'), V2);
    writeFileSync(join(external, 'cover.png'), IMG);
    const importer = new AssetImportService(db, { projectRoot: root });
    const terrainAsset = await importer.importFile(SOURCE, join(external, 'terrain-v1.stl'));
    const image = await importer.importFile(SOURCE, join(external, 'cover.png'));
    if (terrainAsset.status !== 'IMPORTED' || image.status !== 'IMPORTED')
      throw new Error('import failed');
    terrainAssetId = terrainAsset.assetId;
    imageAssetId = image.assetId;
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    binder.bindSource({ projectId: SOURCE, worldMapId: 'world', assetId: terrainAssetId });
    new TerrainNormalizationService(db).normalizeTerrain({
      projectId: SOURCE,
      worldMapId: 'world',
      handoff: binder.getB07Handoff('world', SOURCE),
    });
    // a later replace: the terrain keeps its pinned version 1
    await importer.replaceFromFile(SOURCE, terrainAssetId, join(external, 'terrain-v2.stl'));
    rmSync(external, { recursive: true, force: true }); // the external originals are gone now
  });

  afterEach(() => {
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  /** Every asset / version path is project-relative and resolves to a file inside `dir` with its hash. */
  function expectSelfContained(db: ReturnType<DatabaseClient['getDb']>, dir: string): void {
    const rows = db
      .prepare(
        `SELECT storage_path AS p, hash_sha256 AS h FROM t_asset UNION ALL SELECT storage_path, hash_sha256 FROM t_asset_version`,
      )
      .all() as Array<{ p: string; h: string }>;
    expect(rows.length).toBe(5); // 2 assets + 3 versions
    for (const { p, h } of rows) {
      expect(isAbsolute(p)).toBe(false);
      const full = resolve(dir, p);
      const rel = relative(dir, full);
      expect(rel.startsWith('..') || isAbsolute(rel)).toBe(false);
      expect(sha256(readFileSync(full))).toBe(h);
    }
  }

  it('close + reopen keeps assets, versions, bytes and the pinned terrain', () => {
    client.dispose();
    client = open(root);
    const db = client.getDb();
    expectSelfContained(db, root);
    const health = new AssetHealthService(db, undefined, { projectRoot: root });
    expect(health.getHealth(SOURCE, terrainAssetId, true).healthState).toBe('HEALTHY');
    const report = new WorldMapIntegrationService(db, { projectRoot: root }).validateTerrain(
      SOURCE,
      'world',
      {
        verifyContent: true,
      },
    );
    expect(report).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: true,
    });
    expect(report.issues.map((i) => i.reason)).toEqual(['ASSET_REPLACED_AFTER_PIN']);
  });

  it.each(['clone', 'import'] as const)(
    '%s remaps imported assets and copies their verified bytes',
    async (operation) => {
      const services = [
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
        register(...services);
      const sourceRows = client.getDb().prepare('SELECT * FROM t_asset_version ORDER BY id').all();
      const outputDir = join(caseDir, 'results');
      const result =
        operation === 'clone'
          ? await services[0].duplicate({
              sourceProjectId: SOURCE,
              sourceProjectRoot: root,
              targetParent: outputDir,
            })
          : await services[4].importProject({
              archivePath: (
                await services[3].exportProject({
                  projectRoot: root,
                  outputDir,
                  appVersion: '1.0.0',
                })
              ).exportPath,
              targetParent: outputDir,
            });
      const copy = open(result.projectRoot);
      try {
        const db = copy.getDb();
        const P = (
          db.prepare('SELECT id FROM t_project WHERE id != ?').get(SOURCE) as { id: string }
        ).id;
        const assets = db
          .prepare(
            'SELECT id, current_version_id, previous_version_id, project_id FROM t_asset ORDER BY name',
          )
          .all() as Array<Record<string, string>>;
        expect(assets.map((a) => a['project_id'])).toEqual([P, P]);
        for (const a of assets) expect([terrainAssetId, imageAssetId]).not.toContain(a['id']);
        // versions belong to the copied assets and pointers resolve
        expect(
          db
            .prepare(
              'SELECT COUNT(*) AS n FROM t_asset_version v JOIN t_asset a ON a.id = v.asset_id',
            )
            .get(),
        ).toEqual({ n: 3 });
        expect(
          db
            .prepare(
              'SELECT COUNT(*) AS n FROM t_asset a JOIN t_asset_version v ON v.id = a.current_version_id',
            )
            .get(),
        ).toEqual({ n: 2 });
        expectSelfContained(db, result.projectRoot);
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

        // the pinned terrain version points at the COPIED version 1 and validates against the copy
        const pinned = db
          .prepare('SELECT asset_version_id, source_asset_id FROM t_terrain_version_source')
          .get() as Record<string, string>;
        const v1 = db
          .prepare('SELECT id, asset_id, version_number FROM t_asset_version WHERE id = ?')
          .get(pinned['asset_version_id']) as Record<string, unknown>;
        expect(v1).toMatchObject({ asset_id: pinned['source_asset_id'], version_number: 1 });
        const world = (db.prepare('SELECT id FROM t_world_map').get() as { id: string }).id;
        const integration = new WorldMapIntegrationService(db, { projectRoot: result.projectRoot });
        expect(integration.validateTerrain(P, world, { verifyContent: true })).toMatchObject({
          state: 'READY',
          sourceProtection: 'PINNED',
          contentVerified: true,
        });

        // health in the copy: HEALTHY, then MISSING / CORRUPT when the copy's file is broken
        const copiedImage = db
          .prepare('SELECT id, storage_path FROM t_asset WHERE mime_type = ?')
          .get('image/png') as Record<string, string>;
        const health = new AssetHealthService(db, undefined, { projectRoot: result.projectRoot });
        expect(health.getHealth(P, copiedImage['id']!, true).healthState).toBe('HEALTHY');
        const imageFile = resolve(result.projectRoot, copiedImage['storage_path']!);
        writeFileSync(imageFile, png(65)); // same size, different bytes
        expect(health.getHealth(P, copiedImage['id']!, true).healthState).toBe('CORRUPT');
        rmSync(imageFile);
        expect(health.getHealth(P, copiedImage['id']!, true).healthState).toBe('MISSING');
      } finally {
        copy.dispose();
      }
      // source rows and source files are untouched (the copy's damage did not reach them)
      expect(client.getDb().prepare('SELECT * FROM t_asset_version ORDER BY id').all()).toEqual(
        sourceRows,
      );
      expectSelfContained(client.getDb(), root);
    },
  );
});

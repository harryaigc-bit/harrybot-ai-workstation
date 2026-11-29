/**
 * Pre-M14: World Map integration data through the REAL project lifecycle (native)
 *
 * Real project database + production migrations + real asset file; real AssetService,
 * B06 binding, B07 normalization (pinned terrain version), work link, placement; then the
 * real ProjectDuplicateService (clone) and ProjectExportService → ProjectImportService
 * (import-as-copy) with every registered contributor.
 *
 * Verified in the copy: terrain version / version-source / work-link ids are remapped,
 * pinned asset versions point at the COPIED asset version rows, the work link points at
 * the copied story, no source-project id leaks, PRAGMA foreign_key_check is empty, the
 * pinned file bytes exist in the copy and validate, and the source project and its file
 * are untouched. A pinned Asset that is in the recycle bin (not cloned) is reported as
 * MISSING_ASSET in the copy instead of silently disappearing.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
} from '@hairuibo/database';
import { AssetService, registerAssetContributors } from '@hairuibo/asset-core';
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

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/lifecycle');
const SOURCE_PROJECT = randomUUID();

/** Minimal valid binary STL (one triangle) with a distinguishing header. */
function stl(header: string): Uint8Array {
  const bytes = new Uint8Array(84 + 50);
  for (let i = 0; i < Math.min(80, header.length); i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  const floats = [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10];
  floats.forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const SOURCE_BYTES = stl('pre-m14 lifecycle source');

describe('Pre-M14 World Map integration through real clone / import (native)', () => {
  let caseDir: string;
  let root: string;
  let client: DatabaseClient;
  let ids: { assetId: string; terrainId: string; versionId: string; assetVersionId: string };

  beforeEach(() => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'source');
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'source', 'MOVIE', ?)`,
    ).run(SOURCE_PROJECT, root);
    db.exec(`
      INSERT INTO t_story (id, project_id, title) VALUES ('story', '${SOURCE_PROJECT}', '作品');
      INSERT INTO t_world_map (id, project_id, name) VALUES ('world', '${SOURCE_PROJECT}', '地图');
      INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json) VALUES ('place', '${SOURCE_PROJECT}', 'world', '城堡', 'LANDMARK', '{"x":10,"y":20}');
    `);
    db.prepare(
      "UPDATE t_project SET created_at = '2026-10-12T00:00:00.000Z', updated_at = '2026-10-12T00:00:00.000Z'",
    ).run();
    const project = new ProjectRepository(db).findById(SOURCE_PROJECT)!;
    const manifests = new ProjectManifestService();
    manifests.writeManifest(root, manifests.createManifestFromProject(project));
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/terrain.stl'), SOURCE_BYTES);

    const { assetId } = new AssetService(db).import(
      SOURCE_PROJECT,
      'assets/terrain.stl',
      'terrain.stl',
      'model/stl',
      SOURCE_BYTES.length,
      sha256(SOURCE_BYTES),
      'OTHER',
      'assets/terrain.stl',
    );
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    binder.bindSource({ projectId: SOURCE_PROJECT, worldMapId: 'world', assetId });
    const normalized = new TerrainNormalizationService(db).normalizeTerrain({
      projectId: SOURCE_PROJECT,
      worldMapId: 'world',
      handoff: binder.getB07Handoff('world', SOURCE_PROJECT),
    });
    const integration = new WorldMapIntegrationService(db, { projectRoot: root });
    integration.setTerrainPlacement(SOURCE_PROJECT, normalized.terrain.id, {
      contractVersion: '1.0.0',
      origin: { x: 5, y: 5, elevation: 0 },
      rotationDegrees: 30,
      scale: 2,
    });
    integration.linkWorldMapToWork(SOURCE_PROJECT, 'world', 'story');
    ids = {
      assetId,
      terrainId: normalized.terrain.id,
      versionId: normalized.version!.id,
      assetVersionId: normalized.version!.sources[0]!.assetVersionId,
    };
  });

  afterEach(() => {
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  function services() {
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
  }

  async function copyProject(operation: 'clone' | 'import'): Promise<string> {
    const [duplicate, , , exporter, importer] = services();
    const outputDir = join(caseDir, 'results');
    const result =
      operation === 'clone'
        ? await duplicate.duplicate({
            sourceProjectId: SOURCE_PROJECT,
            sourceProjectRoot: root,
            targetParent: outputDir,
          })
        : await importer.importProject({
            archivePath: (
              await exporter.exportProject({ projectRoot: root, outputDir, appVersion: '1.0.0' })
            ).exportPath,
            targetParent: outputDir,
          });
    return result.projectRoot;
  }

  function openCopy(copyRoot: string): DatabaseClient {
    const copy = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: copyRoot });
    copy.connect();
    return copy;
  }

  it.each(['clone', 'import'] as const)(
    '%s remaps every Pre-M14 row and keeps the pinned bytes',
    async (operation) => {
      const sourceDb = client.getDb();
      const sourceSnapshot = [
        't_terrain_version',
        't_terrain_version_source',
        't_world_map_work_link',
        't_asset_version',
      ].map((t) => sourceDb.prepare(`SELECT * FROM ${t} ORDER BY id`).all());
      const copyRoot = await copyProject(operation);
      const copy = openCopy(copyRoot);
      try {
        const db = copy.getDb();
        const project = db
          .prepare('SELECT id FROM t_project WHERE id != ?')
          .get(SOURCE_PROJECT) as { id: string };
        const P = project.id;
        expect(P).not.toBe(SOURCE_PROJECT);

        const version = db.prepare('SELECT * FROM t_terrain_version').get() as Record<
          string,
          unknown
        >;
        const source = db.prepare('SELECT * FROM t_terrain_version_source').get() as Record<
          string,
          unknown
        >;
        const link = db.prepare('SELECT * FROM t_world_map_work_link').get() as Record<
          string,
          unknown
        >;
        const terrain = db.prepare('SELECT id, placement_json FROM t_terrain').get() as Record<
          string,
          unknown
        >;
        const asset = db.prepare('SELECT id, current_version_id FROM t_asset').get() as Record<
          string,
          unknown
        >;
        const world = db.prepare('SELECT id FROM t_world_map').get() as Record<string, unknown>;
        const story = db.prepare('SELECT id FROM t_story').get() as Record<string, unknown>;

        // new identities everywhere
        expect(version['id']).not.toBe(ids.versionId);
        expect(terrain['id']).not.toBe(ids.terrainId);
        expect(asset['id']).not.toBe(ids.assetId);
        expect(source['asset_version_id']).not.toBe(ids.assetVersionId);
        // remapped references inside the copy
        expect(version).toMatchObject({
          project_id: P,
          terrain_id: terrain['id'],
          version_number: 1,
        });
        expect(source).toMatchObject({
          project_id: P,
          terrain_version_id: version['id'],
          terrain_id: terrain['id'],
          source_asset_id: asset['id'],
          asset_version_id: asset['current_version_id'],
          source_hash_sha256: sha256(SOURCE_BYTES),
          file_size_bytes: SOURCE_BYTES.length,
        });
        expect(link).toMatchObject({
          project_id: P,
          world_map_id: world['id'],
          work_id: story['id'],
        });
        expect(JSON.parse(String(terrain['placement_json']))).toMatchObject({
          rotationDegrees: 30,
          scale: 2,
        });
        // no source-project id leaks into any Pre-M14 row
        for (const table of [
          't_terrain_version',
          't_terrain_version_source',
          't_world_map_work_link',
        ]) {
          const text = JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all());
          for (const old of [
            SOURCE_PROJECT,
            ids.terrainId,
            ids.versionId,
            ids.assetId,
            ids.assetVersionId,
            'world',
            'story',
          ]) {
            expect(text).not.toContain(`"${old}"`);
          }
        }
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

        // the copy is usable: pinned bytes exist and validate against the copy's root
        const integration = new WorldMapIntegrationService(db, { projectRoot: copyRoot });
        expect(
          integration.validateTerrain(P, String(world['id']), { verifyContent: true }),
        ).toMatchObject({
          state: 'READY',
          sourceProtection: 'PINNED',
          contentVerified: true,
          issues: [],
        });
        expect(integration.loadRendererView(P, String(world['id'])).workId).toBe(story['id']);
        expect(integration.listWorldMapsByWork(P, String(story['id'])).map((m) => m.id)).toEqual([
          world['id'],
        ]);
      } finally {
        copy.dispose();
      }

      // the source project and its file are untouched
      expect(
        [
          't_terrain_version',
          't_terrain_version_source',
          't_world_map_work_link',
          't_asset_version',
        ].map((t) => sourceDb.prepare(`SELECT * FROM ${t} ORDER BY id`).all()),
      ).toEqual(sourceSnapshot);
      expect(sha256(readFileSync(join(root, 'assets/terrain.stl')))).toBe(sha256(SOURCE_BYTES));
    },
  );

  it('a pinned source Asset left in the recycle bin is not cloned and is reported, not hidden', async () => {
    client
      .getDb()
      .prepare(`UPDATE t_asset SET lifecycle_state = 'RECYCLED' WHERE id = ?`)
      .run(ids.assetId);
    const copyRoot = await copyProject('clone');
    const copy = openCopy(copyRoot);
    try {
      const db = copy.getDb();
      const P = (
        db.prepare('SELECT id FROM t_project WHERE id != ?').get(SOURCE_PROJECT) as { id: string }
      ).id;
      const world = (db.prepare('SELECT id FROM t_world_map').get() as { id: string }).id;
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_asset').get()).toEqual({ n: 0 });
      // the provenance row stays (soft reference) and the gap is detectable
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_terrain_version_source').get()).toEqual({
        n: 1,
      });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      const report = new WorldMapIntegrationService(db, { projectRoot: copyRoot }).validateTerrain(
        P,
        world,
        {
          verifyContent: true,
        },
      );
      expect(report.state).toBe('ERROR');
      expect(report.issues.map((i) => `${i.code}/${i.reason}`)).toContain(
        'MISSING_ASSET/ASSET_GONE',
      );
    } finally {
      copy.dispose();
    }
    // the source asset row and its file are not deleted by the clone
    expect(
      client.getDb().prepare('SELECT lifecycle_state FROM t_asset WHERE id = ?').get(ids.assetId),
    ).toEqual({
      lifecycle_state: 'RECYCLED',
    });
    expect(sha256(readFileSync(join(root, 'assets/terrain.stl')))).toBe(sha256(SOURCE_BYTES));
  });
});

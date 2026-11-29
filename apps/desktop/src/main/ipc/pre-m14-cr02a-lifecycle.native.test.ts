/**
 * Pre-M14 CR-02a: recipes and Placement snapshots through the REAL project lifecycle (native)
 *
 * Real Project databases (production migrations), a real imported PNG heightmap Asset, real
 * normalization with authored recipes under different Placements, then close/reopen, full-project
 * clone, export → import, backup → restore and delete. In every copy that remaps ids the recipe
 * source ids must equal the remapped pins and recipeId must be RECOMPUTED; Placement numbers and
 * the version association must be preserved; an unresolvable exact source must fail the whole copy.
 * B14 single-map packages are NOT covered (they stay lossy: CR-04).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
  canonicalSamplingRecipeJson,
  computeSamplingRecipeId,
  getMigrationsForScope,
  validateSamplingRecipe,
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

const TMP_BASE = resolve('../../.tmp/cr02a/lifecycle');
const SOURCE = randomUUID();
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function grayPng(width: number, height: number, seed: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width);
    for (let x = 0; x < width; x++) row[1 + x] = (x * 31 + y * 17 + seed) & 0xff;
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PLACEMENT_A = {
  contractVersion: '1.0.0',
  origin: { x: 100, y: 200, elevation: 50 },
  rotationDegrees: 90,
  scale: 2,
} as const;
const MAPPING = {
  minElevationMeters: -5,
  maxElevationMeters: 995,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const RECIPE_1 = {
  sampleSemantics: 'PIXEL_CENTER',
  spacingX: 2,
  spacingZ: 3,
  origin: { x: -10, z: 7 },
  rowAxis: '+Z',
  elevationMapping: MAPPING,
} as const;
const RECIPE_2 = {
  sampleSemantics: 'PIXEL_EDGE',
  spacingX: 0.5,
  spacingZ: 1.25,
  origin: { x: 4, z: -6 },
  rowAxis: '-Z',
  elevationMapping: { ...MAPPING, maxElevationMeters: 500 },
} as const;

type Db = ReturnType<DatabaseClient['getDb']>;

interface VersionFacts {
  readonly versionNumber: number;
  readonly versionId: string;
  readonly pin: { assetId: string; assetVersionId: string };
  readonly placement: Record<string, unknown>;
  readonly recipe: Record<string, any>;
  readonly recipeId: string;
  readonly parametersId: string;
  readonly recipeJson: string;
}

/** Everything the two child tables hold, joined to the version and its pinned source. */
function readFacts(db: Db): VersionFacts[] {
  const rows = db
    .prepare(
      `SELECT v.version_number AS n, v.id AS vid, s.source_asset_id AS asset_id, s.asset_version_id AS av_id,
              p.origin_east, p.origin_north, p.origin_elevation, p.rotation_degrees, p.scale,
              p.captured_as_default_identity AS identity, p.snapshot_hash,
              r.recipe_json, r.recipe_id, r.parameters_id
         FROM t_terrain_version v
         JOIN t_terrain_version_source s ON s.terrain_version_id = v.id
         JOIN t_terrain_version_placement_snapshot p ON p.terrain_version_id = v.id
         JOIN t_terrain_version_sampling_recipe r ON r.terrain_version_id = v.id
        ORDER BY v.version_number`,
    )
    .all() as Array<Record<string, any>>;
  return rows.map((r) => ({
    versionNumber: r['n'],
    versionId: r['vid'],
    pin: { assetId: r['asset_id'], assetVersionId: r['av_id'] },
    placement: {
      east: r['origin_east'],
      north: r['origin_north'],
      elevation: r['origin_elevation'],
      rotation: r['rotation_degrees'],
      scale: r['scale'],
      identity: r['identity'],
      hash: r['snapshot_hash'],
    },
    recipe: JSON.parse(r['recipe_json']),
    recipeId: r['recipe_id'],
    parametersId: r['parameters_id'],
    recipeJson: r['recipe_json'],
  }));
}

describe('Pre-M14 CR-02a project lifecycle (native)', () => {
  let caseDir: string;
  let root: string;
  let client: DatabaseClient;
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
    writeFileSync(join(external, 'height.png'), grayPng(5, 4, 1));
    writeFileSync(join(external, 'height-v2.png'), grayPng(5, 4, 200));
    const imported = await importer.importFile(SOURCE, join(external, 'height.png'));
    if (imported.status !== 'IMPORTED') throw new Error('import failed');
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    binder.bindSource({ projectId: SOURCE, worldMapId: 'world', assetId: imported.assetId });
    const normalizer = new TerrainNormalizationService(db);
    const first = normalizer.normalizeTerrain({
      projectId: SOURCE,
      worldMapId: 'world',
      handoff: binder.getB07Handoff('world', SOURCE),
      samplingRecipe: RECIPE_1,
    });
    // version 2 under Placement A with a different recipe
    new WorldMapIntegrationService(db).setTerrainPlacement(SOURCE, first.terrain.id, PLACEMENT_A);
    normalizer.renormalizeTerrain({
      projectId: SOURCE,
      worldMapId: 'world',
      handoff: binder.getB07Handoff('world', SOURCE),
      expectedCurrentVersionId: first.version!.id,
      samplingRecipe: RECIPE_2,
    });
    // the source asset is replaced afterwards: the pins stay on version 1
    await importer.replaceFromFile(SOURCE, imported.assetId, join(external, 'height-v2.png'));
    rmSync(external, { recursive: true, force: true });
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

  it('the source project holds two versions with their own snapshots and recipes', () => {
    const facts = readFacts(client.getDb());
    expect(facts.map((f) => f.versionNumber)).toEqual([1, 2]);
    expect(facts[0]!.placement).toMatchObject({ identity: 1, east: 0, scale: 1 });
    expect(facts[1]!.placement).toMatchObject({
      identity: 0,
      east: 100,
      north: 200,
      elevation: 50,
      rotation: 90,
      scale: 2,
    });
    expect(facts[0]!.recipe['grid'].rowAxis).toBe('+Z');
    expect(facts[1]!.recipe['grid'].rowAxis).toBe('-Z');
    for (const f of facts) {
      expect(f.recipe['source']).toMatchObject({
        assetId: f.pin.assetId,
        assetVersionId: f.pin.assetVersionId,
      });
      expect(f.recipeId).toBe(sha256(f.recipeJson));
    }
  });

  it('close + reopen keeps both children and the exact historical view', () => {
    const before = readFacts(client.getDb());
    const viewOf = (db: Db) => {
      const integration = new WorldMapIntegrationService(db, { projectRoot: root });
      const terrainId = (db.prepare('SELECT id FROM t_terrain').get() as { id: string }).id;
      return before.map((f) =>
        integration.getTerrainVersionHistoricalView(SOURCE, terrainId, f.versionId),
      );
    };
    const views = viewOf(client.getDb());
    client.dispose();
    client = open(root);
    expect(readFacts(client.getDb())).toEqual(before);
    expect(viewOf(client.getDb())).toEqual(views);
    for (const view of views) {
      expect(view.readiness).toEqual({
        geometryInputsReady: true,
        placementReady: true,
        historicalAppearanceReady: true,
        blockers: [],
      });
    }
  });

  it.each(['clone', 'import'] as const)(
    '%s remaps the recipe source to the copied pins, recomputes recipeId and preserves the snapshots',
    async (operation) => {
      const [duplicate, , , exporter, importer] = services();
      const original = readFacts(client.getDb());
      const sourceChildren = {
        recipes: client
          .getDb()
          .prepare('SELECT * FROM t_terrain_version_sampling_recipe ORDER BY id')
          .all(),
        placements: client
          .getDb()
          .prepare('SELECT * FROM t_terrain_version_placement_snapshot ORDER BY id')
          .all(),
      };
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
      const P = (db.prepare('SELECT id FROM t_project WHERE id != ?').get(SOURCE) as { id: string })
        .id;
      const copied = readFacts(db);

      expect(copied.map((f) => f.versionNumber)).toEqual([1, 2]);
      for (const [index, f] of copied.entries()) {
        const o = original[index]!;
        // the association: each snapshot/recipe sits on the COPIED version, never on a source id
        expect(f.versionId).not.toBe(o.versionId);
        expect(
          db.prepare('SELECT COUNT(*) AS n FROM t_terrain_version WHERE id = ?').get(f.versionId),
        ).toEqual({ n: 1 });
        // Placement numbers are preserved exactly (same version number ↔ same values)
        expect(f.placement).toEqual(o.placement);
        // the recipe source follows the copied pin (asset + EXACT asset version), not the source ids
        expect(f.recipe['source'].assetId).toBe(f.pin.assetId);
        expect(f.recipe['source'].assetVersionId).toBe(f.pin.assetVersionId);
        expect(f.recipe['source'].assetId).not.toBe(o.pin.assetId);
        expect(f.recipe['source'].assetVersionId).not.toBe(o.pin.assetVersionId);
        // recipeId was RECOMPUTED over the remapped content (the old id is gone)
        expect(f.recipeId).not.toBe(o.recipeId);
        expect(f.recipeId).toBe(sha256(f.recipeJson));
        const valid = validateSamplingRecipe(f.recipe);
        expect(valid.valid).toBe(true);
        if (valid.valid) {
          expect(computeSamplingRecipeId(valid.recipe)).toBe(f.recipeId);
          expect(canonicalSamplingRecipeJson(valid.recipe)).toBe(f.recipeJson);
        }
        // everything except the two ids is untouched, and the project-independent id survived
        expect({
          ...f.recipe,
          source: { ...f.recipe['source'], assetId: 0, assetVersionId: 0 },
        }).toEqual({
          ...o.recipe,
          source: { ...o.recipe['source'], assetId: 0, assetVersionId: 0 },
        });
        expect(f.parametersId).toBe(o.parametersId);
        // the pinned AssetVersion belongs to the copied asset and exists in the copy
        expect(
          db.prepare('SELECT asset_id FROM t_asset_version WHERE id = ?').get(f.pin.assetVersionId),
        ).toEqual({ asset_id: f.pin.assetId });
      }
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

      // the historical view of the copy is fully reconstructable and equals the source's data
      const integration = new WorldMapIntegrationService(db, { projectRoot: result.projectRoot });
      const terrainId = (db.prepare('SELECT id FROM t_terrain').get() as { id: string }).id;
      for (const [index, f] of copied.entries()) {
        const view = integration.getTerrainVersionHistoricalView(P, terrainId, f.versionId);
        expect(view.readiness.historicalAppearanceReady).toBe(true);
        expect(view.sources[0]!.availability).toBe('AVAILABLE');
        expect(view.placement.status).toBe('RECORDED');
        if (view.placement.status === 'RECORDED') {
          expect(view.placement.snapshot.placement.scale).toBe(original[index]!.placement['scale']);
        }
      }

      // the source project was not touched by the copy
      expect(
        client.getDb().prepare('SELECT * FROM t_terrain_version_sampling_recipe ORDER BY id').all(),
      ).toEqual(sourceChildren.recipes);
      expect(
        client
          .getDb()
          .prepare('SELECT * FROM t_terrain_version_placement_snapshot ORDER BY id')
          .all(),
      ).toEqual(sourceChildren.placements);
      expect(readFacts(client.getDb())).toEqual(original);
    },
  );

  it.each(['clone', 'import'] as const)(
    '%s fails atomically when a recipe source cannot be resolved in the target project',
    async (operation) => {
      const [duplicate, , , exporter, importer] = services();
      const db = client.getDb();
      // an exact source id that is not in this project: consistent id, so only the remap can notice
      const row = db
        .prepare('SELECT recipe_json FROM t_terrain_version_sampling_recipe LIMIT 1')
        .get() as { recipe_json: string };
      const parsed = validateSamplingRecipe(JSON.parse(row.recipe_json));
      if (!parsed.valid) throw new Error('fixture recipe invalid');
      const ghost = {
        ...parsed.recipe,
        source: { ...parsed.recipe.source, assetVersionId: 'ghost-version' },
      };
      db.prepare(
        'UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ? WHERE recipe_json = ?',
      ).run(canonicalSamplingRecipeJson(ghost), computeSamplingRecipeId(ghost), row.recipe_json);

      const outputDir = join(caseDir, 'results');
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
      // no half-built project folder is left next to the source
      const leftovers = existsSync(outputDir)
        ? readdirSync(outputDir).filter(
            (name) => !name.endsWith('.hrproj') && !name.endsWith('.zip'),
          )
        : [];
      for (const name of leftovers) {
        expect(existsSync(join(outputDir, name, 'project.db'))).toBe(false);
      }
    },
  );

  it('backup → restore keeps the same ids and every row of both child tables exactly', async () => {
    const [, backup, restore] = services();
    const db = client.getDb();
    const recipes = db.prepare('SELECT * FROM t_terrain_version_sampling_recipe ORDER BY id').all();
    const placements = db
      .prepare('SELECT * FROM t_terrain_version_placement_snapshot ORDER BY id')
      .all();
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
    expect(
      copy.getDb().prepare('SELECT * FROM t_terrain_version_sampling_recipe ORDER BY id').all(),
    ).toEqual(recipes);
    expect(
      copy.getDb().prepare('SELECT * FROM t_terrain_version_placement_snapshot ORDER BY id').all(),
    ).toEqual(placements);
    expect(readFacts(copy.getDb())).toEqual(readFacts(db));
    expect(copy.getDb().prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('delete: removing the terrain or the project cascades to the children; the copy is independent', async () => {
    const [duplicate] = services();
    const result = await duplicate.duplicate({
      sourceProjectId: SOURCE,
      sourceProjectRoot: root,
      targetParent: join(caseDir, 'results'),
    });
    const copy = open(result.projectRoot);
    const count = (db: Db, table: string): number =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    const db = client.getDb();
    expect(count(db, 't_terrain_version_sampling_recipe')).toBe(2);
    db.pragma('foreign_keys = ON');
    db.prepare('DELETE FROM t_terrain').run();
    expect(count(db, 't_terrain_version_sampling_recipe')).toBe(0);
    expect(count(db, 't_terrain_version_placement_snapshot')).toBe(0);
    expect(count(copy.getDb(), 't_terrain_version_sampling_recipe')).toBe(2);
    expect(count(copy.getDb(), 't_terrain_version_placement_snapshot')).toBe(2);
    copy.getDb().pragma('foreign_keys = ON');
    copy.getDb().prepare('DELETE FROM t_project').run();
    expect(count(copy.getDb(), 't_terrain_version_sampling_recipe')).toBe(0);
    expect(count(copy.getDb(), 't_terrain_version_placement_snapshot')).toBe(0);
  });
});

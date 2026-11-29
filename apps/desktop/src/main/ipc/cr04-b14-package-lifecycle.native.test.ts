/**
 * CR-04 B14: content that arrived through a portable 1.1.0 package survives the project lifecycle
 * (native, real project databases and files, production migrations).
 *
 *   project S (PNG heightmap terrain with a 3-version history, a GLB model, a spatial hierarchy)
 *     --package with asset bytes-->  project D
 *     D --clone / project export+import / backup+restore--> D'
 *     package(D') has the same structure as package(S) (history, placements, parameters, scene, SHA-256s)
 *
 * Clone and project import rewrite every id (including the asset ids embedded in sampling recipes and
 * representations and the recomputed recipe identifiers); backup + restore keep rows verbatim.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  WorldMapAppService,
  WorldMapExportService,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  AssetImportService,
  createAssetPackagePort,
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
import {
  createSpatialObject,
  sceneToArray,
  type MapPackageV11,
  type SpatialScene,
} from '@hairuibo/shared-types';

const TMP_BASE = resolve('../../.tmp/cr04-b14/lifecycle');
const FIXTURES = resolve('tests/world-map-3d');
const SOURCE = randomUUID();
const DEST = randomUUID();
type Db = ReturnType<DatabaseClient['getDb']>;

const PLACEMENT_A = {
  contractVersion: '1.0.0',
  origin: { x: 100, y: 200, elevation: 50 },
  rotationDegrees: 37.5,
  scale: 1.25,
};
const PLACEMENT_B = {
  contractVersion: '1.0.0',
  origin: { x: 110, y: 180, elevation: 65 },
  rotationDegrees: -90,
  scale: 0.5,
};
const RECIPE8 = {
  sampleSemantics: 'PIXEL_CENTER',
  spacingX: 0.75,
  spacingZ: 0.8,
  origin: { x: -12, z: -9.6 },
  rowAxis: '+Z',
  elevationMapping: {
    minElevationMeters: -4,
    maxElevationMeters: 4,
    heightmapMinValue: 0,
    heightmapMaxValue: 255,
  },
};
const RECIPE16 = {
  sampleSemantics: 'PIXEL_EDGE',
  spacingX: 0.5,
  spacingZ: 1.25,
  origin: { x: 4, z: -6 },
  rowAxis: '-Z',
  elevationMapping: {
    minElevationMeters: -10,
    maxElevationMeters: 6,
    heightmapMinValue: 0,
    heightmapMaxValue: 65535,
  },
};

/** What a faithful copy must preserve, with every project-local id replaced by structure. */
function fingerprint(pkg: MapPackageV11): unknown {
  const c = pkg.content;
  const byId = new Map(c.spatialObjects.map((r) => [r.id, r]));
  const sha = new Map(
    c.assetDependencies.map((d) => [`${d['asset_id']}#${d['asset_version_id']}`, d['sha256']]),
  );
  const versionOf = new Map(c.terrainVersions.map((v) => [v.id, v['version_number']]));
  return {
    live: c.terrains.map((t) => t['placement_json']),
    objects: c.spatialObjects
      .map((r) => {
        const rep = JSON.parse(String(r['representation_json'])) as Record<string, string>;
        return [
          r['name'],
          r['kind'],
          r['parent_id'] === null ? null : byId.get(String(r['parent_id']))?.['name'],
          r['pos_x'],
          r['pos_y'],
          r['pos_z'],
          r['rot_yaw'],
          r['rot_pitch'],
          r['rot_roll'],
          rep['type'] === 'ASSET_MODEL'
            ? sha.get(`${rep['assetId']}#${rep['assetVersionId']}`)
            : JSON.stringify(rep),
        ];
      })
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    versions: c.terrainVersions
      .map((v) => ({
        n: v['version_number'],
        sources: c.terrainVersionSources
          .filter((s) => s['terrain_version_id'] === v.id)
          .map((s) => s['source_hash_sha256']),
        parameters: c.terrainVersionRecipes
          .filter((r) => r['terrain_version_id'] === v.id)
          .map((r) => r['parameters_id']),
        placement: c.terrainVersionPlacements
          .filter((p) => p['terrain_version_id'] === v.id)
          .map((p) => [
            p['origin_east'],
            p['origin_north'],
            p['origin_elevation'],
            p['rotation_degrees'],
            p['scale'],
            p['snapshot_hash'],
          ]),
      }))
      .sort((a, b) => Number(a.n) - Number(b.n)),
    recipeSources: c.terrainVersionRecipes
      .map((r) => versionOf.get(String(r['terrain_version_id'])))
      .sort(),
    dependencies: c.assetDependencies.map((d) => d['sha256']).sort(),
  };
}

describe('CR-04 B14 package content through the project lifecycle (native)', () => {
  let caseDir: string;
  const clients: DatabaseClient[] = [];
  let source: { root: string; client: DatabaseClient; app: WorldMapAppService; mapId: string };
  let dest: { root: string; client: DatabaseClient; app: WorldMapAppService };
  let packageOfSource: MapPackageV11;
  let packageOfDest: MapPackageV11;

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
  const createProject = (
    id: string,
    name: string,
  ): { root: string; client: DatabaseClient; db: Db } => {
    const root = join(caseDir, name);
    const client = open(root);
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', ?)`,
    ).run(id, name, root);
    db.prepare(
      "UPDATE t_project SET created_at = '2026-10-12T00:00:00.000Z', updated_at = '2026-10-12T00:00:00.000Z'",
    ).run();
    const manifests = new ProjectManifestService();
    manifests.writeManifest(
      root,
      manifests.createManifestFromProject(new ProjectRepository(db).findById(id)!),
    );
    return { root, client, db };
  };
  const exportOf = (db: Db, projectId: string): MapPackageV11 => {
    const map = db.prepare('SELECT id FROM t_world_map WHERE project_id = ?').get(projectId) as {
      id: string;
    };
    return new WorldMapExportService(db).exportMap(map.id, projectId);
  };
  /** Open a copied project (its project id is new) and export its single map. */
  const exportCopy = (projectRoot: string, notProjectId: string[]): MapPackageV11 => {
    const db = open(projectRoot).getDb();
    const row = db
      .prepare(
        `SELECT id FROM t_project WHERE id NOT IN (${notProjectId.map(() => '?').join(',')})`,
      )
      .get(...notProjectId) as { id: string } | undefined;
    const id = row?.id ?? (db.prepare('SELECT id FROM t_project').get() as { id: string }).id;
    return exportOf(db, id);
  };

  beforeEach(async () => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    // ---- project S: terrain history, model, scene --------------------------------------------------
    const s = createProject(SOURCE, 'source');
    const sApp = new WorldMapAppService(s.db, {
      projectRoot: s.root,
      assetPort: createAssetPackagePort(s.db, s.root),
    });
    const imports = new AssetImportService(s.db, { projectRoot: s.root });
    const map = sApp.createWorldMap({ projectId: SOURCE, name: 'Source map' });
    const hills = await imports.importFile(SOURCE, join(FIXTURES, 'png-fixtures/hills-8.png'));
    if (hills.status !== 'IMPORTED') throw new Error('import');
    sApp.bindTerrainSource(SOURCE, map.id, hills.assetId);
    const legacy = sApp.normalizeTerrain(SOURCE, map.id, undefined);
    const terrainId = legacy.terrain.terrainId;
    const v0 = legacy.terrain.currentVersion!.terrainVersionId;
    sApp.setTerrainPlacement(SOURCE, terrainId, PLACEMENT_A as never);
    const v1 = sApp.normalizeTerrain(SOURCE, map.id, v0, RECIPE8 as never).terrain.currentVersion!
      .terrainVersionId;
    const replaced = await imports.replaceFromFile(
      SOURCE,
      hills.assetId,
      join(FIXTURES, 'png-fixtures/hills-16.png'),
    );
    if (replaced.status !== 'REPLACED') throw new Error('replace');
    sApp.unbindTerrainSource(
      SOURCE,
      sApp.listTerrainSources(SOURCE, map.id).bindings[0]!.referenceId,
    );
    sApp.bindTerrainSource(SOURCE, map.id, hills.assetId);
    sApp.setTerrainPlacement(SOURCE, terrainId, PLACEMENT_B as never);
    sApp.normalizeTerrain(SOURCE, map.id, v1, RECIPE16 as never);
    const glb = await imports.importFile(SOURCE, join(FIXTURES, 'fixtures/pyramid.glb'));
    if (glb.status !== 'IMPORTED') throw new Error('import glb');
    let scene: SpatialScene = new Map();
    const add = (input: Record<string, unknown>): void => {
      const r = createSpatialObject(scene, {
        projectId: SOURCE,
        worldMapId: map.id,
        ...input,
      } as never);
      if (!r.ok) throw new Error(r.issue.message);
      scene = r.value;
    };
    add({
      id: 'life-house-001',
      kind: 'BUILDING',
      name: '客栈',
      transform: {
        position: { x: 10.5, y: 20.25, z: 1 },
        rotation: { yaw: 30, pitch: 2, roll: 1 },
      },
    });
    add({ id: 'life-floor-001', kind: 'FLOOR', name: '一层', parentId: 'life-house-001' });
    add({ id: 'life-room-0001', kind: 'ROOM', name: '客房', parentId: 'life-floor-001' });
    add({
      id: 'life-chair-001',
      kind: 'FURNITURE',
      name: '椅子',
      parentId: 'life-room-0001',
      transform: { position: { x: 2, y: 0, z: 0 }, rotation: { yaw: 45, pitch: 0, roll: 0 } },
      representation: {
        type: 'ASSET_MODEL',
        assetId: glb.assetId,
        assetVersionId: glb.storedFile.versionId,
        fallbackShape: 'BOX',
        color: '#aa5533',
      },
    });
    add({ id: 'life-river-001', kind: 'RIVER', name: '清河' });
    sApp.saveSpatialScene({
      projectId: SOURCE,
      worldMapId: map.id,
      expectedRevision: 0,
      objects: sceneToArray(scene),
    });
    source = { root: s.root, client: s.client, app: sApp, mapId: map.id };
    packageOfSource = exportOf(s.db, SOURCE);

    // ---- project D: the package arrives WITH its asset bytes ----------------------------------------
    const d = createProject(DEST, 'dest');
    const dApp = new WorldMapAppService(d.db, {
      projectRoot: d.root,
      assetPort: createAssetPackagePort(d.db, d.root),
    });
    const file = await sApp.exportMapWithAssetBytes(SOURCE, map.id);
    const plan = dApp.stageImport(DEST, file.json);
    const result = await dApp.commitImportAsync({
      projectId: DEST,
      stagingId: plan.stagingId,
      decision: { action: 'IMPORT' },
    });
    expect(result.dependencies.importedFromPackage).toBe(3);
    dest = { root: d.root, client: d.client, app: dApp };
    packageOfDest = exportOf(d.db, DEST);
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

  it('the package import already reproduced the source structure (baseline)', () => {
    expect(fingerprint(packageOfDest)).toEqual(fingerprint(packageOfSource));
    expect(packageOfDest.content.terrainVersions).toHaveLength(3);
    expect(packageOfDest.content.spatialObjects).toHaveLength(5);
  });

  it.each(['clone', 'import'] as const)(
    'project %s: the package of the copy equals the package of the original',
    async (operation) => {
      const [duplicate, , , exporter, importer] = services();
      const outputDir = join(caseDir, 'results');
      const result =
        operation === 'clone'
          ? await duplicate.duplicate({
              sourceProjectId: DEST,
              sourceProjectRoot: dest.root,
              targetParent: outputDir,
            })
          : await importer.importProject({
              archivePath: (
                await exporter.exportProject({
                  projectRoot: dest.root,
                  outputDir,
                  appVersion: '1.0.0',
                })
              ).exportPath,
              targetParent: outputDir,
            });
      const copy = exportCopy(result.projectRoot, [SOURCE, DEST]);
      expect(fingerprint(copy)).toEqual(fingerprint(packageOfSource));
      // recipes embed project-local asset ids: after the copy they were rewritten and the ids RECOMPUTED
      const recipeIds = (p: MapPackageV11): string[] =>
        p.content.terrainVersionRecipes.map((r) => String(r['recipe_id'])).sort();
      expect(recipeIds(copy).some((id) => recipeIds(packageOfDest).includes(id))).toBe(false);
      const parameterIds = (p: MapPackageV11): string[] =>
        p.content.terrainVersionRecipes.map((r) => String(r['parameters_id'])).sort();
      expect(parameterIds(copy)).toEqual(parameterIds(packageOfDest)); // project-independent identity is stable
      expect(existsSync(join(result.projectRoot, 'assets'))).toBe(true);
      expect(
        source.client
          .getDb()
          .prepare('SELECT COUNT(*) AS n FROM t_world_map_spatial_object WHERE project_id = ?')
          .get(SOURCE),
      ).toEqual({ n: 5 });
    },
  );

  it('backup -> restore keeps the same rows: the package of the restored project is the package of D', async () => {
    const [, backup, restore] = services();
    const outputDir = join(caseDir, 'backups');
    mkdirSync(outputDir, { recursive: true });
    const made = await backup.createBackup({
      projectId: DEST,
      projectRoot: dest.root,
      outputDir,
      db: dest.client.getDb(),
      appVersion: '0.0.0-test',
    });
    const target = join(caseDir, 'restored');
    mkdirSync(target);
    const restored = await restore.restore({
      archivePath: made.backupPath,
      targetProjectRoot: target,
      createPreRestoreBackup: false,
    });
    const db = open(restored.projectRoot).getDb();
    const again = exportOf(db, DEST);
    expect(again.integrity.contentHash).toBe(packageOfDest.integrity.contentHash);
    expect(JSON.stringify(again.content)).toBe(JSON.stringify(packageOfDest.content));
  });
});

/**
 * CR-04 B14 — portable World Map package across two REAL projects (file-backed databases, real asset
 * files, production migrations, the real asset pipeline).
 *
 * Project A: a PNG heightmap terrain with a 3-version history (two pinned asset versions, recipes and
 * Placement snapshots), a GLB model, a spatial hierarchy whose furniture references the model, a work
 * link. Project B: empty. Packages move A → B with bytes, without bytes, corrupted, and back.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  WorldMapAppService,
  WorldMapExportService,
  getMigrationsForScope,
} from '@hairuibo/database';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  createSpatialObject,
  sceneToArray,
  type MapPackageV11,
  type SpatialScene,
} from '@hairuibo/shared-types';
import { AssetImportService } from './asset-import-service';
import { createAssetPackagePort } from './asset-package-port';
import { AssetVersionContentService } from './asset-version-content-service';

const TMP_BASE = resolve('../../.tmp/cr04-b14/package-assets');
const FIXTURES = resolve('../../apps/desktop/tests/world-map-3d');
const HILLS8 = join(FIXTURES, 'png-fixtures/hills-8.png');
const HILLS16 = join(FIXTURES, 'png-fixtures/hills-16.png');
const PYRAMID = join(FIXTURES, 'fixtures/pyramid.glb');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

type Db = ReturnType<DatabaseClient['getDb']>;

interface Project {
  readonly id: string;
  readonly root: string;
  readonly client: DatabaseClient;
  readonly db: Db;
  readonly app: WorldMapAppService;
  readonly imports: AssetImportService;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HairuiboError) return error.code;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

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
} as const;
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
} as const;

describe('CR-04 B14 portable package across two real projects', () => {
  let caseDir: string;
  let a: Project;
  let b: Project;
  let mapId: string;
  let terrainId: string;

  const openProject = (id: string): Project => {
    const root = join(caseDir, id);
    const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES ('${id}', '${id}', 'FILM', '/${id}')`,
    );
    const port = createAssetPackagePort(db, root);
    return {
      id,
      root,
      client,
      db,
      imports: new AssetImportService(db, { projectRoot: root }),
      app: new WorldMapAppService(db, { projectRoot: root, assetPort: port }),
    };
  };
  const files = (p: Project): string[] =>
    existsSync(join(p.root, 'assets/objects')) ? readdirSync(join(p.root, 'assets/objects')) : [];
  const rows = (p: Project, table: string): number =>
    (p.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const assetBytes = async (p: Project, assetId: string, versionId: string): Promise<Uint8Array> =>
    (
      await new AssetVersionContentService(p.db, { projectRoot: p.root }).readExactVersion({
        projectId: p.id,
        assetId,
        assetVersionId: versionId,
      })
    ).bytes;

  async function seedSource(): Promise<void> {
    const map = a.app.createWorldMap({ projectId: a.id, name: 'Source map' });
    mapId = map.id;
    const hills8 = await a.imports.importFile(a.id, HILLS8);
    if (hills8.status !== 'IMPORTED') throw new Error('import');
    a.app.bindTerrainSource(a.id, mapId, hills8.assetId);
    const legacy = a.app.normalizeTerrain(a.id, mapId, undefined);
    terrainId = legacy.terrain.terrainId;
    const v0 = legacy.terrain.currentVersion!.terrainVersionId;
    a.app.setTerrainPlacement(a.id, terrainId, PLACEMENT_A as never);
    const first = a.app.normalizeTerrain(a.id, mapId, v0, RECIPE8);
    const v1 = first.terrain.currentVersion!.terrainVersionId;
    const replaced = await a.imports.replaceFromFile(a.id, hills8.assetId, HILLS16);
    if (replaced.status !== 'REPLACED') throw new Error('replace');
    a.app.unbindTerrainSource(a.id, a.app.listTerrainSources(a.id, mapId).bindings[0]!.referenceId);
    a.app.bindTerrainSource(a.id, mapId, hills8.assetId);
    a.app.setTerrainPlacement(a.id, terrainId, PLACEMENT_B as never);
    const second = a.app.normalizeTerrain(a.id, mapId, v1, RECIPE16);
    expect(second.terrain.currentVersion!.terrainVersionId).not.toBe(v1);

    const glb = await a.imports.importFile(a.id, PYRAMID);
    if (glb.status !== 'IMPORTED') throw new Error('import glb');
    let scene: SpatialScene = new Map();
    const add = (input: Record<string, unknown>): void => {
      const r = createSpatialObject(scene, {
        projectId: a.id,
        worldMapId: mapId,
        ...input,
      } as never);
      if (!r.ok) throw new Error(r.issue.message);
      scene = r.value;
    };
    add({
      id: 'obj-house-001',
      kind: 'BUILDING',
      name: 'House',
      transform: { position: { x: 40, y: 50, z: 1 }, rotation: { yaw: 21.5, pitch: 0, roll: 0 } },
    });
    add({ id: 'obj-floor-001', kind: 'FLOOR', name: 'F1', parentId: 'obj-house-001' });
    add({ id: 'obj-room-0001', kind: 'ROOM', name: 'Hall', parentId: 'obj-floor-001' });
    add({
      id: 'obj-pyramid-1',
      kind: 'FURNITURE',
      name: 'Pyramid',
      parentId: 'obj-room-0001',
      transform: { position: { x: 0.3, y: -0.4, z: 0 }, rotation: { yaw: 10, pitch: 5, roll: -3 } },
      representation: {
        type: 'ASSET_MODEL',
        assetId: glb.assetId,
        assetVersionId: glb.storedFile.versionId,
        fallbackShape: 'CONE',
        color: '#c08040',
      },
    });
    add({ id: 'obj-river-001', kind: 'RIVER', name: 'Brook' });
    a.app.saveSpatialScene({
      projectId: a.id,
      worldMapId: mapId,
      expectedRevision: 0,
      objects: sceneToArray(scene),
    });
    a.db.exec(
      `INSERT INTO t_story (id, project_id, title) VALUES ('story-a', '${a.id}', 'Film A')`,
    );
    a.app.linkWorldMapToWork(a.id, mapId, 'story-a');
  }

  beforeEach(async () => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    a = openProject('proj-a');
    b = openProject('proj-b');
    await seedSource();
  });
  afterEach(() => {
    a.client.dispose();
    b.client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('with bytes: the whole map arrives in an empty project; every file is verified and readable', async () => {
    const file = await a.app.exportMapWithAssetBytes(a.id, mapId);
    expect(file).toMatchObject({ schemaVersion: '1.1.0', selfContained: true });
    expect(file.assetDependencyCount).toBe(3); // hills v1, hills v2, pyramid
    expect(file.assetBytesIncludedCount).toBe(3);
    const pkg = JSON.parse(file.json) as MapPackageV11;
    expect(pkg.content.terrainVersions).toHaveLength(3);
    expect(pkg.content.spatialObjects).toHaveLength(5);

    const plan = b.app.stageImport(b.id, file.json);
    expect(plan.dependencies.map((d) => d.status)).toEqual([
      'BYTES_IN_PACKAGE',
      'BYTES_IN_PACKAGE',
      'BYTES_IN_PACKAGE',
    ]);
    expect(plan.blockers).toEqual([]);
    expect(plan.workLink?.packageWorkExistsInProject).toBe(false);
    const result = await b.app.commitImportAsync({
      projectId: b.id,
      stagingId: plan.stagingId,
      decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
    });
    expect(result.status).toBe('IMPORTED');
    expect(result.dependencies).toEqual({ exactMatches: 0, importedFromPackage: 3 });
    expect(result.workLink).toEqual({ outcome: 'NO_LINK', workId: null });

    // real files in B, bytes identical to A, rows consistent
    expect(files(b)).toHaveLength(3);
    const aBytes = new Set(
      (
        a.db
          .prepare(
            `SELECT v.hash_sha256 AS h FROM t_asset_version v JOIN t_asset s ON s.id = v.asset_id`,
          )
          .all() as { h: string }[]
      ).map((r) => r.h),
    );
    const bVersions = b.db
      .prepare(
        `SELECT v.id AS vid, v.asset_id AS aid, v.hash_sha256 AS h, v.storage_path AS path FROM t_asset_version v`,
      )
      .all() as { vid: string; aid: string; h: string; path: string }[];
    expect(bVersions).toHaveLength(3);
    for (const v of bVersions) {
      expect(aBytes.has(v.h)).toBe(true);
      expect(sha256(readFileSync(join(b.root, v.path)))).toBe(v.h);
      expect(sha256(await assetBytes(b, v.aid, v.vid))).toBe(v.h); // through the secure exact-version reader
    }

    // the history and the scene are the same, structurally
    const copy = new WorldMapExportService(b.db).exportMap(result.worldMapId!, b.id);
    const src = new WorldMapExportService(a.db).exportMap(mapId, a.id);
    const shape = (p: MapPackageV11): unknown => ({
      versions: p.content.terrainVersions
        .map(
          (v) =>
            [v['version_number'], v['source_fingerprint'], v['canonical_bounds_json']] as const,
        )
        .sort((x, y) => Number(x[0]) - Number(y[0])),
      placements: p.content.terrainVersionPlacements
        .map((r) => [
          r['origin_east'],
          r['origin_north'],
          r['origin_elevation'],
          r['rotation_degrees'],
          r['scale'],
          r['snapshot_hash'],
        ])
        .sort(),
      parameters: p.content.terrainVersionRecipes.map((r) => r['parameters_id']).sort(),
      objects: p.content.spatialObjects
        .map((r) => [
          r['name'],
          r['kind'],
          r['pos_x'],
          r['pos_y'],
          r['pos_z'],
          r['rot_yaw'],
          r['size_x'],
        ])
        .sort(),
      shas: p.content.assetDependencies.map((d) => d['sha256']).sort(),
      livePlacement: p.content.terrains.map((t) => t['placement_json']),
    });
    expect(shape(copy)).toEqual(shape(src));
    // recipe identities were recomputed for the new project ids; parameter identities did not change
    const rid = (p: MapPackageV11): string[] =>
      p.content.terrainVersionRecipes.map((r) => String(r['recipe_id'])).sort();
    expect(rid(copy).some((id) => rid(src).includes(id))).toBe(false);
    // historical view of the OLD version restores its own placement (CR-02a behaviour)
    const targetTerrain = b.db
      .prepare(`SELECT id FROM t_terrain WHERE world_map_id = ?`)
      .get(result.worldMapId) as { id: string };
    const oldVersion = b.db
      .prepare(`SELECT id FROM t_terrain_version WHERE terrain_id = ? AND version_number = 2`)
      .get(targetTerrain.id) as { id: string };
    const view = b.app.getTerrainDescriptor(b.id, targetTerrain.id);
    expect(view.versions.length).toBe(3);
    const snapshot = b.db
      .prepare(
        `SELECT origin_east, origin_north, origin_elevation, rotation_degrees, scale FROM t_terrain_version_placement_snapshot WHERE terrain_version_id = ?`,
      )
      .get(oldVersion.id);
    expect(snapshot).toEqual({
      origin_east: PLACEMENT_A.origin.x,
      origin_north: PLACEMENT_A.origin.y,
      origin_elevation: PLACEMENT_A.origin.elevation,
      rotation_degrees: PLACEMENT_A.rotationDegrees,
      scale: PLACEMENT_A.scale,
    });
    // every historical version answers like in the source: its own placement, its own recipe, its own pinned asset
    const srcTerrain = a.db
      .prepare(`SELECT id FROM t_terrain WHERE world_map_id = ?`)
      .get(mapId) as { id: string };
    for (const n of [1, 2, 3]) {
      const sv = a.db
        .prepare(`SELECT id FROM t_terrain_version WHERE terrain_id = ? AND version_number = ?`)
        .get(srcTerrain.id, n) as { id: string };
      const dv = b.db
        .prepare(`SELECT id FROM t_terrain_version WHERE terrain_id = ? AND version_number = ?`)
        .get(targetTerrain.id, n) as { id: string };
      const fromSource = a.app.getTerrainVersionHistoricalView(a.id, srcTerrain.id, sv.id);
      const fromTarget = b.app.getTerrainVersionHistoricalView(b.id, targetTerrain.id, dv.id);
      expect(fromTarget.placement.status).toBe(fromSource.placement.status);
      expect(fromTarget.samplingRecipe.status).toBe(fromSource.samplingRecipe.status);
      if (fromSource.placement.status === 'RECORDED' && fromTarget.placement.status === 'RECORDED')
        expect(fromTarget.placement.snapshot.placement).toEqual(
          fromSource.placement.snapshot.placement,
        );
      if (
        fromSource.samplingRecipe.status === 'RECORDED' &&
        fromTarget.samplingRecipe.status === 'RECORDED'
      ) {
        expect(fromTarget.samplingRecipe.recipe.grid).toEqual(
          fromSource.samplingRecipe.recipe.grid,
        );
        expect(fromTarget.samplingRecipe.recipe.elevation).toEqual(
          fromSource.samplingRecipe.recipe.elevation,
        );
        expect(fromTarget.samplingRecipe.recipe.source.sha256).toBe(
          fromSource.samplingRecipe.recipe.source.sha256,
        );
      }
      expect(
        fromTarget.sources.map((x) => [x.sha256, x.sizeBytes, x.sourceType, x.availability]),
      ).toEqual(
        fromSource.sources.map((x) => [x.sha256, x.sizeBytes, x.sourceType, x.availability]),
      );
      expect(fromTarget.sources.every((x) => x.availability === 'AVAILABLE')).toBe(true);
    }
    expect(
      b.app.getTerrainVersionHistoricalView(b.id, targetTerrain.id, oldVersion.id).placement.status,
    ).toBe('RECORDED');
    expect(b.app.loadSpatialScene(b.id, result.worldMapId!).objects).toHaveLength(5);
    expect(b.app.loadSpatialScene(b.id, result.worldMapId!).revision).toBe(1);
  });

  it('importing the same package again reuses the exact assets: no new files, no new asset rows', async () => {
    const file = await a.app.exportMapWithAssetBytes(a.id, mapId);
    const first = b.app.stageImport(b.id, file.json);
    await b.app.commitImportAsync({
      projectId: b.id,
      stagingId: first.stagingId,
      decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
    });
    const filesBefore = files(b);
    const assetRows = rows(b, 't_asset');
    const second = b.app.stageImport(b.id, file.json);
    expect(second.dependencies.every((d) => d.status === 'EXACT_MATCH_IN_PROJECT')).toBe(true);
    const result = await b.app.commitImportAsync({
      projectId: b.id,
      stagingId: second.stagingId,
      decision: { action: 'RENAME', workLink: { mode: 'NONE' } },
    });
    expect(result.dependencies).toEqual({ exactMatches: 3, importedFromPackage: 0 });
    expect(files(b)).toEqual(filesBefore);
    expect(rows(b, 't_asset')).toBe(assetRows);
    expect(rows(b, 't_world_map_spatial_object')).toBe(10); // two maps, five objects each: no duplicates
  });

  it('without bytes the package is NOT self-contained, and an empty project must refuse it', async () => {
    const file = a.app.exportMap(a.id, mapId);
    expect(file).toMatchObject({
      schemaVersion: '1.1.0',
      selfContained: false,
      assetBytesIncludedCount: 0,
    });
    const before = [rows(b, 't_asset'), rows(b, 't_world_map'), files(b).length];
    const plan = b.app.stageImport(b.id, file.json);
    expect(plan.selfContained).toBe(false);
    expect(plan.dependencies.every((d) => d.status === 'UNAVAILABLE')).toBe(true);
    expect(plan.blockers).toHaveLength(3);
    expect(plan.availableActions).toEqual(['CANCEL']);
    expect(
      await codeOf(
        b.app.commitImportAsync({
          projectId: b.id,
          stagingId: plan.stagingId,
          decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
        }),
      ),
    ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED);
    expect([rows(b, 't_asset'), rows(b, 't_world_map'), files(b).length]).toEqual(before);
    // the same package imports into the project that owns the exact bytes
    const home = a.app.stageImport(a.id, file.json);
    expect(home.dependencies.every((d) => d.status === 'EXACT_MATCH_IN_PROJECT')).toBe(true);
  });

  it('corrupted bytes are rejected at staging; nothing is written to the project', async () => {
    const file = await a.app.exportMapWithAssetBytes(a.id, mapId);
    const pkg = JSON.parse(file.json) as MapPackageV11;
    const bytes = pkg.content.assetBytes as unknown as { id: string; data: string }[];
    const tampered = JSON.parse(file.json) as MapPackageV11;
    const target = (tampered.content.assetBytes as unknown as { id: string; data: string }[])[0]!;
    target.data = Buffer.from('X'.repeat(Buffer.from(bytes[0]!.data, 'base64').length)).toString(
      'base64',
    );
    // an attacker re-signs the integrity block; the bytes still do not match their declared SHA-256
    const { Sha256Service } = await import('@hairuibo/database');
    const { canonicalStringify } = await import('@hairuibo/world-map-core');
    const hasher = new Sha256Service();
    const content = tampered.content as unknown as Record<string, unknown>;
    const sectionHashes: Record<string, string> = {};
    for (const key of Object.keys(content))
      sectionHashes[key] = hasher.hashString(canonicalStringify(content[key])).hex;
    const signed = {
      ...tampered,
      integrity: {
        algorithm: 'SHA-256',
        contentHash: hasher.hashString(canonicalStringify(content)).hex,
        sectionHashes,
      },
    };
    expect(
      await codeOf(Promise.resolve().then(() => b.app.stageImport(b.id, JSON.stringify(signed)))),
    ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_ASSET_BYTES_INVALID);
    expect(files(b)).toEqual([]);
    expect(rows(b, 't_asset')).toBe(0);
  });

  it('a failed import removes the files it placed (no orphans, no rows)', async () => {
    const file = await a.app.exportMapWithAssetBytes(a.id, mapId);
    const plan = b.app.stageImport(b.id, file.json);
    // the explicit LINK to a missing work fails inside the transaction, after the assets were placed
    expect(
      await codeOf(
        b.app.commitImportAsync({
          projectId: b.id,
          stagingId: plan.stagingId,
          decision: { action: 'IMPORT', workLink: { mode: 'LINK', workId: 'nobody' } },
        }),
      ),
    ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
    expect(files(b)).toEqual([]);
    expect(rows(b, 't_asset')).toBe(0);
    expect(rows(b, 't_world_map')).toBe(0);
    expect(
      existsSync(join(b.root, 'temp/asset-staging'))
        ? readdirSync(join(b.root, 'temp/asset-staging'))
        : [],
    ).toEqual([]);
  });

  it('exporting with bytes verifies the stored bytes: a damaged file fails the export', async () => {
    const version = a.db
      .prepare(`SELECT storage_path FROM t_asset_version WHERE hash_sha256 = ?`)
      .get(sha256(readFileSync(PYRAMID))) as { storage_path: string };
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      join(a.root, version.storage_path),
      Buffer.concat([readFileSync(PYRAMID), Buffer.from('damage')]),
    );
    expect(await codeOf(a.app.exportMapWithAssetBytes(a.id, mapId))).toBe(
      WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE,
    );
  });
});

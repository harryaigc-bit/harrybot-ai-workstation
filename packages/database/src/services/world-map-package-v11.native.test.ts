/**
 * CR-04 B14 — portable World Map package 1.1.0 (real production migrations, real serialization).
 *
 * A. export: always 1.1.0, complete, deterministic, honest about self-containment
 * B. same-project round trip, repeated round trips (no drift, no duplicates)
 * C. cross-project import: remapping, exact SHA-256 dependency resolution, bytes, recipe identity
 * D. spatial objects: identity-by-structure, hierarchy, transforms, representation, model references
 * E. TerrainVersion history: versions, sources, recipes, Placement snapshots
 * F. asset dependencies: exact match, bytes, missing, corrupted, never approximate
 * G. work association: explicit resolution
 * H. overwrite, replacedBackup (absent / empty / payload), restore
 * I. malformed packages, version handling, legacy 1.0.0
 * J. isolation and atomicity
 * K. glTF companion files: no false self-contained claim (CR-08 L2)
 * L. the backup of an overwritten map: a package that can be saved and imported again (CR-08 L3)
 */
import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  MAP_PACKAGE_SCHEMA_VERSION,
  createSpatialObject,
  isMapPackageV11,
  sceneToArray,
  type MapPackage,
  type MapPackageV11,
  type SamplingRecipe,
  type SpatialObject,
  type SpatialScene,
} from '@hairuibo/shared-types';
import { canonicalStringify } from '@hairuibo/world-map-core';
import { WorldMapExportService } from './world-map-export-service';
import { MAP_PACKAGE_MAX_BYTES, WorldMapImportService } from './world-map-import-service';
import { Sha256Service } from './sha256-service';
import { TerrainVersionSnapshotRepository } from '../repositories/terrain-version-snapshot-repository';
import { WorldMapSpatialRepository } from '../repositories/world-map-spatial-repository';
import { WorldMapWorkLinkRepository } from '../repositories/world-map-work-link-repository';
import { computeSamplingParametersId, computeSamplingRecipeId } from './terrain-historical-records';
import type { PackageAssetBytesReader, PackageAssetImporter } from './world-map-package-asset-port';
import { toLegacyPackage } from '../test-helpers/legacy-map-package';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';

type BetterSqlite3Database = Database.Database;

/** A real better-sqlite3 project database with every production PROJECT migration applied. */
function createMigratedProjectDb(): BetterSqlite3Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  if (result.errors.length > 0)
    throw new Error(`migration failed: ${result.errors.map((e) => e.message).join('; ')}`);
  return db;
}
function insertProject(db: BetterSqlite3Database, id: string): void {
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
    id,
    `Project ${id}`,
    `/test/${id}`,
  );
}
function insertWorldMap(
  db: BetterSqlite3Database,
  input: {
    id: string;
    projectId: string;
    name: string;
    extent?: object | null;
    scale?: object | null;
  },
): void {
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, extent_json, scale_json) VALUES (?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.projectId,
    input.name,
    input.extent === undefined || input.extent === null ? null : JSON.stringify(input.extent),
    input.scale === undefined || input.scale === null ? null : JSON.stringify(input.scale),
  );
}
const foreignKeyViolations = (db: BetterSqlite3Database): number =>
  db.prepare('PRAGMA foreign_key_check').all().length;

const P = 'proj-1';
const P2 = 'proj-2';
const MAP = 'wm-1';
const FIXED = new Date('2026-03-01T12:00:00.000Z');
const hasher = new Sha256Service();
const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');

const BYTES = {
  h1: Buffer.from('heightmap-version-1'),
  h2: Buffer.from('heightmap-version-2-current'),
  model: Buffer.from('chair-model-glb-bytes'),
} as const;

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}
async function codeAsync(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

// ---- fixtures -----------------------------------------------------------------------------------

interface AssetSeed {
  readonly assetId: string;
  readonly name: string;
  readonly type: string;
  readonly mime: string;
  readonly versions: readonly { id: string; number: number; bytes: Buffer }[];
}

function insertAssetWithVersions(db: BetterSqlite3Database, projectId: string, a: AssetSeed): void {
  const current = a.versions[a.versions.length - 1]!;
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'HEALTHY')`,
  ).run(
    a.assetId,
    projectId,
    a.type,
    a.name,
    a.mime,
    `assets/${a.assetId}`,
    current.bytes.length,
    sha(current.bytes),
  );
  for (const v of a.versions)
    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'IMPORT')`,
    ).run(v.id, a.assetId, v.number, `assets/${v.id}`, sha(v.bytes), v.bytes.length, a.mime);
  db.prepare(`UPDATE t_asset SET current_version_id = ? WHERE id = ?`).run(current.id, a.assetId);
}

const HEIGHT_ASSET: AssetSeed = {
  assetId: 'asset-h',
  name: 'hills.png',
  type: 'IMAGE',
  mime: 'image/png',
  versions: [
    { id: 'ver-h1', number: 1, bytes: BYTES.h1 },
    { id: 'ver-h2', number: 2, bytes: BYTES.h2 },
  ],
};
const MODEL_ASSET: AssetSeed = {
  assetId: 'asset-m',
  name: 'chair.glb',
  type: 'MODEL_3D',
  mime: 'model/gltf-binary',
  versions: [{ id: 'ver-m1', number: 1, bytes: BYTES.model }],
};
const bytesByVersion = new Map<string, Buffer>([
  ['ver-h1', BYTES.h1],
  ['ver-h2', BYTES.h2],
  ['ver-m1', BYTES.model],
]);

function recipeFor(versionId: string, bytes: Buffer, spacing: number): SamplingRecipe {
  return {
    recipeSchemaVersion: '1.0.0',
    source: {
      assetId: 'asset-h',
      assetVersionId: versionId,
      sha256: sha(bytes),
      sizeBytes: bytes.length,
      format: 'PNG',
      bitDepth: 8,
      width: 5,
      height: 4,
    },
    decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
    grid: {
      sampleSemantics: 'PIXEL_CENTER',
      columns: 5,
      rows: 4,
      spacingX: spacing,
      spacingZ: spacing + 1,
      horizontalUnit: 'METER',
      origin: { x: -4, z: 10 },
      columnAxis: '+X',
      rowAxis: '+Z',
    },
    elevation: {
      mapping: {
        minElevationMeters: -20,
        maxElevationMeters: 1180,
        heightmapMinValue: 0,
        heightmapMaxValue: 255,
      },
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
  } as unknown as SamplingRecipe;
}

const PLACEMENT_V1 = {
  contractVersion: '1.0.0',
  origin: { x: 10, y: 20, elevation: 5 },
  rotationDegrees: 30,
  scale: 1.25,
} as const;
const PLACEMENT_V2 = {
  contractVersion: '1.0.0',
  origin: { x: -7.5, y: 3.25, elevation: 12 },
  rotationDegrees: -90,
  scale: 0.5,
} as const;
const LIVE_PLACEMENT = JSON.stringify(PLACEMENT_V2);

interface Seeded {
  readonly scene: SpatialScene;
}

/** A rich 1.1.0 map: terrain with 2 versions, a spatial hierarchy with a model, a work link. */
function seedRichMap(db: BetterSqlite3Database, projectId = P, mapId = MAP): Seeded {
  insertWorldMap(db, {
    id: mapId,
    projectId,
    name: 'Realm',
    extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
    scale: { metersPerUnit: 0.5, unit: 'METER', label: 'half' },
  });
  insertAssetWithVersions(db, projectId, HEIGHT_ASSET);
  insertAssetWithVersions(db, projectId, MODEL_ASSET);
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, model_json, canonical_bounds_json, elevation_mapping_json, placement_json)
     VALUES ('t-1', ?, ?, 'NORMALIZED', '2.0.0', '{"mesh":"inline"}', '{"minX":0}', '{"min":0,"max":100}', ?)`,
  ).run(projectId, mapId, LIVE_PLACEMENT);
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES ('ts-1', ?, 't-1', 'asset-h', 'HEIGHTMAP', 'PNG', ?, '2.0.0')`,
  ).run(projectId, sha(BYTES.h2));
  db.prepare(
    `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, context)
     VALUES ('ar-1', ?, 'asset-h', 'WORLD_MAP', 'WORLD_MAP', ?, 'BACKGROUND', NULL)`,
  ).run(projectId, mapId);

  const snapshots = new TerrainVersionSnapshotRepository(db);
  for (const [n, versionId, bytes, placement, spacing] of [
    [1, 'ver-h1', BYTES.h1, PLACEMENT_V1, 2],
    [2, 'ver-h2', BYTES.h2, PLACEMENT_V2, 3],
  ] as const) {
    db.prepare(
      `INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, canonical_bounds_json, created_at)
       VALUES (?, ?, 't-1', ?, '2.0.0', ?, '{"minX":0,"maxX":9}', '2026-01-01T00:00:00.000Z')`,
    ).run(`tv-${n}`, projectId, n, `fp-${n}`);
    db.prepare(
      `INSERT INTO t_terrain_version_source (id, project_id, terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version, created_at)
       VALUES (?, ?, ?, 't-1', 'asset-h', ?, ?, 'HEIGHTMAP', 'PNG', ?, ?, '2.0.0', '2026-01-01T00:00:00.000Z')`,
    ).run(`tvs-${n}`, projectId, `tv-${n}`, versionId, n, sha(bytes), bytes.length);
    snapshots.insertSamplingRecipe({
      projectId,
      terrainId: 't-1',
      terrainVersionId: `tv-${n}`,
      recipe: recipeFor(versionId, bytes, spacing),
    });
    snapshots.insertPlacementSnapshot({
      projectId,
      terrainId: 't-1',
      terrainVersionId: `tv-${n}`,
      placement: placement,
      capturedAsDefaultIdentity: false,
    });
  }

  // the CR-07 scene: building > floor > room > furniture (model), plus map-level objects
  let scene: SpatialScene = new Map();
  const add = (input: Record<string, unknown>): void => {
    const r = createSpatialObject(scene, { projectId, worldMapId: mapId, ...input } as any);
    if (!r.ok) throw new Error(`seed: ${r.issue.message}`);
    scene = r.value;
  };
  add({
    id: 'obj-building',
    kind: 'BUILDING',
    name: 'House',
    transform: {
      position: { x: 100.125, y: 200.5, z: 3 },
      rotation: { yaw: 33.333333, pitch: 0, roll: 0 },
    },
    size: { x: 12, y: 9, z: 8 },
  });
  add({
    id: 'obj-floor-1',
    kind: 'FLOOR',
    name: 'Ground floor',
    parentId: 'obj-building',
    transform: { position: { x: 0, y: 0, z: 0.1 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    size: { x: 11, y: 8, z: 0.3 },
  });
  add({
    id: 'obj-room-1',
    kind: 'ROOM',
    name: 'Kitchen',
    parentId: 'obj-floor-1',
    transform: { position: { x: 1.5, y: -2.25, z: 0 }, rotation: { yaw: 15, pitch: 0, roll: 0 } },
    size: { x: 4, y: 3, z: 2.7 },
  });
  add({
    id: 'obj-chair-01',
    kind: 'FURNITURE',
    name: 'Chair',
    parentId: 'obj-room-1',
    transform: { position: { x: 0.5, y: 0.25, z: 0 }, rotation: { yaw: 45, pitch: 10, roll: -5 } },
    size: { x: 0.6, y: 0.6, z: 0.9 },
    representation: {
      type: 'ASSET_MODEL',
      assetId: 'asset-m',
      assetVersionId: 'ver-m1',
      fallbackShape: 'BOX',
      color: '#a8553f',
    },
  });
  add({
    id: 'obj-rock-001',
    kind: 'OBSTACLE',
    name: 'Rock',
    transform: { position: { x: 5, y: 6, z: 0 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
  });
  add({ id: 'obj-hill-001', kind: 'MOUNTAIN', name: 'Hill' });
  add({ id: 'obj-river-01', kind: 'RIVER', name: 'Brook' });
  new WorldMapSpatialRepository(db).replaceScene(projectId, mapId, sceneToArray(scene));

  db.prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-1', ?, 'My film')`).run(
    projectId,
  );
  new WorldMapWorkLinkRepository(db).create(projectId, mapId, 'story-1');
  return { scene };
}

/** What a faithful copy must preserve, with every project-local id replaced by structure. */
function fingerprint(pkg: MapPackage): unknown {
  const c: any = pkg.content;
  const byId = new Map<string, any>(c.spatialObjects.map((r: any) => [r.id, r]));
  const depSha = new Map<string, string>();
  for (const d of c.assetDependencies) depSha.set(`${d.asset_id}#${d.asset_version_id}`, d.sha256);
  const nameOf = (id: string | null): string | null => (id === null ? null : byId.get(id).name);
  const rep = (r: any): unknown => {
    const parsed = JSON.parse(r.representation_json);
    return parsed.type === 'ASSET_MODEL'
      ? {
          ...parsed,
          assetId: undefined,
          assetVersionId: undefined,
          sha: depSha.get(`${parsed.assetId}#${parsed.assetVersionId}`),
        }
      : parsed;
  };
  const versionNumber = new Map<string, number>(
    c.terrainVersions.map((v: any) => [v.id, v.version_number]),
  );
  return {
    map: { ...c.map, id: undefined, name: undefined },
    terrain: c.terrains.map((t: any) => ({ ...t, id: undefined, world_map_id: undefined })),
    objects: c.spatialObjects
      .map((r: any) => ({
        name: r.name,
        parent: nameOf(r.parent_id),
        kind: r.kind,
        pos: [r.pos_x, r.pos_y, r.pos_z],
        rot: [r.rot_yaw, r.rot_pitch, r.rot_roll],
        size: [r.size_x, r.size_y, r.size_z],
        rep: rep(r),
        sort: r.sort_order,
      }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name)),
    versions: c.terrainVersions
      .map((v: any) => ({
        n: v.version_number,
        normalization: v.normalization_version,
        fingerprint: v.source_fingerprint,
        bounds: v.canonical_bounds_json,
        source: c.terrainVersionSources
          .filter((s: any) => s.terrain_version_id === v.id)
          .map((s: any) => ({
            sha: s.source_hash_sha256,
            size: s.file_size_bytes,
            type: s.source_type,
            format: s.source_format,
          })),
        parametersId: c.terrainVersionRecipes.find((r: any) => r.terrain_version_id === v.id)
          ?.parameters_id,
        placement: c.terrainVersionPlacements
          .filter((p: any) => p.terrain_version_id === v.id)
          .map((p: any) => ({
            ...p,
            id: undefined,
            terrain_id: undefined,
            terrain_version_id: undefined,
          })),
      }))
      .sort((a: any, b: any) => a.n - b.n),
    versionNumbers: [...versionNumber.values()].sort(),
    work: c.workLinks.map((w: any) => w.work_id),
    deps: c.assetDependencies
      .map((d: any) => ({
        sha: d.sha256,
        size: d.size_bytes,
        name: d.name,
        type: d.asset_type,
      }))
      .sort((a: any, b: any) => a.sha.localeCompare(b.sha)),
  };
}

// ---- fake asset seams ---------------------------------------------------------------------------------

function fakeReader(map: ReadonlyMap<string, Buffer> = bytesByVersion): PackageAssetBytesReader & {
  corrupt: Set<string>;
} {
  const corrupt = new Set<string>();
  return {
    corrupt,
    readVersionBytes: async ({ assetVersionId }) => {
      const data = map.get(assetVersionId);
      if (data === undefined) throw new Error('not stored');
      return corrupt.has(assetVersionId) ? Buffer.from('x'.repeat(data.length)) : data;
    },
  };
}

interface FakeImporter extends PackageAssetImporter {
  readonly state: {
    prepared: number;
    registered: string[];
    discarded: number;
    failRegister: boolean;
  };
}

function fakeImporter(): FakeImporter {
  const state = { prepared: 0, registered: [] as string[], discarded: 0, failRegister: false };
  return {
    state,
    prepare: async (_projectId, item) => {
      state.prepared += 1;
      return { sha256: item.sha256, handle: item };
    },
    register: (db, projectId, prepared) => {
      if (state.failRegister) throw new Error('E2E injected: registering failed');
      const item = prepared.handle as {
        sha256: string;
        sizeBytes: number;
        name: string;
        mimeType: string;
        assetType: string;
      };
      const assetId = randomUUID();
      const versionId = randomUUID();
      db.prepare(
        `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'HEALTHY')`,
      ).run(
        assetId,
        projectId,
        item.assetType,
        item.name,
        item.mimeType,
        `assets/${assetId}`,
        item.sizeBytes,
        item.sha256,
      );
      db.prepare(
        `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
         VALUES (?, ?, 1, ?, ?, ?, ?, 'IMPORT')`,
      ).run(versionId, assetId, `assets/${assetId}`, item.sha256, item.sizeBytes, item.mimeType);
      db.prepare(`UPDATE t_asset SET current_version_id = ? WHERE id = ?`).run(versionId, assetId);
      state.registered.push(item.sha256);
      return { assetId, assetVersionId: versionId };
    },
    discard: async () => {
      state.discarded += 1;
    },
  };
}

const TABLES = [
  't_world_map',
  't_terrain',
  't_terrain_source',
  't_terrain_version',
  't_terrain_version_source',
  't_terrain_version_sampling_recipe',
  't_terrain_version_placement_snapshot',
  't_asset_reference',
  't_world_map_spatial_object',
  't_world_map_spatial_scene',
  't_world_map_work_link',
  't_asset',
  't_asset_version',
  't_place',
  't_route',
];
function snapshot(db: BetterSqlite3Database): string {
  return JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()));
}
const count = (db: BetterSqlite3Database, table: string, where = '1=1'): number =>
  (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`).get() as any).c;

/** Re-sign a modified 1.1.0 (or legacy) package so integrity passes (tests validation beyond hashing). */
function resign(pkg: any): any {
  const content = pkg.content;
  const sectionHashes: Record<string, string> = {
    map: hasher.hashString(canonicalStringify(content.map)).hex,
    unit: hasher.hashString(canonicalStringify(content.unit)).hex,
  };
  for (const s of Object.keys(content).filter((k) => k !== 'map' && k !== 'unit'))
    sectionHashes[s] = hasher.hashString(canonicalStringify(content[s])).hex;
  return {
    ...pkg,
    integrity: {
      algorithm: 'SHA-256',
      contentHash: hasher.hashString(canonicalStringify(content)).hex,
      sectionHashes,
    },
  };
}
const clone = (pkg: unknown): any => JSON.parse(JSON.stringify(pkg));

describe('CR-04 B14 package 1.1.0', () => {
  let db: BetterSqlite3Database;
  let exporter: WorldMapExportService;
  let importer: WorldMapImportService;

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    seedRichMap(db);
    exporter = new WorldMapExportService(db, { now: () => FIXED });
    importer = new WorldMapImportService(db);
  });

  const exportPkg = (): MapPackageV11 => exporter.exportMap(MAP, P);
  const asJson = (pkg: unknown): string => JSON.stringify(pkg);
  const commitRename = (
    target: WorldMapImportService,
    projectId: string,
    pkg: unknown,
    extra: object = {},
  ) => {
    const plan = target.stage(projectId, asJson(pkg));
    return target.commit({
      projectId,
      stagingId: plan.stagingId,
      decision: { action: 'RENAME', ...extra } as any,
    });
  };

  // ---- A ----------------------------------------------------------------------------------------------

  describe('A. export', () => {
    it('always writes 1.1.0, with every added section, for a map with and without special content', () => {
      const pkg = exportPkg();
      expect(pkg.manifest.schemaVersion).toBe('1.1.0');
      expect(MAP_PACKAGE_SCHEMA_VERSION).toBe('1.1.0');
      expect(isMapPackageV11(pkg)).toBe(true);
      const c: any = pkg.content;
      expect(c.terrainVersions).toHaveLength(2);
      expect(c.terrainVersionSources).toHaveLength(2);
      expect(c.terrainVersionRecipes).toHaveLength(2);
      expect(c.terrainVersionPlacements).toHaveLength(2);
      expect(c.spatialObjects).toHaveLength(7);
      expect(c.workLinks).toEqual([
        expect.objectContaining({ work_id: 'story-1', work_title: 'My film' }),
      ]);
      expect(c.terrains[0].placement_json).toBe(LIVE_PLACEMENT);
      // a map with nothing special is 1.1.0 too (no conditional version selection)
      insertWorldMap(db, { id: 'wm-plain', projectId: P, name: 'Plain' });
      const plain = exporter.exportMap('wm-plain', P);
      expect(plain.manifest.schemaVersion).toBe('1.1.0');
      for (const s of [
        'spatialObjects',
        'terrainVersions',
        'workLinks',
        'assetDependencies',
        'assetBytes',
      ])
        expect((plain.content as any)[s]).toEqual([]);
    });

    it('records one exact dependency per asset version (SHA-256, size, type, name), never bytes by default', () => {
      const pkg: any = exportPkg();
      const bySha = new Map(pkg.content.assetDependencies.map((d: any) => [d.sha256, d]));
      expect([...bySha.keys()].sort()).toEqual(
        [sha(BYTES.h1), sha(BYTES.h2), sha(BYTES.model)].sort(),
      );
      const h2: any = bySha.get(sha(BYTES.h2));
      expect(h2).toMatchObject({
        asset_id: 'asset-h',
        asset_version_id: 'ver-h2',
        size_bytes: BYTES.h2.length,
        name: 'hills.png',
        asset_type: 'IMAGE',
        is_current: 1,
        bytes_included: 0,
      });
      expect((bySha.get(sha(BYTES.h1)) as any).is_current).toBe(0);
      expect(pkg.content.assetBytes).toEqual([]);
      const meta = JSON.parse(pkg.manifest.metadata);
      expect(meta).toMatchObject({
        selfContained: false,
        assetDependencyCount: 3,
        assetBytesIncludedCount: 0,
      });
    });

    it('exports spatial objects parents-first in a deterministic order, and the output is deterministic', () => {
      const a = exportPkg();
      const b = exportPkg();
      expect(a.integrity.contentHash).toBe(b.integrity.contentHash);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      const ids = (a.content as any).spatialObjects.map((r: any) => r.id);
      for (const row of (a.content as any).spatialObjects)
        if (row.parent_id !== null)
          expect(ids.indexOf(row.parent_id)).toBeLessThan(ids.indexOf(row.id));
    });

    it('with bytes: every byte read is verified; the package is self-contained and says so', async () => {
      const pkg: any = await exporter.exportMapWithAssetBytes(
        MAP,
        P,
        fakeReader(),
        MAP_PACKAGE_MAX_BYTES,
      );
      expect(pkg.content.assetBytes).toHaveLength(3);
      expect(pkg.content.assetDependencies.every((d: any) => d.bytes_included === 1)).toBe(true);
      expect(JSON.parse(pkg.manifest.metadata)).toMatchObject({
        selfContained: true,
        assetBytesIncludedCount: 3,
      });
      const parsed = importer.stage(P2, asJson(pkg));
      expect(parsed.selfContained).toBe(true);
    });

    it('fails explicitly when bytes cannot be read or do not match their SHA-256 (no silent omission)', async () => {
      const reader = fakeReader();
      reader.corrupt.add('ver-m1');
      expect(
        await codeAsync(() =>
          exporter.exportMapWithAssetBytes(MAP, P, reader, MAP_PACKAGE_MAX_BYTES),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE);
      const missing = new Map(bytesByVersion);
      missing.delete('ver-h1');
      expect(
        await codeAsync(() =>
          exporter.exportMapWithAssetBytes(MAP, P, fakeReader(missing), MAP_PACKAGE_MAX_BYTES),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE);
      expect(
        await codeAsync(() => exporter.exportMapWithAssetBytes(MAP, P, fakeReader(), 10)),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE);
    });

    it('an asset reference that cannot be pinned to an exact version fails the export (nothing approximate)', () => {
      db.prepare(`UPDATE t_terrain_source SET source_hash_sha256 = ? WHERE id = 'ts-1'`).run(
        sha('something else'),
      );
      expect(code(() => exportPkg())).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED);
      const db2 = createMigratedProjectDb();
      insertProject(db2, P);
      seedRichMap(db2);
      db2.prepare(`DELETE FROM t_asset_version WHERE id = 'ver-m1'`).run();
      expect(code(() => new WorldMapExportService(db2 as any).exportMap(MAP, P))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED,
      ); // the model reference of a spatial object
    });

    it('is read-only', () => {
      const before = snapshot(db);
      exportPkg();
      exporter.exportMapToJson(MAP, P);
      expect(snapshot(db)).toBe(before);
    });
  });

  // ---- B ----------------------------------------------------------------------------------------------

  describe('B. same-project round trip', () => {
    it('export → import (RENAME) → export preserves everything the contract carries', () => {
      const original = exportPkg();
      const result = commitRename(importer, P, original, { newName: 'Realm copy' });
      expect(result.status).toBe('RENAMED');
      expect(result.worldMapId).not.toBe(MAP);
      expect(result.addedCounts).toMatchObject({
        terrainVersions: 2,
        terrainVersionSources: 2,
        terrainVersionRecipes: 2,
        terrainVersionPlacements: 2,
        spatialObjects: 7,
        workLinks: 1,
        assetDependencies: 3,
      });
      expect(result.workLink).toEqual({ outcome: 'LINKED_FROM_PACKAGE', workId: 'story-1' });
      expect(result.dependencies).toEqual({ exactMatches: 3, importedFromPackage: 0 });
      const copy = exporter.exportMap(result.worldMapId!, P);
      expect(fingerprint(copy)).toEqual(fingerprint(original));
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('imported rows are copies: every id is new and nothing is shared with the source', () => {
      const original = exportPkg();
      const result = commitRename(importer, P, original);
      const copy: any = exporter.exportMap(result.worldMapId!, P);
      const oldIds = new Set<string>();
      for (const s of [
        'terrainVersions',
        'terrainVersionSources',
        'terrainVersionRecipes',
        'terrainVersionPlacements',
        'spatialObjects',
      ])
        for (const r of (original.content as any)[s]) oldIds.add(r.id);
      for (const s of [
        'terrainVersions',
        'terrainVersionSources',
        'terrainVersionRecipes',
        'terrainVersionPlacements',
        'spatialObjects',
      ])
        for (const r of copy.content[s]) expect(oldIds.has(r.id), `${s}:${r.id}`).toBe(false);
      expect(count(db, 't_world_map_spatial_object', `world_map_id = '${result.worldMapId}'`)).toBe(
        7,
      );
      expect(count(db, 't_world_map_spatial_scene', `world_map_id = '${result.worldMapId}'`)).toBe(
        1,
      );
    });

    it('repeated export/import never accumulates transform error nor duplicates objects', () => {
      let pkg: MapPackage = exportPkg();
      const first = fingerprint(pkg);
      const rows = (p: MapPackage): any[] => (p.content as any).spatialObjects;
      const firstRows = rows(pkg).map((r) => [
        r.name,
        r.pos_x,
        r.pos_y,
        r.pos_z,
        r.rot_yaw,
        r.rot_pitch,
        r.rot_roll,
        r.size_x,
        r.size_y,
        r.size_z,
      ]);
      for (let i = 0; i < 4; i++) {
        const result = commitRename(importer, P, pkg);
        pkg = exporter.exportMap(result.worldMapId!, P);
        expect(rows(pkg)).toHaveLength(7);
        expect(
          count(db, 't_world_map_spatial_object', `world_map_id = '${result.worldMapId}'`),
        ).toBe(7);
      }
      expect(fingerprint(pkg)).toEqual(first);
      expect(
        rows(pkg).map((r) => [
          r.name,
          r.pos_x,
          r.pos_y,
          r.pos_z,
          r.rot_yaw,
          r.rot_pitch,
          r.rot_roll,
          r.size_x,
          r.size_y,
          r.size_z,
        ]),
      ).toEqual(firstRows); // bit-identical numbers
      // 4 copies + the original, 7 objects each, no stray rows
      expect(count(db, 't_world_map_spatial_object')).toBe(7 * 5);
      expect(count(db, 't_world_map_spatial_scene')).toBe(5);
      expect(foreignKeyViolations(db)).toBe(0);
    });
  });

  // ---- C / D / E / F: cross-project ------------------------------------------------------------------

  describe('C. cross-project import with bytes', () => {
    let db2: BetterSqlite3Database;
    let importer2: WorldMapImportService;
    let port: FakeImporter;
    let withBytes: any;

    beforeEach(async () => {
      db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      db2
        .prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-1', ?, 'Same film')`)
        .run(P2);
      port = fakeImporter();
      importer2 = new WorldMapImportService(db2, {
        assetPort: { importer: port },
      });
      withBytes = await exporter.exportMapWithAssetBytes(
        MAP,
        P,
        fakeReader(),
        MAP_PACKAGE_MAX_BYTES,
      );
    });

    it('imports the complete map; assets arrive through the asset pipeline; one import transaction', async () => {
      const plan = importer2.stage(P2, asJson(withBytes));
      expect(plan.dependencies.map((d) => d.status)).toEqual([
        'BYTES_IN_PACKAGE',
        'BYTES_IN_PACKAGE',
        'BYTES_IN_PACKAGE',
      ]);
      expect(plan.blockers).toEqual([]);
      expect(plan.selfContained).toBe(true);
      const result = await importer2.commitAsync({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.status).toBe('IMPORTED');
      expect(result.dependencies).toEqual({ exactMatches: 0, importedFromPackage: 3 });
      expect(port.state.prepared).toBe(3);
      expect(count(db2, 't_asset', `project_id = '${P2}'`)).toBe(3);
      const copy = new WorldMapExportService(db2).exportMap(result.worldMapId!, P2);
      expect(fingerprint(copy)).toEqual(fingerprint(withBytes));
      expect(foreignKeyViolations(db2)).toBe(0);
    });

    it('D. spatial objects: identities by structure, hierarchy, transforms, representation, model reference', async () => {
      const plan = importer2.stage(P2, asJson(withBytes));
      const result = await importer2.commitAsync({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      const objects = new WorldMapSpatialRepository(db2).loadObjects(P2, result.worldMapId!);
      const original = new WorldMapSpatialRepository(db).loadObjects(P, MAP);
      expect(objects).toHaveLength(original.length);
      const byName = (list: SpatialObject[]) => new Map(list.map((o) => [o.name, o]));
      const a = byName(original);
      const b = byName(objects);
      const nameOfParent = (list: SpatialObject[], o: SpatialObject) =>
        o.parentId === null ? null : list.find((x) => x.id === o.parentId)!.name;
      for (const [name, o] of a) {
        const copy = b.get(name)!;
        expect(copy.id).not.toBe(o.id);
        expect(copy.projectId).toBe(P2);
        expect(copy.worldMapId).toBe(result.worldMapId);
        expect(copy.kind).toBe(o.kind);
        expect(copy.transform).toEqual(o.transform); // exact, no rounding
        expect(copy.size).toEqual(o.size);
        expect(copy.sortOrder).toBe(o.sortOrder);
        expect(nameOfParent(objects, copy)).toBe(nameOfParent(original, o));
        if (o.representation.type === 'ASSET_MODEL') {
          const model = copy.representation as any;
          expect(model.type).toBe('ASSET_MODEL');
          expect(model.fallbackShape).toBe('BOX');
          // the reference points at the target project's imported model asset with the same bytes
          const v = db2
            .prepare(`SELECT hash_sha256, asset_id FROM t_asset_version WHERE id = ?`)
            .get(model.assetVersionId) as any;
          expect(v.hash_sha256).toBe(sha(BYTES.model));
          expect(v.asset_id).toBe(model.assetId);
        } else expect(copy.representation).toEqual(o.representation);
      }
      expect(new WorldMapSpatialRepository(db2 as any).getRevision(P2, result.worldMapId!)).toBe(1);
      // every child points at the REMAPPED parent of the target scene
      for (const o of objects)
        if (o.parentId !== null) expect(objects.some((p) => p.id === o.parentId)).toBe(true);
    });

    it('E. TerrainVersion history, exact sources, historical recipe and Placement survive', async () => {
      const plan = importer2.stage(P2, asJson(withBytes));
      const result = await importer2.commitAsync({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      const snaps = new TerrainVersionSnapshotRepository(db2);
      const origSnaps = new TerrainVersionSnapshotRepository(db);
      const terrain = db2
        .prepare(`SELECT id, placement_json FROM t_terrain WHERE world_map_id = ?`)
        .get(result.worldMapId) as any;
      expect(terrain.placement_json).toBe(LIVE_PLACEMENT); // live Placement
      const versions = db2
        .prepare(
          `SELECT id, version_number, source_fingerprint FROM t_terrain_version WHERE terrain_id = ? ORDER BY version_number`,
        )
        .all(terrain.id) as any[];
      expect(versions.map((v) => v.version_number)).toEqual([1, 2]);
      for (const v of versions) {
        const n = v.version_number as number;
        const orig = { id: `tv-${n}` };
        // historical Placement: values and hash identical
        const p = snaps.findPlacementSnapshot(v.id, P2)!;
        const o = origSnaps.findPlacementSnapshot(orig.id, P)!;
        expect(p.placement).toEqual(o.placement);
        expect(p.snapshotHash).toBe(o.snapshotHash);
        expect(p.capturedAsDefaultIdentity).toBe(false);
        // historical recipe: identical but for the remapped source ids; recipeId recomputed, parametersId stable
        const r = snaps.findSamplingRecipe(v.id, P2)!;
        const ro = origSnaps.findSamplingRecipe(orig.id, P)!;
        expect(r.parametersId).toBe(ro.parametersId);
        expect(r.recipeId).not.toBe(ro.recipeId);
        expect(r.recipeId).toBe(computeSamplingRecipeId(r.recipe));
        expect(r.parametersId).toBe(computeSamplingParametersId(r.recipe));
        const { assetId: a1, assetVersionId: v1, ...restNew } = r.recipe.source;
        const { assetId: a0, assetVersionId: v0, ...restOld } = ro.recipe.source;
        expect(restNew).toEqual(restOld); // sha256, size, format, bit depth, dimensions
        expect([a1, v1]).not.toEqual([a0, v0]);
        // exact pinned source: the target asset VERSION with the same SHA-256
        const src = db2
          .prepare(`SELECT * FROM t_terrain_version_source WHERE terrain_version_id = ?`)
          .get(v.id) as any;
        expect(src.source_hash_sha256).toBe(sha(n === 1 ? BYTES.h1 : BYTES.h2));
        expect(src.asset_version_id).toBe(v1);
        expect(src.source_asset_id).toBe(a1);
        const target = db2
          .prepare(`SELECT hash_sha256, asset_id FROM t_asset_version WHERE id = ?`)
          .get(src.asset_version_id) as any;
        expect(target.hash_sha256).toBe(src.source_hash_sha256);
        expect(target.asset_id).toBe(src.source_asset_id);
      }
      // the historical versions are distinct (nothing collapsed into the current state)
      const placements = versions.map((v) => snaps.findPlacementSnapshot(v.id, P2)!.placement);
      expect(placements[0]).toEqual(PLACEMENT_V1);
      expect(placements[1]).toEqual(PLACEMENT_V2);
      // the live source binding is exact too
      const live = db2
        .prepare(`SELECT * FROM t_terrain_source WHERE terrain_id = ?`)
        .get(terrain.id) as any;
      expect(live.source_hash_sha256).toBe(sha(BYTES.h2));
      expect(
        count(
          db2,
          't_asset',
          `id = '${live.source_asset_id}' AND hash_sha256 = '${sha(BYTES.h2)}'`,
        ),
      ).toBe(1);
    });

    it('two dependencies with the same bytes share one imported asset', async () => {
      const dup: any = clone(withBytes);
      dup.content.assetDependencies.push({
        ...dup.content.assetDependencies[0],
        id: 'dep-dup',
        asset_id: 'asset-twin',
        asset_version_id: 'ver-twin',
        is_current: 1,
        name: 'twin.png',
      });
      dup.content.assetBytes.push({
        id: 'dep-dup',
        encoding: 'base64',
        data: dup.content.assetBytes[0].data,
      });
      dup.content.assetReferences.push({
        ...dup.content.assetReferences[0],
        id: 'ar-twin',
        asset_id: 'asset-twin',
      });
      const plan = importer2.stage(P2, asJson(resign(dup)));
      const result = await importer2.commitAsync({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.dependencies.importedFromPackage).toBe(3);
      expect(count(db2, 't_asset')).toBe(3);
    });

    it('an unsatisfiable asset commit changes nothing and removes the prepared files', async () => {
      const before = snapshot(db2);
      port.state.failRegister = true;
      const plan = importer2.stage(P2, asJson(withBytes));
      expect(
        await codeAsync(() =>
          importer2.commitAsync({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
      expect(snapshot(db2)).toBe(before);
      expect(port.state.discarded).toBe(3);
      expect(importer2.stagedCount).toBe(1); // the staging survives: the user can retry
    });

    it('a failure AFTER assets were registered rolls the asset rows back with the map', async () => {
      db2.prepare(`DELETE FROM t_story`).run(); // the package's work does not exist here
      const before = snapshot(db2);
      const plan = importer2.stage(P2, asJson(withBytes));
      // an explicit LINK to a work that does not exist fails inside the transaction, after register()
      const planWork = importer2.getPlan(P2, plan.stagingId);
      expect(planWork.workLink?.packageWorkExistsInProject).toBe(false);
      expect(
        await codeAsync(() =>
          importer2.commitAsync({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT', workLink: { mode: 'LINK', workId: 'no-such-work' } },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
      expect(snapshot(db2)).toBe(before);
      expect(count(db2, 't_asset')).toBe(0);
    });
  });

  describe('F. asset dependencies by exact SHA-256', () => {
    let db2: BetterSqlite3Database;
    let importer2: WorldMapImportService;
    beforeEach(() => {
      db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      importer2 = new WorldMapImportService(db2);
      db2
        .prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-1', ?, 'Same film')`)
        .run(P2);
    });

    it('the exact bytes already in the target project satisfy a dependency regardless of id and name', () => {
      // same bytes, other asset ids and other names
      insertAssetWithVersions(db2, P2, {
        assetId: 'xx-1',
        name: 'renamed-hills',
        type: 'IMAGE',
        mime: 'image/png',
        versions: [
          { id: 'xv-1', number: 1, bytes: BYTES.h1 },
          { id: 'xv-2', number: 2, bytes: BYTES.h2 },
        ],
      });
      insertAssetWithVersions(db2, P2, {
        assetId: 'xx-2',
        name: 'whatever',
        type: 'MODEL_3D',
        mime: 'model/gltf-binary',
        versions: [{ id: 'xv-3', number: 1, bytes: BYTES.model }],
      });
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.dependencies.every((d) => d.status === 'EXACT_MATCH_IN_PROJECT')).toBe(true);
      expect(plan.blockers).toEqual([]);
      expect(plan.selfContained).toBe(false); // exact matches exist here, but the PACKAGE is not self-contained
      const result = importer2.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.dependencies).toEqual({ exactMatches: 3, importedFromPackage: 0 });
      expect(count(db2, 't_asset')).toBe(2); // nothing new was created
      const src = db2
        .prepare(
          `SELECT asset_version_id, source_asset_id FROM t_terrain_version_source ORDER BY source_version`,
        )
        .all() as any[];
      expect(src.map((s) => s.asset_version_id)).toEqual(['xv-1', 'xv-2']);
      expect(new Set(src.map((s) => s.source_asset_id))).toEqual(new Set(['xx-1']));
      const model = new WorldMapSpatialRepository(db2 as any)
        .loadObjects(P2, result.worldMapId!)
        .find((o) => o.kind === 'FURNITURE')!;
      expect((model.representation as any).assetVersionId).toBe('xv-3');
      expect(foreignKeyViolations(db2)).toBe(0);
    });

    it('a missing exact dependency blocks the import: only CANCEL is available and nothing is written', () => {
      insertAssetWithVersions(db2, P2, {
        assetId: 'xx-1',
        name: 'hills.png',
        type: 'IMAGE',
        mime: 'image/png',
        versions: [{ id: 'xv-2', number: 1, bytes: BYTES.h2 }],
      }); // h1 and the model are missing
      const before = snapshot(db2);
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.dependencies.map((d) => d.status).sort()).toEqual([
        'EXACT_MATCH_IN_PROJECT',
        'UNAVAILABLE',
        'UNAVAILABLE',
      ]);
      expect(plan.blockers.map((b) => b.code)).toEqual([
        'ASSET_DEPENDENCY_UNAVAILABLE',
        'ASSET_DEPENDENCY_UNAVAILABLE',
      ]);
      expect(plan.blockers.map((b) => b.sha256).sort()).toEqual(
        [sha(BYTES.h1), sha(BYTES.model)].sort(),
      );
      expect(plan.availableActions).toEqual(['CANCEL']);
      for (const action of ['IMPORT', 'RENAME']) {
        expect(
          code(() =>
            importer2.commit({
              projectId: P2,
              stagingId: plan.stagingId,
              decision: { action } as any,
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED);
      }
      expect(snapshot(db2)).toBe(before);
    });

    it('a similar asset (same name, same size, different bytes) is never substituted', () => {
      const lookalike = Buffer.from('X'.repeat(BYTES.h2.length)); // same name and size as the current heightmap
      insertAssetWithVersions(db2, P2, {
        assetId: 'xx-1',
        name: 'hills.png',
        type: 'IMAGE',
        mime: 'image/png',
        versions: [{ id: 'xv-1', number: 1, bytes: lookalike }],
      });
      insertAssetWithVersions(db2, P2, {
        assetId: 'xx-2',
        name: 'chair.glb',
        type: 'MODEL_3D',
        mime: 'model/gltf-binary',
        versions: [{ id: 'xv-3', number: 1, bytes: BYTES.model }],
      });
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.blockers.length).toBeGreaterThan(0);
      expect(plan.dependencies.find((d) => d.sha256 === sha(BYTES.h2))!.status).toBe('UNAVAILABLE');
      expect(
        code(() =>
          importer2.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED);
      expect(count(db2, 't_world_map')).toBe(0);
    });

    it('the exact bytes in ANOTHER project (or a recycled asset) never satisfy a dependency', () => {
      insertProject(db2, 'other');
      insertAssetWithVersions(db2, 'other', {
        ...HEIGHT_ASSET,
        assetId: 'o-h',
        versions: [
          { id: 'o-v1', number: 1, bytes: BYTES.h1 },
          { id: 'o-v2', number: 2, bytes: BYTES.h2 },
        ],
      });
      insertAssetWithVersions(db2, P2, {
        ...MODEL_ASSET,
        assetId: 'recycled',
        versions: [{ id: 'rv', number: 1, bytes: BYTES.model }],
      });
      db2.prepare(`UPDATE t_asset SET lifecycle_state = 'RECYCLED' WHERE id = 'recycled'`).run();
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.dependencies.every((d) => d.status === 'UNAVAILABLE')).toBe(true);
    });

    it('without an asset importer, package bytes cannot be imported: the dependency stays unavailable', async () => {
      const withBytes = await exporter.exportMapWithAssetBytes(
        MAP,
        P,
        fakeReader(),
        MAP_PACKAGE_MAX_BYTES,
      );
      const plan = importer2.stage(P2, asJson(withBytes)); // no assetPort on importer2
      expect(plan.dependencies.every((d) => d.status === 'UNAVAILABLE')).toBe(true);
      expect(plan.availableActions).toEqual(['CANCEL']);
    });

    it('corrupted or hash-mismatched bytes are rejected at staging (MAP_IMPORT_ASSET_BYTES_INVALID)', async () => {
      const withBytes: any = await exporter.exportMapWithAssetBytes(
        MAP,
        P,
        fakeReader(),
        MAP_PACKAGE_MAX_BYTES,
      );
      const flip = (mutate: (p: any) => void): string => {
        const p = clone(withBytes);
        mutate(p);
        return asJson(resign(p)); // integrity is valid; only the bytes are wrong
      };
      const same = BYTES.h1.length;
      expect(
        code(() =>
          importer2.stage(
            P2,
            flip(
              (p) =>
                (p.content.assetBytes[0].data = Buffer.from('Z'.repeat(same)).toString('base64')),
            ),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_ASSET_BYTES_INVALID);
      // wrong declared SHA-256 for correct bytes
      expect(
        code(() =>
          importer2.stage(
            P2,
            flip((p) => {
              const dep = p.content.assetDependencies[0];
              const old = dep.sha256;
              const neu = sha('different');
              dep.sha256 = neu;
              for (const s of ['terrainSources', 'terrainVersionSources'])
                for (const r of p.content[s])
                  if (r.source_hash_sha256 === old) r.source_hash_sha256 = neu;
              for (const r of p.content.terrainVersionRecipes) {
                const j = JSON.parse(r.recipe_json);
                if (j.source.sha256 === old) j.source.sha256 = neu;
                r.recipe_json = JSON.stringify(j);
              }
            }),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_ASSET_BYTES_INVALID);
      // tampering without re-signing is an integrity failure
      const tampered = clone(withBytes);
      tampered.content.assetBytes[0].data = Buffer.from('Z'.repeat(same)).toString('base64');
      expect(code(() => importer2.stage(P2, asJson(tampered)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
    });

    it('tampered recipe identifiers and Placement hashes are rejected', () => {
      const bad = clone(exportPkg());
      bad.content.terrainVersionRecipes[0].recipe_id = 'f'.repeat(64);
      expect(code(() => importer2.stage(P2, asJson(resign(bad))))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
      const bad2 = clone(exportPkg());
      bad2.content.terrainVersionPlacements[0].origin_east = 999;
      expect(code(() => importer2.stage(P2, asJson(resign(bad2))))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
    });
  });

  // ---- G ----------------------------------------------------------------------------------------------

  describe('G. work association', () => {
    let db2: BetterSqlite3Database;
    let importer2: WorldMapImportService;
    beforeEach(() => {
      db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      importer2 = new WorldMapImportService(db2);
      // dependencies are satisfied by the exact bytes already present
      insertAssetWithVersions(db2, P2, {
        ...HEIGHT_ASSET,
        assetId: 'hh',
        versions: [
          { id: 'hv1', number: 1, bytes: BYTES.h1 },
          { id: 'hv2', number: 2, bytes: BYTES.h2 },
        ],
      });
      insertAssetWithVersions(db2, P2, {
        ...MODEL_ASSET,
        assetId: 'mm',
        versions: [{ id: 'mv1', number: 1, bytes: BYTES.model }],
      });
    });

    it('the same work (same id) in the target project is linked automatically, deterministically', () => {
      db2
        .prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-1', ?, 'Same film')`)
        .run(P2);
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.workLink).toMatchObject({
        packageWork: { workId: 'story-1', title: 'My film' },
        packageWorkExistsInProject: true,
        existingLink: null,
        resolutionRequiredFor: [],
      });
      const result = importer2.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.workLink).toEqual({ outcome: 'LINKED_FROM_PACKAGE', workId: 'story-1' });
      expect(
        new WorldMapWorkLinkRepository(db2 as any).findByWorldMap(result.worldMapId!, P2)?.workId,
      ).toBe('story-1');
    });

    it('a work that does not exist in the target requires an explicit resolution (never dropped, never invented)', () => {
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.workLink).toMatchObject({
        packageWorkExistsInProject: false,
        resolutionRequiredFor: ['IMPORT', 'RENAME', 'OVERWRITE'],
      });
      const before = snapshot(db2);
      expect(
        code(() =>
          importer2.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_WORK_LINK_UNRESOLVED);
      expect(snapshot(db2)).toBe(before);
      // PACKAGE is invalid when the work does not exist; KEEP_EXISTING is invalid for a new map
      for (const workLink of [
        { mode: 'PACKAGE' },
        { mode: 'KEEP_EXISTING' },
        { mode: 'LINK', workId: 'ghost' },
        { mode: 'WHATEVER' },
        { mode: 'LINK' },
      ]) {
        expect(
          code(() =>
            importer2.commit({
              projectId: P2,
              stagingId: plan.stagingId,
              decision: { action: 'IMPORT', workLink } as any,
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
      }
      expect(snapshot(db2)).toBe(before);
      // explicit: no link at all
      const none = importer2.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
      });
      expect(none.workLink).toEqual({ outcome: 'NO_LINK', workId: null });
      expect(count(db2, 't_world_map_work_link')).toBe(0);
    });

    it('an explicit LINK attaches the map to the chosen existing work', () => {
      db2
        .prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-x', ?, 'Other film')`)
        .run(P2);
      const plan = importer2.stage(P2, asJson(exportPkg()));
      expect(plan.workLink!.candidates).toEqual([{ workId: 'story-x', title: 'Other film' }]);
      const result = importer2.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT', workLink: { mode: 'LINK', workId: 'story-x' } },
      });
      expect(result.workLink).toEqual({ outcome: 'LINKED_TO_CHOSEN_WORK', workId: 'story-x' });
      expect(
        new WorldMapWorkLinkRepository(db2 as any).findByWorldMap(result.worldMapId!, P2)?.workId,
      ).toBe('story-x');
    });

    it('OVERWRITE of a map that has another work link needs an explicit choice; each choice is honoured', () => {
      const target = (mode: object) => {
        const d = createMigratedProjectDb();
        insertProject(d, P);
        seedRichMap(d); // same ids as the package: an id conflict -> OVERWRITE
        d.prepare(
          `INSERT INTO t_story (id, project_id, title) VALUES ('story-2', ?, 'Second film')`,
        ).run(P);
        const link = new WorldMapWorkLinkRepository(d);
        link.deleteByWorldMap(MAP, P);
        link.create(P, MAP, 'story-2'); // the existing map belongs to ANOTHER work
        const imp = new WorldMapImportService(d);
        const plan = imp.stage(P, asJson(exportPkg()));
        expect(plan.workLink).toMatchObject({
          existingLink: { workId: 'story-2', title: 'Second film' },
          packageWorkExistsInProject: true,
        });
        expect(plan.workLink!.resolutionRequiredFor).toContain('OVERWRITE');
        const confirm = imp.requestOverwriteConfirmation(P, plan.stagingId);
        expect(
          code(() =>
            imp.commit({
              projectId: P,
              stagingId: plan.stagingId,
              decision: { action: 'OVERWRITE', confirmToken: confirm.confirmToken },
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_WORK_LINK_UNRESOLVED);
        const token = imp.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
        const result = imp.commit({
          projectId: P,
          stagingId: plan.stagingId,
          decision: { action: 'OVERWRITE', confirmToken: token, workLink: mode } as any,
        });
        return { result, link: link.findByWorldMap(MAP, P)?.workId ?? null };
      };
      expect(target({ mode: 'KEEP_EXISTING' })).toMatchObject({
        link: 'story-2',
        result: { workLink: { outcome: 'KEPT_EXISTING', workId: 'story-2' } },
      });
      expect(target({ mode: 'PACKAGE' })).toMatchObject({
        link: 'story-1',
        result: { workLink: { outcome: 'LINKED_FROM_PACKAGE' } },
      });
      expect(target({ mode: 'NONE' })).toMatchObject({
        link: null,
        result: { workLink: { outcome: 'NO_LINK' } },
      });
      expect(target({ mode: 'LINK', workId: 'story-2' })).toMatchObject({
        link: 'story-2',
        result: { workLink: { outcome: 'LINKED_TO_CHOSEN_WORK' } },
      });
    });

    it('a legacy 1.0.0 package carries no work association: workLink does not apply', () => {
      const legacy = toLegacyPackage(exportPkg());
      const plan = importer2.stage(P2, asJson(legacy));
      expect(plan.workLink).toBeNull();
      expect(
        code(() =>
          importer2.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT', workLink: { mode: 'NONE' } } as any,
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
    });
  });

  // ---- H ----------------------------------------------------------------------------------------------

  describe('H. overwrite and replacedBackup', () => {
    function changedPackage(): any {
      const pkg: any = clone(exportPkg());
      pkg.content.map.description = 'overwritten';
      pkg.content.spatialObjects = pkg.content.spatialObjects.filter((o: any) => o.name === 'Rock');
      pkg.content.spatialObjects[0].parent_id = null;
      pkg.content.terrainVersions = [];
      pkg.content.terrainVersionSources = [];
      pkg.content.terrainVersionRecipes = [];
      pkg.content.terrainVersionPlacements = [];
      pkg.content.workLinks = [];
      pkg.content.assetDependencies = pkg.content.assetDependencies.filter(
        (d: any) => d.asset_id === 'asset-h' && d.is_current === 1,
      );
      pkg.content.terrainSources = pkg.content.terrainSources.filter(() => true);
      return resign(pkg);
    }

    it('replacedBackup is absent (null) unless overwriting; a payload on overwrite; never synthesized', () => {
      const first = commitRename(importer, P, exportPkg());
      expect(first.replacedBackup).toBeNull();
      const plan = importer.stage(P, asJson(changedPackage()));
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      const before = exporter.exportMap(MAP, P);
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token, workLink: { mode: 'KEEP_EXISTING' } },
      });
      expect(result.status).toBe('OVERWRITTEN');
      const backup = result.replacedBackup as MapPackageV11;
      expect(backup).not.toBeNull();
      expect(backup.manifest.schemaVersion).toBe('1.1.0');
      // lossless: the exact content that was replaced (history, scene, placement, work, dependencies)
      expect(canonicalStringify(backup.content)).toBe(canonicalStringify(before.content));
      expect(backup.content.spatialObjects).toHaveLength(7);
      expect(backup.content.terrainVersions).toHaveLength(2);
      expect(backup.content.workLinks).toHaveLength(1);
      // the map now holds the package content (scene replaced as a unit)
      const after: any = exporter.exportMap(MAP, P);
      expect(after.content.spatialObjects.map((o: any) => o.name)).toEqual(['Rock']);
      expect(after.content.terrainVersions).toEqual([]);
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('an EMPTY backup is a package, not null: overwriting a map without history, scene or work', () => {
      insertWorldMap(db, { id: 'wm-empty', projectId: P, name: 'Empty' });
      const pkg: any = clone(exporter.exportMap('wm-empty', P));
      pkg.content.map.description = 'filled';
      const plan = importer.stage(P, asJson(resign(pkg)));
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token },
      });
      const backup = result.replacedBackup as any;
      expect(backup).not.toBeNull();
      expect(backup.content.spatialObjects).toEqual([]);
      expect(backup.content.terrainVersions).toEqual([]);
      expect(backup.content.workLinks).toEqual([]);
      expect(backup.content.assetBytes).toEqual([]);
      expect(isMapPackageV11(backup)).toBe(true);
    });

    it('the replaced map is restored completely by importing its backup', () => {
      const original = exportPkg();
      const plan = importer.stage(P, asJson(changedPackage()));
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token, workLink: { mode: 'KEEP_EXISTING' } },
      });
      const restore = importer.stage(P, asJson(result.replacedBackup));
      const token2 = importer.requestOverwriteConfirmation(P, restore.stagingId).confirmToken;
      importer.commit({
        projectId: P,
        stagingId: restore.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token2 },
      });
      expect(fingerprint(exporter.exportMap(MAP, P))).toEqual(fingerprint(original));
      expect(new WorldMapSpatialRepository(db as any).loadObjects(P, MAP)).toHaveLength(7);
    });

    it('overwrite tells the user what the 1.1.0-only content it replaces is', () => {
      const plan = importer.stage(P, asJson(changedPackage()));
      const confirm = importer.requestOverwriteConfirmation(P, plan.stagingId);
      expect(confirm.willReplaceAdded).toMatchObject({
        spatialObjects: 7,
        terrainVersions: 2,
        workLinks: 1,
      });
    });

    it('a legacy 1.0.0 overwrite leaves what it does not carry (scene, work link) untouched', () => {
      const legacy: any = toLegacyPackage(exportPkg());
      legacy.content.map.description = 'legacy overwrite';
      const signed = resign(legacy);
      const plan = importer.stage(P, asJson(signed));
      expect(plan.notCarriedByVersion).toEqual(
        expect.arrayContaining([
          'spatialObjects',
          'terrainVersions',
          'workLinks',
          'assetDependencies',
        ]),
      );
      expect(plan.dependencies).toEqual([]);
      expect(plan.selfContained).toBeNull();
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token },
      });
      expect(result.workLink.outcome).toBe('NOT_APPLICABLE');
      expect(new WorldMapSpatialRepository(db as any).loadObjects(P, MAP)).toHaveLength(7); // the scene is NOT invented away
      expect(new WorldMapWorkLinkRepository(db as any).findByWorldMap(MAP, P)?.workId).toBe(
        'story-1',
      );
      expect((result.replacedBackup as MapPackageV11).content.spatialObjects).toHaveLength(7); // and the backup carries it
    });
  });

  // ---- I ----------------------------------------------------------------------------------------------

  describe('I. version handling and malformed packages', () => {
    it('a legacy 1.0.0 package still imports, interpreted by its actual contents', () => {
      const legacy = toLegacyPackage(exportPkg());
      expect(legacy.manifest.schemaVersion).toBe('1.0.0');
      expect(isMapPackageV11(legacy)).toBe(false);
      const plan = importer.stage(P, asJson(legacy));
      expect(plan.source.schemaVersion).toBe('1.0.0');
      expect(plan.addedCounts).toEqual({
        terrainVersions: 0,
        terrainVersionSources: 0,
        terrainVersionRecipes: 0,
        terrainVersionPlacements: 0,
        spatialObjects: 0,
        workLinks: 0,
        assetDependencies: 0,
        assetBytes: 0,
      });
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      expect(result.addedCounts).toMatchObject({ spatialObjects: 0, terrainVersions: 0 });
      // nothing was invented for the copy: no scene, no versions, no work link, identity Placement
      expect(count(db, 't_world_map_spatial_object', `world_map_id = '${result.worldMapId}'`)).toBe(
        0,
      );
      expect(
        count(
          db,
          't_terrain_version',
          `terrain_id IN (SELECT id FROM t_terrain WHERE world_map_id = '${result.worldMapId}')`,
        ),
      ).toBe(0);
      expect(
        (
          db
            .prepare(`SELECT placement_json FROM t_terrain WHERE world_map_id = ?`)
            .get(result.worldMapId) as any
        ).placement_json,
      ).toBeNull();
    });

    it('unsupported versions are rejected and a 1.1.0 package is never downgraded', () => {
      for (const version of ['1.2.0', '2.0.0', '0.9.0']) {
        const p = clone(exportPkg());
        p.manifest.schemaVersion = version;
        expect(code(() => importer.stage(P, asJson(p)))).toBe(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_SCHEMA_UNSUPPORTED,
        );
      }
      // a 1.1.0 package relabelled 1.0.0 does not pass as legacy: its added sections are unknown there
      const relabelled = clone(exportPkg());
      relabelled.manifest.schemaVersion = '1.0.0';
      expect(code(() => importer.stage(P, asJson(relabelled)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
      );
    });

    it('rejects an invalid spatial hierarchy: parent kind, cycle, unknown parent, bad transform', () => {
      const mut = (fn: (p: any) => void): string => {
        const p = clone(exportPkg());
        fn(p);
        return asJson(resign(p));
      };
      const objects = (p: any) => p.content.spatialObjects;
      const chair = (p: any) => objects(p).find((o: any) => o.name === 'Chair');
      const building = (p: any) => objects(p).find((o: any) => o.name === 'House');
      expect(
        code(() =>
          importer.stage(
            P,
            mut((p) => (chair(p).parent_id = building(p).id)),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(
        code(() =>
          importer.stage(
            P,
            mut((p) => (building(p).parent_id = chair(p).id)),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(
        code(() =>
          importer.stage(
            P,
            mut((p) => (chair(p).parent_id = 'ghost')),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(
        code(() =>
          importer.stage(
            P,
            mut((p) => (chair(p).rot_pitch = 95)),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(
        code(() =>
          importer.stage(
            P,
            mut((p) => (chair(p).size_x = 0)),
          ),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(count(db, 't_world_map')).toBe(1);
    });

    it('a package whose objects arrive children-first still imports with the right parents', () => {
      const p = clone(exportPkg());
      p.content.spatialObjects.reverse();
      const result = commitRename(importer, P, resign(p));
      const objects = new WorldMapSpatialRepository(db).loadObjects(P, result.worldMapId!);
      const chair = objects.find((o) => o.name === 'Chair')!;
      const room = objects.find((o) => o.id === chair.parentId)!;
      expect(room.name).toBe('Kitchen');
      expect(objects.find((o) => o.id === room.parentId)!.name).toBe('Ground floor');
    });

    it('rejects structurally invalid 1.1.0 content with MAP_IMPORT_INVALID (no partial state)', () => {
      const before = snapshot(db);
      for (const mutate of [
        (p: any) => delete p.content.spatialObjects,
        (p: any) => (p.content.terrainVersions[0].terrain_id = 'ghost'),
        (p: any) => (p.content.assetDependencies[0].sha256 = 'nope'),
        (p: any) => p.content.workLinks.push({ ...p.content.workLinks[0], id: 'wl-2' }),
        (p: any) => (p.content.terrainVersionSources[0].asset_version_id = 'ghost'),
      ]) {
        const p = clone(exportPkg());
        mutate(p);
        expect(code(() => importer.stage(P, asJson(resign(p))))).toBe(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
        );
      }
      expect(snapshot(db)).toBe(before);
    });
  });

  // ---- J ----------------------------------------------------------------------------------------------

  describe('J. isolation and atomicity', () => {
    it('a staged import belongs to its project; another project can neither see nor commit it', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(code(() => importer.getPlan(P2, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      );
      expect(
        code(() =>
          importer.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'CANCEL' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
      expect(code(() => importer.stage('ghost-project', asJson(exportPkg())))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
      );
    });

    it('imported rows belong to the target project only; the source project is untouched', () => {
      const before = JSON.stringify([
        db
          .prepare(`SELECT * FROM t_world_map_spatial_object WHERE project_id = ? ORDER BY id`)
          .all(P),
        db.prepare(`SELECT * FROM t_terrain_version WHERE project_id = ? ORDER BY id`).all(P),
      ]);
      const result = commitRename(importer, P, exportPkg());
      expect(count(db, 't_world_map_spatial_object', `project_id = '${P2}'`)).toBe(0);
      const after = JSON.stringify([
        db
          .prepare(
            `SELECT * FROM t_world_map_spatial_object WHERE project_id = ? AND world_map_id = ? ORDER BY id`,
          )
          .all(P, MAP),
        db
          .prepare(
            `SELECT * FROM t_terrain_version WHERE project_id = ? AND terrain_id = 't-1' ORDER BY id`,
          )
          .all(P),
      ]);
      expect(after).toBe(JSON.stringify([JSON.parse(before)[0], JSON.parse(before)[1]]));
      expect(result.worldMapId).toBeTruthy();
    });

    it('a failure in the middle of a 1.1.0 import leaves no partial data', () => {
      const before = snapshot(db);
      const pkg: any = clone(exportPkg());
      // two pinned sources of one version that resolve to the same asset: the structural parser accepts it,
      // the database UNIQUE (terrain_version_id, source_asset_id) rejects it in the middle of the import
      pkg.content.terrainVersionSources.push({
        ...pkg.content.terrainVersionSources[0],
        id: 'tvs-dup',
      });
      const plan = importer.stage(P, asJson(resign(pkg)));
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'RENAME' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
      expect(snapshot(db)).toBe(before);
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('a failure during OVERWRITE restores the old map completely (scene, history, link)', () => {
      const before = snapshot(db);
      const pkg: any = clone(exportPkg());
      pkg.content.terrainVersionSources.push({
        ...pkg.content.terrainVersionSources[0],
        id: 'tvs-dup',
      });
      const plan = importer.stage(P, asJson(resign(pkg)));
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken: token },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
      expect(snapshot(db)).toBe(before);
    });
  });

  // ---- K ----------------------------------------------------------------------------------------------

  describe('K. glTF companion files: no false self-contained claim (CR-08 L2)', () => {
    const DATA_BUFFER = 'data:application/octet-stream;base64,AAAAAAAAAAA=';
    const gltfBytes = (doc: object): Buffer =>
      Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...doc }));
    const EMBEDDED = gltfBytes({
      buffers: [{ uri: DATA_BUFFER, byteLength: 8 }],
      images: [{ uri: 'data:image/png;base64,iVBORw0KGgo=' }],
    });
    const EXTERNAL_BUFFER = gltfBytes({ buffers: [{ uri: 'chair.bin', byteLength: 2048 }] });
    const EXTERNAL_IMAGE = gltfBytes({
      buffers: [{ uri: DATA_BUFFER, byteLength: 8 }],
      images: [{ uri: 'wood.png' }],
    });

    /** Make the seeded model asset (the chair the scene refers to) this glTF document. */
    function setModel(
      d: BetterSqlite3Database,
      bytes: Buffer,
      name = 'chair.gltf',
      mime = 'model/gltf+json',
    ): ReadonlyMap<string, Buffer> {
      d.prepare(
        `UPDATE t_asset SET name = ?, mime_type = ?, size_bytes = ?, hash_sha256 = ? WHERE id = 'asset-m'`,
      ).run(name, mime, bytes.length, sha(bytes));
      d.prepare(
        `UPDATE t_asset_version SET hash_sha256 = ?, size_bytes = ?, mime_type = ? WHERE id = 'ver-m1'`,
      ).run(sha(bytes), bytes.length, mime);
      return new Map([...bytesByVersion, ['ver-m1', bytes]]);
    }
    async function failureOf(
      promise: Promise<unknown>,
    ): Promise<{ code: string; message: string }> {
      try {
        await promise;
      } catch (e) {
        if (e instanceof HairuiboError) return { code: e.code, message: e.message };
        throw e;
      }
      throw new Error('expected a HairuiboError');
    }
    const exportWithBytes = (map: ReadonlyMap<string, Buffer>): Promise<MapPackageV11> =>
      exporter.exportMapWithAssetBytes(MAP, P, fakeReader(map), MAP_PACKAGE_MAX_BYTES);

    /** A destination project whose importer can register assets from the package bytes. */
    function destinationWithAssetPort(): {
      db2: BetterSqlite3Database;
      importer2: WorldMapImportService;
      port: FakeImporter;
    } {
      const db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      db2
        .prepare(`INSERT INTO t_story (id, project_id, title) VALUES ('story-1', ?, 'Same film')`)
        .run(P2);
      const port = fakeImporter();
      return {
        db2,
        port,
        importer2: new WorldMapImportService(db2, { assetPort: { importer: port } }),
      };
    }

    /** A valid self-contained package whose model bytes were replaced by `bytes` (and re-signed): a foreign/forged file. */
    async function packageWithModelBytes(bytes: Buffer): Promise<any> {
      const good: any = clone(await exportWithBytes(setModel(db, EMBEDDED)));
      const dep = good.content.assetDependencies.find((d: any) => d.name === 'chair.gltf');
      const row = good.content.assetBytes.find((b: any) => b.id === dep.id);
      dep.sha256 = sha(bytes);
      dep.size_bytes = bytes.length;
      row.data = bytes.toString('base64');
      return good;
    }

    it('1+5. a glTF with embedded data URIs and every byte verified exports self-contained and imports as self-contained', async () => {
      const pkg = await exportWithBytes(setModel(db, EMBEDDED));
      expect(JSON.parse(pkg.manifest.metadata!)).toMatchObject({
        selfContained: true,
        assetDependencyCount: 3,
        assetBytesIncludedCount: 3,
      });
      expect(pkg.content.assetDependencies.every((d: any) => d.bytes_included === 1)).toBe(true);
      const plan = importer.stage(P2, asJson(pkg));
      expect(plan.selfContained).toBe(true);
      expect(plan.completenessIssues).toBeUndefined();
    });

    it('2. a glTF with an external buffer cannot be exported with asset files: an actionable error, nothing written', async () => {
      const readable = setModel(db, EXTERNAL_BUFFER);
      const before = snapshot(db);
      const failure = await failureOf(exportWithBytes(readable));
      expect(failure.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE);
      expect(failure.message).toContain('chair.gltf');
      expect(failure.message).toContain('chair.bin');
      expect(failure.message).toContain('.glb'); // says what to do instead
      expect(snapshot(db)).toBe(before);
    });

    it('3. a glTF with an external image cannot be exported with asset files either', async () => {
      const failure = await failureOf(exportWithBytes(setModel(db, EXTERNAL_IMAGE)));
      expect(failure.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE);
      expect(failure.message).toContain('wood.png');
    });

    it('the export WITHOUT asset files stays possible and honest for such a map (never self-contained)', () => {
      setModel(db, EXTERNAL_BUFFER);
      const pkg = exportPkg();
      expect(JSON.parse(pkg.manifest.metadata!)).toMatchObject({
        selfContained: false,
        assetDependencyCount: 3,
        assetBytesIncludedCount: 0,
      });
      expect(pkg.content.assetBytes).toEqual([]);
      expect(importer.stage(P, asJson(pkg)).selfContained).toBe(false);
    });

    it('a model that is not a readable glTF (a damaged or foreign file named .gltf) has no references to follow: the package stays self-contained', async () => {
      const pkg = await exportWithBytes(setModel(db, Buffer.from('not a json document')));
      expect(JSON.parse(pkg.manifest.metadata!).selfContained).toBe(true);
      expect(importer.stage(P2, asJson(pkg)).completenessIssues).toBeUndefined();
    });

    it('6+8. a package that DECLARES itself self-contained but carries a glTF with an external buffer is classified by its content, not trusted', async () => {
      const forged = resign(await packageWithModelBytes(EXTERNAL_BUFFER));
      expect(JSON.parse(forged.manifest.metadata).selfContained).toBe(true); // the claim
      const { importer2 } = destinationWithAssetPort();
      const plan = importer2.stage(P2, asJson(forged));
      expect(plan.selfContained).toBe(false); // the classification
      expect(plan.completenessIssues).toHaveLength(2);
      expect(plan.completenessIssues![0]).toContain('declares itself self-contained');
      expect(plan.completenessIssues![1]).toContain('chair.gltf');
      expect(plan.completenessIssues![1]).toContain('chair.bin');
      expect(plan.availableActions).toContain('IMPORT'); // classified, not rejected
      expect(plan.dependencies.every((d) => d.status === 'BYTES_IN_PACKAGE')).toBe(true);
    });

    it('7. a package that honestly declares itself NOT self-contained gets the same classification without the contradiction sentence', async () => {
      const forged = await packageWithModelBytes(EXTERNAL_IMAGE);
      forged.manifest.metadata = JSON.stringify({
        ...JSON.parse(forged.manifest.metadata),
        selfContained: false,
      });
      const plan = importer.stage(P2, asJson(resign(forged)));
      expect(plan.selfContained).toBe(false);
      expect(plan.completenessIssues).toHaveLength(1);
      expect(plan.completenessIssues![0]).toContain('wood.png');
    });

    it('such a classified package imports completely (the model asset arrives as its own bytes; nothing is dropped)', async () => {
      const { db2, importer2, port } = destinationWithAssetPort();
      const forged = resign(await packageWithModelBytes(EXTERNAL_BUFFER));
      const plan = importer2.stage(P2, asJson(forged));
      const result = await importer2.commitAsync({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.status).toBe('IMPORTED');
      expect(result.dependencies).toEqual({ exactMatches: 0, importedFromPackage: 3 });
      expect(port.state.registered).toContain(sha(EXTERNAL_BUFFER));
      expect(foreignKeyViolations(db2)).toBe(0);
    });

    it('9. packages without glTF dependencies and genuine 1.0.0 packages are unaffected', async () => {
      const plain = await exportWithBytes(bytesByVersion); // the seeded "chair.glb" is not a readable glTF
      expect(JSON.parse(plain.manifest.metadata!).selfContained).toBe(true);
      expect(importer.stage(P2, asJson(plain)).completenessIssues).toBeUndefined();
      const legacy = importer.stage(P, asJson(toLegacyPackage(exportPkg())));
      expect(legacy.selfContained).toBeNull();
      expect(legacy.completenessIssues).toBeUndefined();
    });
  });

  // ---- L ----------------------------------------------------------------------------------------------

  describe('L. the backup of an overwritten map is a package that can be saved and imported again (CR-08 L3)', () => {
    function replacingPackage(): any {
      const pkg: any = clone(exportPkg());
      pkg.content.map.description = 'overwritten';
      pkg.content.spatialObjects = pkg.content.spatialObjects.filter((o: any) => o.name === 'Rock');
      pkg.content.spatialObjects[0].parent_id = null;
      pkg.content.terrainVersions = [];
      pkg.content.terrainVersionSources = [];
      pkg.content.terrainVersionRecipes = [];
      pkg.content.terrainVersionPlacements = [];
      pkg.content.workLinks = [];
      pkg.content.assetDependencies = pkg.content.assetDependencies.filter(
        (d: any) => d.asset_id === 'asset-h' && d.is_current === 1,
      );
      return resign(pkg);
    }
    function overwrite(): {
      before: MapPackageV11;
      result: ReturnType<WorldMapImportService['commit']>;
    } {
      const before = exporter.exportMap(MAP, P);
      const plan = importer.stage(P, asJson(replacingPackage()));
      const token = importer.requestOverwriteConfirmation(P, plan.stagingId).confirmToken;
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token, workLink: { mode: 'KEEP_EXISTING' } },
      });
      return { before, result };
    }

    it('1. the replaced content comes back as a complete 1.1.0 package that validates exactly as an import would', () => {
      const { before, result } = overwrite();
      const backup = result.replacedBackup as MapPackageV11;
      const checked = importer.validatePackage(P, JSON.stringify(backup));
      expect(checked).toEqual({
        contentHash: before.integrity.contentHash, // exactly what was replaced
        schemaVersion: '1.1.0',
        mapName: 'Realm',
      });
      expect(backup.content.spatialObjects).toHaveLength(7);
      expect(backup.content.terrainVersions).toHaveLength(2);
    });

    it('5+6. the saved text imports again and restores the replaced map completely: spatial objects, terrain history, placements, recipes, dependencies, work link', () => {
      const { before, result } = overwrite();
      const saved = JSON.stringify(result.replacedBackup); // exactly what the file holds
      const again = commitRename(importer, P, JSON.parse(saved), { newName: 'Restored' });
      const copy = exporter.exportMap(again.worldMapId!, P);
      expect(fingerprint(copy)).toEqual(fingerprint(before));
      expect(copy.content.spatialObjects).toHaveLength(7);
      expect(copy.content.terrainVersions).toHaveLength(2);
      expect(copy.content.terrainVersionRecipes).toHaveLength(2);
      expect(copy.content.terrainVersionPlacements).toHaveLength(2);
      expect(copy.content.assetDependencies).toHaveLength(3);
      expect(copy.content.workLinks).toHaveLength(1);
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('a damaged or altered backup is refused before anything is saved (integrity, JSON)', () => {
      const { result } = overwrite();
      const altered: any = clone(result.replacedBackup);
      altered.content.map.name = 'Somebody else';
      expect(code(() => importer.validatePackage(P, asJson(altered)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
      expect(code(() => importer.validatePackage(P, 'not a package'))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
      );
    });

    it('validating writes nothing and stages nothing', () => {
      const { result } = overwrite();
      const before = snapshot(db);
      importer.validatePackage(P, JSON.stringify(result.replacedBackup));
      expect(snapshot(db)).toBe(before);
    });

    it('4. no backup exists when the operation did not overwrite a map', () => {
      expect(commitRename(importer, P, exportPkg()).replacedBackup).toBeNull();
    });
  });
});

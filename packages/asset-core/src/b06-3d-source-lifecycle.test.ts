/**
 * M08-B06: 3D / Heightmap Source Bindings — Project Lifecycle Tests
 *
 * B06 persists source bindings as t_asset_reference rows
 * (domainType = targetType = WORLD_MAP, roles MODEL_3D_SOURCE / HEIGHTMAP_SOURCE)
 * with an ID-free descriptor in `context`. These tests prove — instead of
 * assuming — that the existing M04/B05 lifecycle contributors handle them:
 *
 * A. Clone: projectId / WorldMapId / assetId / referenceId remapped, zero source-ID leak
 * B. Import-as-copy: same guarantees
 * C. Backup / Restore: bindings + descriptors recoverable, IDs stable
 * D. Relocate: IDs unchanged, content re-resolved under the new root
 * E. Delete: binding removal never deletes the original Asset; reference protection holds
 * Every scenario ends with PRAGMA foreign_key_check = 0 and no orphan references.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { WorldMap3DImportService, WorldMap2DImportService } from '@hairuibo/database';
import { WORLD_MAP_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { buildGlb, buildPng } from '@hairuibo/world-map-core/src/test-helpers/map-3d-fixtures';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import {
  AssetCloneContributor,
  AssetImportContributor,
  AssetBackupContributor,
  AssetRestoreContributor,
  verifyAssetHealthAfterRelocate,
  verifyForeignKeyIntegrity,
} from './asset-project-lifecycle-contributor';
import { AssetService } from './asset-service';

// ---- Setup ----

let db: BetterSqlite3Database;
let projectRoot: string;

/** Full B01 t_world_map + t_project, created before the shared asset schema */
function createSchema(target: BetterSqlite3Database): void {
  target.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'film',
      storage_path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS t_world_map (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      coord_system TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json TEXT,
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
  `);
  createAssetTables(target);
}

interface SourceProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly glbAssetId: string;
  readonly heightmapAssetId: string;
  readonly backgroundAssetId: string;
  readonly modelRefId: string;
  readonly heightmapRefId: string;
  readonly backgroundRefId: string;
}

function registerAsset(
  target: BetterSqlite3Database,
  projectId: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
  type: string,
): string {
  const id = randomUUID();
  const relPath = `assets/${fileName}`;
  writeFileSync(join(projectRoot, relPath), bytes);
  target
    .prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'HEALTHY')`,
    )
    .run(
      id,
      projectId,
      type,
      fileName,
      mimeType,
      relPath,
      bytes.length,
      createHash('sha256').update(bytes).digest('hex'),
    );
  return id;
}

function service(target: BetterSqlite3Database = db, root = projectRoot): WorldMap3DImportService {
  return new WorldMap3DImportService(target as any, { projectRoot: root });
}

/** Project with a WorldMap bound to a GLB model, a heightmap and a B05 background */
function seedSourceProject(): SourceProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'Source', ?)`).run(
    projectId,
    projectRoot,
  );
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'Continent')`).run(
    worldMapId,
    projectId,
  );

  const glbAssetId = registerAsset(
    db,
    projectId,
    'terrain-model.glb',
    buildGlb(),
    'model/gltf-binary',
    'OTHER',
  );
  const heightmapAssetId = registerAsset(
    db,
    projectId,
    'terrain-height.png',
    buildPng({ width: 33, height: 33, bitDepth: 16 }),
    'image/png',
    'IMAGE',
  );
  const backgroundAssetId = registerAsset(db, projectId, 'floor-plan.png', buildPng(), 'image/png', 'IMAGE'); // prettier-ignore

  const svc = service();
  const model = svc.bindSource({ projectId, worldMapId, assetId: glbAssetId });
  const heightmap = svc.bindSource({ projectId, worldMapId, assetId: heightmapAssetId });
  const background = new WorldMap2DImportService(db as any).bindExistingAssetAsBackground({
    projectId,
    worldMapId,
    assetId: backgroundAssetId,
  });

  return {
    projectId,
    worldMapId,
    glbAssetId,
    heightmapAssetId,
    backgroundAssetId,
    modelRefId: model.referenceId,
    heightmapRefId: heightmap.referenceId,
    backgroundRefId: background.referenceId,
  };
}

/** Serialize every row of every table (for ID-leak scanning) */
function dumpDatabase(target: BetterSqlite3Database, exclude: readonly string[] = []): string {
  const tables = target
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => String(r['name']))
    .filter((t) => !exclude.includes(t));
  return JSON.stringify(tables.map((t) => target.prepare(`SELECT * FROM ${t}`).all()));
}

function sourceIds(source: SourceProject): string[] {
  return [
    source.projectId,
    source.worldMapId,
    source.glbAssetId,
    source.heightmapAssetId,
    source.backgroundAssetId,
    source.modelRefId,
    source.heightmapRefId,
    source.backgroundRefId,
  ];
}

function expectNoOrphans(target: BetterSqlite3Database): void {
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b06')).not.toThrow();
  const orphanAssetRefs = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_asset_reference WHERE asset_id NOT IN (SELECT id FROM t_asset)`,
    )
    .get() as { c: number };
  const orphanMapRefs = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_asset_reference WHERE domain_type = 'WORLD_MAP' AND target_id NOT IN (SELECT id FROM t_world_map)`,
    )
    .get() as { c: number };
  expect(orphanAssetRefs.c).toBe(0);
  expect(orphanMapRefs.c).toBe(0);
}

/** Verify the remapped copy is fully usable through the B06 service */
function expectRemappedCopy(source: SourceProject, targetProjectId: string): void {
  const worldMaps = db.prepare(`SELECT id, project_id FROM t_world_map`).all();
  expect(worldMaps).toHaveLength(1);
  const newWorldMapId = String(worldMaps[0]?.['id']);
  expect(newWorldMapId).not.toBe(source.worldMapId);
  expect(worldMaps[0]?.['project_id']).toBe(targetProjectId);

  const svc = service();
  const bindings = svc.listSourceBindings(newWorldMapId, targetProjectId);
  expect(bindings.map((b) => b.role).sort()).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE']);

  const assets = db
    .prepare(`SELECT id FROM t_asset`)
    .all()
    .map((r) => String(r['id']));
  for (const b of bindings) {
    expect(b.worldMapId).toBe(newWorldMapId);
    expect(assets).toContain(b.assetId);
    expect(b.descriptor.sourceAssetId).toBe(b.assetId);
    expect(sourceIds(source)).not.toContain(b.assetId);
    expect(sourceIds(source)).not.toContain(b.referenceId);
    // Content still resolves via the remapped Asset record and matches its hash
    expect(svc.inspectSource({ projectId: targetProjectId, assetId: b.assetId })).toEqual(
      b.descriptor,
    );
  }

  // B05 background still attached to the remapped WorldMap
  const bg = new WorldMap2DImportService(db as any).getBackgroundAsset(
    newWorldMapId,
    targetProjectId,
  );
  expect(bg).not.toBeNull();

  // Zero source-project ID leak anywhere in the project database
  const dump = dumpDatabase(db, ['t_project']);
  for (const oldId of sourceIds(source)) expect(dump).not.toContain(oldId);

  expectNoOrphans(db);
}

// ---- Tests ----

describe('M08-B06: 3D source bindings — project lifecycle', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createSchema(db);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b06-life-'));
    mkdirSync(join(projectRoot, 'assets'));
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      /* best-effort */
    }
    rmSync(projectRoot, { recursive: true, force: true });
  });

  // ---- A. Clone ----

  it('A. Clone remaps projectId / WorldMapId / assetId / referenceId with zero source-ID leak', async () => {
    const source = seedSourceProject();
    const targetProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run(); // target DB holds only the new project

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await contributor.remapProjectReferences(source.projectId, targetProjectId, db as any);

    const refs = db.prepare(`SELECT project_id, domain_type, target_type, role, context FROM t_asset_reference`).all(); // prettier-ignore
    expect(refs).toHaveLength(3);
    for (const r of refs) {
      expect(r['project_id']).toBe(targetProjectId);
      expect(r['domain_type']).toBe('WORLD_MAP');
      expect(r['target_type']).toBe('WORLD_MAP');
    }
    expectRemappedCopy(source, targetProjectId);
    expect(await contributor.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  it('A. Clone keeps the persisted descriptor byte-identical (context holds no IDs)', async () => {
    const source = seedSourceProject();
    const contextsBefore = db
      .prepare(`SELECT role, context FROM t_asset_reference ORDER BY role`)
      .all();

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(source.projectId, randomUUID(), db as any);

    expect(db.prepare(`SELECT role, context FROM t_asset_reference ORDER BY role`).all()).toEqual(
      contextsBefore,
    );
  });

  // ---- B. Import-as-copy ----

  it('B. Import-as-copy remaps all IDs with zero source-ID leak', async () => {
    const source = seedSourceProject();
    const newProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    expectRemappedCopy(source, newProjectId);
    expect(await contributor.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. Backup / Restore ----

  it('C. Backup includes B06 bindings; restore recovers identical bindings and IDs', async () => {
    const source = seedSourceProject();
    const svc = service();
    const handoffBefore = svc.getB07Handoff(source.worldMapId, source.projectId);

    // Backup: asset inventory manifest carries the references with their context
    const staging = join(projectRoot, 'backup-staging');
    mkdirSync(staging);
    cpSync(join(projectRoot, 'assets'), join(staging, 'assets'), { recursive: true });
    const backup = new AssetBackupContributor();
    await backup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    expect(await backup.validateBackup(source.projectId, staging)).toBe(true);
    const manifest = JSON.parse(readFileSync(join(staging, 'asset-inventory.json'), 'utf-8')) as {
      references: Array<{ id: string; role: string; context: string | null }>;
    };
    const b06Refs = manifest.references.filter((r) =>
      ['MODEL_3D_SOURCE', 'HEIGHTMAP_SOURCE'].includes(r.role),
    );
    expect(b06Refs.map((r) => r.id).sort()).toEqual(
      [source.heightmapRefId, source.modelRefId].sort(),
    );
    for (const r of b06Refs) expect(r.context).toContain('"map3dSource"');

    // Restore: project.db restored as-is (logical copy into a fresh database)
    const restored = createTestDatabase();
    createSchema(restored);
    for (const table of ['t_project', 't_world_map', 't_asset', 't_asset_reference']) {
      for (const row of db.prepare(`SELECT * FROM ${table}`).all()) {
        const cols = Object.keys(row);
        restored
          .prepare(
            `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          )
          .run(...cols.map((c) => row[c]));
      }
    }
    const restore = new AssetRestoreContributor();
    await restore.contributeRestore(source.projectId, projectRoot, staging, restored as any);
    expect(await restore.validateRestore(source.projectId, projectRoot, restored as any)).toBe(
      true,
    );

    const handoffAfter = service(restored).getB07Handoff(source.worldMapId, source.projectId);
    expect(handoffAfter).toEqual(handoffBefore);
    expect(
      restored
        .prepare(`SELECT COUNT(*) AS c FROM t_asset WHERE health_state = 'HEALTH_ISSUE'`)
        .get(),
    ).toEqual({ c: 0 });
    expectNoOrphans(restored);
    restored.close();
  });

  // ---- D. Relocate ----

  it('D. Relocate keeps every ID; content re-resolves under the new root', () => {
    const source = seedSourceProject();
    const before = service().getB07Handoff(source.worldMapId, source.projectId);

    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b06-moved-'));
    try {
      cpSync(join(projectRoot, 'assets'), join(newRoot, 'assets'), { recursive: true });
      rmSync(join(projectRoot, 'assets'), { recursive: true, force: true });
      db.prepare(`UPDATE t_project SET storage_path = ?`).run(newRoot);

      const health = verifyAssetHealthAfterRelocate(newRoot, db as any);
      expect(health).toEqual({ healthy: 3, unhealthy: 0, total: 3 });

      const moved = service(db, newRoot);
      const after = moved.getB07Handoff(source.worldMapId, source.projectId);
      expect(after).toEqual(before);
      for (const b of after.sources) {
        expect(moved.inspectSource({ projectId: source.projectId, assetId: b.assetId })).toEqual(
          b.descriptor,
        );
      }
      // The old root no longer serves content: nothing was cached by path
      expect(() =>
        service(db, projectRoot).inspectSource({
          projectId: source.projectId,
          assetId: source.glbAssetId,
        }),
      ).toThrow(HairuiboError);
      expectNoOrphans(db);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
  });

  // ---- E. Delete ----

  it('E. Unbinding never deletes the original Asset; reference protection holds while bound', () => {
    const source = seedSourceProject();
    const assets = new AssetService(db as any);
    const svc = service();

    // Bound source is protected by existing M04 reference-guard semantics
    const guarded = assets.recycle(source.projectId, source.glbAssetId);
    expect(guarded.recycled).toBe(false);
    expect(guarded.references.map((r) => r.role)).toEqual(['MODEL_3D_SOURCE']);

    // Removing the binding leaves the Asset and its file intact
    svc.unbindSource(source.modelRefId, source.projectId);
    expect(assets.get(source.projectId, source.glbAssetId).lifecycleState).toBe('ACTIVE');
    expect(existsSync(join(projectRoot, 'assets', 'terrain-model.glb'))).toBe(true);

    // Only now can the user recycle it; a recycled Asset cannot be re-bound
    expect(assets.recycle(source.projectId, source.glbAssetId).recycled).toBe(true);
    try {
      svc.bindSource({
        projectId: source.projectId,
        worldMapId: source.worldMapId,
        assetId: source.glbAssetId,
      });
      expect.unreachable();
    } catch (error: unknown) {
      expect((error as HairuiboError).code).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_NOT_ACTIVE,
      );
    }

    // Heightmap binding untouched by the model unbind
    expect(svc.listSourceBindings(source.worldMapId, source.projectId).map((b) => b.role)).toEqual([
      'HEIGHTMAP_SOURCE',
    ]);
    expectNoOrphans(db);
  });

  it('E. Force-deleting a bound Asset follows M04 semantics and leaves no orphan binding', () => {
    const source = seedSourceProject();
    const result = new AssetService(db as any).forceDelete(
      source.projectId,
      source.heightmapAssetId,
      'test',
    );
    expect(result.tombstonedReferences).toBe(1);

    expect(
      service()
        .listSourceBindings(source.worldMapId, source.projectId)
        .map((b) => b.role),
    ).toEqual(['MODEL_3D_SOURCE']);
    expect(
      db
        .prepare(`SELECT COUNT(*) AS c FROM t_asset_reference WHERE role = 'HEIGHTMAP_SOURCE'`)
        .get(),
    ).toEqual({ c: 0 });
    expectNoOrphans(db);
  });
});

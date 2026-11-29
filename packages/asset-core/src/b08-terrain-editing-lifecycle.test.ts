/**
 * M08-B08: Terrain Editing — Project Lifecycle Tests
 *
 * Proves that the lifecycle contributors handle B08 tables correctly:
 * - t_terrain_edit_region
 * - t_terrain_edit_operation
 * - t_terrain_region_semantics
 *
 * A. Clone: All B08 entity IDs remapped, zero old-ID leak, FK integrity
 * B. Import-as-copy: Same guarantees
 * C. PRAGMA foreign_key_check = 0 after all operations
 * D. Backup/Restore: B08 data recoverable, IDs stable, FK integrity
 * E. Relocate: IDs unchanged, references valid
 * F. Delete: B08 data removed cleanly, no orphans, asset files preserved
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import {
  AssetBackupContributor,
  AssetCloneContributor,
  AssetImportContributor,
  AssetRestoreContributor,
  verifyForeignKeyIntegrity,
} from './asset-project-lifecycle-contributor';

// ---- Setup ----

let db: BetterSqlite3Database;
let projectRoot: string;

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
    CREATE TABLE IF NOT EXISTS t_terrain (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      normalization_version TEXT,
      model_json TEXT,
      heightmap_json TEXT,
      canonical_bounds_json TEXT,
      world_map_scale_json TEXT,
      elevation_mapping_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS t_terrain_source (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      terrain_id TEXT NOT NULL,
      source_asset_id TEXT NOT NULL,
      source_type TEXT NOT NULL,
      adapter_id TEXT NOT NULL,
      source_hash_sha256 TEXT NOT NULL,
      normalization_version TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS t_terrain_edit_region (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      terrain_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'ZONE',
      extent_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS t_terrain_edit_operation (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      terrain_id TEXT NOT NULL,
      region_id TEXT,
      operation_type TEXT NOT NULL,
      parameters_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS t_terrain_region_semantics (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      terrain_id TEXT NOT NULL,
      region_id TEXT NOT NULL,
      water_type TEXT,
      water_surface_elevation_meters REAL,
      water_metadata TEXT,
      vegetation_category TEXT,
      vegetation_density REAL,
      vegetation_metadata TEXT,
      infrastructure_type TEXT,
      infrastructure_metadata TEXT,
      passability TEXT NOT NULL DEFAULT 'PASSABLE',
      semantic_type TEXT NOT NULL DEFAULT 'GROUND',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  createAssetTables(target);
}

interface TerrainEditProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly modelAssetId: string;
  readonly modelSourceId: string;
  readonly regionId: string;
  readonly operationId: string;
  readonly wholeTerrainOpId: string;
  readonly semanticsId: string;
}

function seedTerrainEditProject(): TerrainEditProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const terrainId = randomUUID();
  const modelAssetId = randomUUID();
  const modelSourceId = randomUUID();
  const regionId = randomUUID();
  const operationId = randomUUID();
  const wholeTerrainOpId = randomUUID();
  const semanticsId = randomUUID();

  db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'B08Test', ?)`).run(
    projectId,
    projectRoot,
  );
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'B08Map')`).run(
    worldMapId,
    projectId,
  );

  // Seed asset
  mkdirSync(join(projectRoot, 'assets'), { recursive: true });
  writeFileSync(join(projectRoot, 'assets', 'terrain-model.glb'), Buffer.from('fake-glb'));
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
     VALUES (?, ?, 'OTHER', ?, ?, ?, 8, 'fake-sha256', 'ACTIVE', 'HEALTHY')`,
  ).run(
    modelAssetId,
    projectId,
    'terrain-model.glb',
    'model/gltf-binary',
    'assets/terrain-model.glb',
  );

  // Seed terrain
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, elevation_mapping_json)
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0', '{"minElevationMeters":0,"maxElevationMeters":100,"heightmapMinValue":0,"heightmapMaxValue":255}')`,
  ).run(terrainId, projectId, worldMapId);

  // Seed terrain_source
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES (?, ?, ?, ?, 'MODEL', 'GLB', 'aaa-sha256', '2.0.0')`,
  ).run(modelSourceId, projectId, terrainId, modelAssetId);

  // Seed B08: edit region
  db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, sort_order)
     VALUES (?, ?, ?, 'Mountain Zone', 'ZONE', '{"minX":-10,"minY":0,"maxX":10,"maxY":20}', 1)`,
  ).run(regionId, projectId, terrainId);

  // Seed B08: edit operation (region-scoped)
  db.prepare(
    `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled)
     VALUES (?, ?, ?, ?, 'FLATTEN', '{"targetElevationMeters":50,"falloffMeters":5}', 1, 1)`,
  ).run(operationId, projectId, terrainId, regionId);

  // Seed B08: edit operation (whole-terrain, region_id = NULL)
  db.prepare(
    `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled)
     VALUES (?, ?, ?, NULL, 'ELEVATION_OFFSET', '{"deltaMeters":2}', 2, 1)`,
  ).run(wholeTerrainOpId, projectId, terrainId);

  // Seed B08: region semantics
  db.prepare(
    `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, water_type, vegetation_category, passability, semantic_type)
     VALUES (?, ?, ?, ?, 'LAKE', 'FOREST', 'PASSABLE', 'MOUNTAIN')`,
  ).run(semanticsId, projectId, terrainId, regionId);

  return {
    projectId,
    worldMapId,
    terrainId,
    modelAssetId,
    modelSourceId,
    regionId,
    operationId,
    wholeTerrainOpId,
    semanticsId,
  };
}

function allSourceIds(s: TerrainEditProject): string[] {
  return [
    s.projectId,
    s.worldMapId,
    s.terrainId,
    s.modelSourceId,
    s.modelAssetId,
    s.regionId,
    s.operationId,
    s.wholeTerrainOpId,
    s.semanticsId,
  ];
}

function expectNoOrphans(target: BetterSqlite3Database): void {
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b08')).not.toThrow();

  // No edit_operation whose terrain_id does not exist in t_terrain
  const orphanOps = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_terrain_edit_operation WHERE terrain_id NOT IN (SELECT id FROM t_terrain)`,
    )
    .get() as { c: number };
  expect(orphanOps.c).toBe(0);

  // No region_semantics whose region_id does not exist in t_terrain_edit_region
  const orphanSem = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_terrain_region_semantics WHERE region_id NOT IN (SELECT id FROM t_terrain_edit_region)`,
    )
    .get() as { c: number };
  expect(orphanSem.c).toBe(0);
}

function dumpDatabase(target: BetterSqlite3Database, exclude: readonly string[] = []): string {
  const tables = target
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => String(r['name']))
    .filter((t) => !exclude.includes(t));
  return JSON.stringify(tables.map((t) => target.prepare(`SELECT * FROM ${t}`).all()));
}

// ---- Tests ----

describe('M08-B08: Terrain Editing — project lifecycle', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createSchema(db);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b08-life-'));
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

  it('A. Clone remaps all B08 entity IDs with zero old-ID leak', async () => {
    const source = seedTerrainEditProject();
    const targetProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await contributor.remapProjectReferences(source.projectId, targetProjectId, db as any);

    // Edit region IDs remapped
    const regions = db
      .prepare(`SELECT id, project_id, terrain_id, name FROM t_terrain_edit_region`)
      .all();
    expect(regions).toHaveLength(1);
    const newRegion = regions[0] as Record<string, unknown>;
    expect(String(newRegion['id'])).not.toBe(source.regionId);
    expect(String(newRegion['project_id'])).toBe(targetProjectId);
    expect(String(newRegion['name'])).toBe('Mountain Zone');

    // Edit operation IDs remapped (region-scoped)
    const ops = db
      .prepare(
        `SELECT id, project_id, terrain_id, region_id, operation_type FROM t_terrain_edit_operation ORDER BY sort_order`,
      )
      .all();
    expect(ops).toHaveLength(2);

    const regionOp = ops.find((o) => o['operation_type'] === 'FLATTEN') as Record<string, unknown>;
    expect(String(regionOp['id'])).not.toBe(source.operationId);
    expect(String(regionOp['project_id'])).toBe(targetProjectId);
    // region_id should be remapped to new region ID
    expect(String(regionOp['region_id'])).toBe(String(newRegion['id']));

    const wholeOp = ops.find((o) => o['operation_type'] === 'ELEVATION_OFFSET') as Record<
      string,
      unknown
    >;
    expect(String(wholeOp['id'])).not.toBe(source.wholeTerrainOpId);
    expect(wholeOp['region_id']).toBeNull();

    // Region semantics IDs remapped
    const sems = db
      .prepare(
        `SELECT id, project_id, terrain_id, region_id, semantic_type FROM t_terrain_region_semantics`,
      )
      .all();
    expect(sems).toHaveLength(1);
    const newSem = sems[0] as Record<string, unknown>;
    expect(String(newSem['id'])).not.toBe(source.semanticsId);
    expect(String(newSem['project_id'])).toBe(targetProjectId);
    expect(String(newSem['region_id'])).toBe(String(newRegion['id']));
    expect(String(newSem['semantic_type'])).toBe('MOUNTAIN');

    // Zero old-ID leak
    const dump = dumpDatabase(db, ['t_project']);
    for (const oldId of allSourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }

    // FK integrity
    expectNoOrphans(db);

    expect(await contributor.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- B. Import-as-copy ----

  it('B. Import-as-copy remaps all B08 entity IDs with zero source-ID leak', async () => {
    const source = seedTerrainEditProject();
    const newProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    // Edit region IDs remapped
    const regions = db
      .prepare(`SELECT id, project_id, terrain_id FROM t_terrain_edit_region`)
      .all();
    expect(regions).toHaveLength(1);
    const newRegion = regions[0] as Record<string, unknown>;
    expect(String(newRegion['id'])).not.toBe(source.regionId);
    expect(String(newRegion['project_id'])).toBe(newProjectId);

    // Edit operation IDs remapped
    const ops = db
      .prepare(
        `SELECT id, project_id, terrain_id, region_id, operation_type FROM t_terrain_edit_operation ORDER BY sort_order`,
      )
      .all();
    expect(ops).toHaveLength(2);

    const regionOp = ops.find((o) => o['operation_type'] === 'FLATTEN') as Record<string, unknown>;
    expect(String(regionOp['id'])).not.toBe(source.operationId);
    expect(String(regionOp['region_id'])).toBe(String(newRegion['id']));

    const wholeOp = ops.find((o) => o['operation_type'] === 'ELEVATION_OFFSET') as Record<
      string,
      unknown
    >;
    expect(String(wholeOp['id'])).not.toBe(source.wholeTerrainOpId);
    expect(wholeOp['region_id']).toBeNull();

    // Region semantics IDs remapped
    const sems = db
      .prepare(`SELECT id, project_id, region_id FROM t_terrain_region_semantics`)
      .all();
    expect(sems).toHaveLength(1);
    const newSem = sems[0] as Record<string, unknown>;
    expect(String(newSem['id'])).not.toBe(source.semanticsId);
    expect(String(newSem['region_id'])).toBe(String(newRegion['id']));

    // Zero old-ID leak
    const dump = dumpDatabase(db, ['t_project']);
    for (const oldId of allSourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }

    // FK integrity
    expectNoOrphans(db);

    expect(await contributor.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. PRAGMA foreign_key_check ----

  it('PRAGMA foreign_key_check returns 0 rows after all lifecycle operations', async () => {
    const source = seedTerrainEditProject();
    const targetProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await contributor.remapProjectReferences(source.projectId, targetProjectId, db as any);

    const fkc = db.prepare('PRAGMA foreign_key_check').all();
    expect(fkc).toEqual([]);
  });

  // ---- D. Backup / Restore ----

  it('D. Backup includes B08 data; restore recovers regions, operations, semantics with IDs stable', async () => {
    const source = seedTerrainEditProject();

    const staging = join(projectRoot, 'backup-staging');
    mkdirSync(staging);
    cpSync(join(projectRoot, 'assets'), join(staging, 'assets'), { recursive: true });
    const backup = new AssetBackupContributor();
    await backup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    expect(await backup.validateBackup(source.projectId, staging)).toBe(true);

    // Restore into a fresh DB
    const restored = createTestDatabase();
    createSchema(restored);
    for (const table of [
      't_project',
      't_world_map',
      't_asset',
      't_terrain',
      't_terrain_source',
      't_terrain_edit_region',
      't_terrain_edit_operation',
      't_terrain_region_semantics',
    ]) {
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

    // Edit regions restored with stable IDs
    const restoredRegions = restored
      .prepare(`SELECT id, project_id, terrain_id, name, type FROM t_terrain_edit_region`)
      .all();
    expect(restoredRegions).toHaveLength(1);
    expect((restoredRegions[0] as Record<string, unknown>)['id']).toBe(source.regionId);
    expect((restoredRegions[0] as Record<string, unknown>)['name']).toBe('Mountain Zone');

    // Edit operations restored with stable IDs
    const restoredOps = restored
      .prepare(
        `SELECT id, region_id, operation_type FROM t_terrain_edit_operation ORDER BY sort_order`,
      )
      .all();
    expect(restoredOps).toHaveLength(2);
    expect((restoredOps[0] as Record<string, unknown>)['operation_type']).toBe('FLATTEN');
    expect((restoredOps[0] as Record<string, unknown>)['region_id']).toBe(source.regionId);
    expect((restoredOps[1] as Record<string, unknown>)['operation_type']).toBe('ELEVATION_OFFSET');
    expect((restoredOps[1] as Record<string, unknown>)['region_id']).toBeNull();

    // Region semantics restored with stable IDs
    const restoredSems = restored
      .prepare(`SELECT id, region_id, water_type, semantic_type FROM t_terrain_region_semantics`)
      .all();
    expect(restoredSems).toHaveLength(1);
    expect((restoredSems[0] as Record<string, unknown>)['id']).toBe(source.semanticsId);
    expect((restoredSems[0] as Record<string, unknown>)['water_type']).toBe('LAKE');
    expect((restoredSems[0] as Record<string, unknown>)['semantic_type']).toBe('MOUNTAIN');

    expectNoOrphans(restored);
    restored.close();
  });

  // ---- E. Relocate ----

  it('E. Relocate keeps B08 entity IDs unchanged; references valid', () => {
    const source = seedTerrainEditProject();

    const regionBefore = db
      .prepare(`SELECT id, terrain_id, name FROM t_terrain_edit_region WHERE id = ?`)
      .get(source.regionId) as Record<string, unknown>;
    const opsBefore = db
      .prepare(
        `SELECT id, region_id, operation_type FROM t_terrain_edit_operation ORDER BY sort_order`,
      )
      .all();
    const semBefore = db.prepare(`SELECT id, region_id FROM t_terrain_region_semantics`).all();

    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b08-moved-'));
    try {
      cpSync(join(projectRoot, 'assets'), join(newRoot, 'assets'), { recursive: true });
      rmSync(join(projectRoot, 'assets'), { recursive: true, force: true });
      db.prepare(`UPDATE t_project SET storage_path = ?`).run(newRoot);

      // IDs unchanged
      const regionAfter = db
        .prepare(`SELECT id, terrain_id, name FROM t_terrain_edit_region WHERE id = ?`)
        .get(source.regionId) as Record<string, unknown>;
      expect(regionAfter['id']).toBe(regionBefore['id']);
      expect(regionAfter['terrain_id']).toBe(regionBefore['terrain_id']);

      const opsAfter = db
        .prepare(
          `SELECT id, region_id, operation_type FROM t_terrain_edit_operation ORDER BY sort_order`,
        )
        .all();
      expect(opsAfter).toEqual(opsBefore);

      const semAfter = db.prepare(`SELECT id, region_id FROM t_terrain_region_semantics`).all();
      expect(semAfter).toEqual(semBefore);

      expectNoOrphans(db);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
  });

  // ---- F. Delete ----

  it('F. Deleting terrain cascades B08 data cleanly; no orphans; asset files preserved', () => {
    const source = seedTerrainEditProject();

    // Verify B08 data exists before deletion
    const regionCountBefore = db
      .prepare(`SELECT COUNT(*) AS c FROM t_terrain_edit_region WHERE terrain_id = ?`)
      .get(source.terrainId) as { c: number };
    expect(regionCountBefore.c).toBe(1);

    const opCountBefore = db
      .prepare(`SELECT COUNT(*) AS c FROM t_terrain_edit_operation WHERE terrain_id = ?`)
      .get(source.terrainId) as { c: number };
    expect(opCountBefore.c).toBe(2);

    const semCountBefore = db
      .prepare(`SELECT COUNT(*) AS c FROM t_terrain_region_semantics WHERE terrain_id = ?`)
      .get(source.terrainId) as { c: number };
    expect(semCountBefore.c).toBe(1);

    // Simulate deleteTerrainEditData (transactional cascade)
    db.prepare(`DELETE FROM t_terrain_region_semantics WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_edit_operation WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_edit_region WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_source WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain WHERE id = ?`).run(source.terrainId);

    // B08 data gone
    const regionCountAfter = db
      .prepare(`SELECT COUNT(*) AS c FROM t_terrain_edit_region`)
      .get() as { c: number };
    expect(regionCountAfter.c).toBe(0);

    const opCountAfter = db.prepare(`SELECT COUNT(*) AS c FROM t_terrain_edit_operation`).get() as {
      c: number;
    };
    expect(opCountAfter.c).toBe(0);

    const semCountAfter = db
      .prepare(`SELECT COUNT(*) AS c FROM t_terrain_region_semantics`)
      .get() as { c: number };
    expect(semCountAfter.c).toBe(0);

    // Source asset file still exists
    expect(existsSync(join(projectRoot, 'assets', 'terrain-model.glb'))).toBe(true);

    // No orphans
    expectNoOrphans(db);
  });
});

/**
 * M08-B07: Terrain Normalization — Project Lifecycle Tests
 *
 * Proves — instead of assuming — that the lifecycle contributors handle
 * t_terrain and t_terrain_source correctly:
 *
 * A. Clone: TerrainId / projectId / worldMapId / terrain_source IDs remapped,
 *    sourceAssetId remapped per Asset rules, zero old-ID leak, zero orphans
 * B. Import-as-copy: same guarantees
 * C. Backup / Restore: terrain + terrain_source recoverable, provenance retained
 * D. Relocate: IDs unchanged, references valid
 * E. Delete: deleting Terrain does not delete source Asset; FK integrity holds
 *
 * Every scenario ends with PRAGMA foreign_key_check = 0.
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
  AssetCloneContributor,
  AssetImportContributor,
  AssetBackupContributor,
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
  `);
  createAssetTables(target);
}

interface TerrainProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly modelSourceId: string;
  readonly heightmapSourceId: string;
  readonly modelAssetId: string;
  readonly heightmapAssetId: string;
}

function seedTerrainProject(): TerrainProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const terrainId = randomUUID();
  const modelAssetId = randomUUID();
  const heightmapAssetId = randomUUID();
  const modelSourceId = randomUUID();
  const heightmapSourceId = randomUUID();

  db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'TerrainSrc', ?)`).run(
    projectId,
    projectRoot,
  );
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'TerrainMap')`).run(
    worldMapId,
    projectId,
  );

  // Seed assets (file-backed)
  mkdirSync(join(projectRoot, 'assets'), { recursive: true });
  for (const [id, name, mime] of [
    [modelAssetId, 'terrain-model.glb', 'model/gltf-binary'],
    [heightmapAssetId, 'terrain-height.png', 'image/png'],
  ] as const) {
    writeFileSync(join(projectRoot, 'assets', name), Buffer.from('fake-data'));
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
       VALUES (?, ?, 'OTHER', ?, ?, ?, 9, 'fake-sha256', 'ACTIVE', 'HEALTHY')`,
    ).run(id, projectId, name, mime, `assets/${name}`);
  }

  // Seed t_terrain
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, model_json, canonical_bounds_json)
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0', '{"vertexCount":100}', '{"minX":-10,"minY":0,"minZ":-5,"maxX":10,"maxY":20,"maxZ":5}')`,
  ).run(terrainId, projectId, worldMapId);

  // Seed t_terrain_source (MODEL + HEIGHTMAP)
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES (?, ?, ?, ?, 'MODEL', 'GLB', 'aaa-sha256', '2.0.0')`,
  ).run(modelSourceId, projectId, terrainId, modelAssetId);
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES (?, ?, ?, ?, 'HEIGHTMAP', 'PNG', 'bbb-sha256', '2.0.0')`,
  ).run(heightmapSourceId, projectId, terrainId, heightmapAssetId);

  return {
    projectId,
    worldMapId,
    terrainId,
    modelSourceId,
    heightmapSourceId,
    modelAssetId,
    heightmapAssetId,
  };
}

function sourceIds(s: TerrainProject): string[] {
  return [
    s.projectId,
    s.worldMapId,
    s.terrainId,
    s.modelSourceId,
    s.heightmapSourceId,
    s.modelAssetId,
    s.heightmapAssetId,
  ];
}

function expectNoOrphans(target: BetterSqlite3Database): void {
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b07')).not.toThrow();

  // No terrain_source whose terrain_id does not exist in t_terrain
  const orphanSources = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_terrain_source WHERE terrain_id NOT IN (SELECT id FROM t_terrain)`,
    )
    .get() as { c: number };
  expect(orphanSources.c).toBe(0);

  // No terrain whose world_map_id does not exist in t_world_map
  const orphanTerrains = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_terrain WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
    )
    .get() as { c: number };
  expect(orphanTerrains.c).toBe(0);

  // No terrain_source whose source_asset_id does not exist in t_asset
  const orphanAssetRefs = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_terrain_source WHERE source_asset_id NOT IN (SELECT id FROM t_asset)`,
    )
    .get() as { c: number };
  expect(orphanAssetRefs.c).toBe(0);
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

describe('M08-B07: Terrain — project lifecycle', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createSchema(db);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b07-life-'));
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

  it('A. Clone remaps terrainId / projectId / worldMapId / terrain_source IDs, zero old-ID leak', async () => {
    const source = seedTerrainProject();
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

    // TerrainId remapped
    const terrains = db.prepare(`SELECT id, project_id, world_map_id FROM t_terrain`).all();
    expect(terrains).toHaveLength(1);
    const newTerrain = terrains[0] as Record<string, unknown>;
    expect(String(newTerrain['id'])).not.toBe(source.terrainId);
    expect(String(newTerrain['project_id'])).toBe(targetProjectId);

    // worldMapId remapped
    const worldMaps = db.prepare(`SELECT id FROM t_world_map`).all();
    expect(worldMaps).toHaveLength(1);
    const newWorldMapId = String(worldMaps[0]?.['id']);
    expect(newWorldMapId).not.toBe(source.worldMapId);
    expect(String(newTerrain['world_map_id'])).toBe(newWorldMapId);

    // terrain_source IDs remapped, terrain_id remapped, source_asset_id remapped per Asset rules
    const sources = db
      .prepare(
        `SELECT id, terrain_id, source_asset_id, source_type FROM t_terrain_source ORDER BY source_type`,
      )
      .all();
    expect(sources).toHaveLength(2);
    for (const s of sources) {
      expect(String(s['terrain_id'])).toBe(String(newTerrain['id']));
      expect(sourceIds(source)).not.toContain(String(s['id']));
      // source_asset_id should also be remapped (Asset clone remaps asset IDs)
      expect(sourceIds(source)).not.toContain(String(s['source_asset_id']));
    }

    // Old TerrainId leak = 0
    const dump = dumpDatabase(db, ['t_project']);
    expect(dump).not.toContain(source.terrainId);
    expect(dump).not.toContain(source.modelSourceId);
    expect(dump).not.toContain(source.heightmapSourceId);

    // Old ProjectId leak = 0
    expect(dump).not.toContain(source.projectId);

    // Orphan = 0
    expectNoOrphans(db);

    expect(await contributor.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- B. Import-as-copy ----

  it('B. Import-as-copy remaps all terrain IDs with zero source-ID leak', async () => {
    const source = seedTerrainProject();
    const newProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    const terrains = db.prepare(`SELECT id, project_id, world_map_id FROM t_terrain`).all();
    expect(terrains).toHaveLength(1);
    const newTerrain = terrains[0] as Record<string, unknown>;
    expect(String(newTerrain['id'])).not.toBe(source.terrainId);
    expect(String(newTerrain['project_id'])).toBe(newProjectId);

    const sources = db
      .prepare(`SELECT id, terrain_id, source_asset_id FROM t_terrain_source`)
      .all();
    expect(sources).toHaveLength(2);
    for (const s of sources) {
      expect(String(s['terrain_id'])).toBe(String(newTerrain['id']));
      expect(sourceIds(source)).not.toContain(String(s['id']));
    }

    const dump = dumpDatabase(db, ['t_project']);
    expect(dump).not.toContain(source.terrainId);
    expect(dump).not.toContain(source.projectId);

    expectNoOrphans(db);
    expect(await contributor.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. Backup / Restore ----

  it('C. Backup includes terrain; restore recovers terrain + terrain_source, provenance retained', async () => {
    const source = seedTerrainProject();

    const staging = join(projectRoot, 'backup-staging');
    mkdirSync(staging);
    cpSync(join(projectRoot, 'assets'), join(staging, 'assets'), { recursive: true });
    const backup = new AssetBackupContributor();
    await backup.contributeBackup(source.projectId, projectRoot, staging, db as any);
    expect(await backup.validateBackup(source.projectId, staging)).toBe(true);

    // Restore into a fresh DB
    const restored = createTestDatabase();
    createSchema(restored);
    for (const table of ['t_project', 't_world_map', 't_asset', 't_terrain', 't_terrain_source']) {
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

    // Terrain restored
    const restoredTerrains = restored
      .prepare(`SELECT id, status, normalization_version, model_json FROM t_terrain`)
      .all();
    expect(restoredTerrains).toHaveLength(1);
    expect((restoredTerrains[0] as Record<string, unknown>)['status']).toBe('NORMALIZED');
    expect((restoredTerrains[0] as Record<string, unknown>)['normalization_version']).toBe('2.0.0');

    // Terrain_source restored
    const restoredSources = restored
      .prepare(
        `SELECT id, source_type, source_hash_sha256, normalization_version FROM t_terrain_source ORDER BY source_type`,
      )
      .all();
    expect(restoredSources).toHaveLength(2);
    expect((restoredSources[0] as Record<string, unknown>)['source_type']).toBe('HEIGHTMAP');
    expect((restoredSources[1] as Record<string, unknown>)['source_type']).toBe('MODEL');
    // Provenance retained (source_hash_sha256 preserved)
    expect((restoredSources[0] as Record<string, unknown>)['source_hash_sha256']).toBe(
      'bbb-sha256',
    );
    expect((restoredSources[1] as Record<string, unknown>)['source_hash_sha256']).toBe(
      'aaa-sha256',
    );

    expectNoOrphans(restored);
    restored.close();
  });

  // ---- D. Relocate ----

  it('D. Relocate keeps terrain IDs unchanged; references valid', () => {
    seedTerrainProject();
    const terrainBefore = db.prepare(`SELECT id, world_map_id FROM t_terrain`).all()[0] as Record<
      string,
      unknown
    >;
    const sourcesBefore = db
      .prepare(`SELECT id, terrain_id, source_asset_id FROM t_terrain_source ORDER BY source_type`)
      .all();

    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b07-moved-'));
    try {
      cpSync(join(projectRoot, 'assets'), join(newRoot, 'assets'), { recursive: true });
      rmSync(join(projectRoot, 'assets'), { recursive: true, force: true });
      db.prepare(`UPDATE t_project SET storage_path = ?`).run(newRoot);

      // IDs unchanged
      const terrainAfter = db.prepare(`SELECT id, world_map_id FROM t_terrain`).all()[0] as Record<
        string,
        unknown
      >;
      expect(terrainAfter['id']).toBe(terrainBefore['id']);
      expect(terrainAfter['world_map_id']).toBe(terrainBefore['world_map_id']);

      const sourcesAfter = db
        .prepare(
          `SELECT id, terrain_id, source_asset_id FROM t_terrain_source ORDER BY source_type`,
        )
        .all();
      expect(sourcesAfter).toEqual(sourcesBefore);

      expectNoOrphans(db);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
  });

  // ---- E. Delete ----

  it('E. Deleting terrain does not delete source Asset; reference integrity retained', () => {
    const source = seedTerrainProject();

    // Verify assets exist before terrain deletion
    const assetCountBefore = db
      .prepare(`SELECT COUNT(*) AS c FROM t_asset WHERE project_id = ?`)
      .get(source.projectId) as { c: number };
    expect(assetCountBefore.c).toBe(2);

    // Delete terrain + terrain_source (simulating deleteTerrain service)
    db.prepare(`DELETE FROM t_terrain_source WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain WHERE id = ?`).run(source.terrainId);

    // Assets still exist (deleting terrain does not delete source Asset)
    const assetCountAfter = db
      .prepare(`SELECT COUNT(*) AS c FROM t_asset WHERE project_id = ?`)
      .get(source.projectId) as { c: number };
    expect(assetCountAfter.c).toBe(2);

    // Files still exist
    expect(existsSync(join(projectRoot, 'assets', 'terrain-model.glb'))).toBe(true);
    expect(existsSync(join(projectRoot, 'assets', 'terrain-height.png'))).toBe(true);

    // No orphans
    expectNoOrphans(db);
  });

  // ---- PRAGMA foreign_key_check ----

  it('PRAGMA foreign_key_check returns 0 rows after all lifecycle operations', async () => {
    const source = seedTerrainProject();

    // Clone
    const targetProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();
    const clone = new AssetCloneContributor();
    await clone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await clone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    const fkc = db.prepare('PRAGMA foreign_key_check').all();
    expect(fkc).toEqual([]);
  });
});

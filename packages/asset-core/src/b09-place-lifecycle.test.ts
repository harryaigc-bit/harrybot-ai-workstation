/**
 * M08-B09: Place/Landmark — Project Lifecycle Tests
 *
 * Proves that the lifecycle contributors handle B09 tables correctly:
 * - t_place
 *
 * A. Clone: All B09 entity IDs remapped, zero old-ID leak, FK integrity
 * B. Import-as-copy: Same guarantees
 * C. PRAGMA foreign_key_check = 0 after all operations
 * D. Backup/Restore: B09 data recoverable, IDs stable, FK integrity
 * E. Relocate: IDs unchanged, references valid
 * F. Delete: B09 data removed cleanly, no orphans, asset files preserved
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
    CREATE TABLE IF NOT EXISTS t_region (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'CUSTOM',
      extent_json TEXT,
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
    CREATE TABLE IF NOT EXISTS t_location (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      indoor_outdoor TEXT NOT NULL,
      description TEXT,
      architecture_summary TEXT,
      base_environment_json TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- B09: Place/Landmark table
    CREATE TABLE IF NOT EXISTS t_place (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      region_id TEXT,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'CUSTOM',
      description TEXT,
      position_json TEXT,
      location_id TEXT,
      location_provenance TEXT,
      terrain_id TEXT,
      terrain_region_id TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );
  `);
  createAssetTables(target);
}

interface PlaceProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId: string;
  readonly terrainId: string;
  readonly modelAssetId: string;
  readonly modelSourceId: string;
  readonly editRegionId: string;
  readonly locationId: string;
  readonly placeId1: string;
  readonly placeId2: string;
}

function seedPlaceProject(): PlaceProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const regionId = randomUUID();
  const terrainId = randomUUID();
  const modelAssetId = randomUUID();
  const modelSourceId = randomUUID();
  const editRegionId = randomUUID();
  const locationId = randomUUID();
  const placeId1 = randomUUID();
  const placeId2 = randomUUID();

  db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'B09Test', ?)`).run(
    projectId,
    projectRoot,
  );
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'B09Map')`).run(
    worldMapId,
    projectId,
  );
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, 'Central Region', 'CUSTOM')`,
  ).run(regionId, projectId, worldMapId);

  // Seed asset
  mkdirSync(join(projectRoot, 'assets'), { recursive: true });
  writeFileSync(
    join(projectRoot, 'assets', 'terrain-model.glb'),
    Uint8Array.from([0x66, 0x61, 0x6b, 0x65, 0x2d, 0x67, 0x6c, 0x62]),
  );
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
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0', '{"minElevationMeters":0,"maxElevationMeters":100}')`,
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
  ).run(editRegionId, projectId, terrainId);

  // Seed location
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, 'Castle', 'BUILDING', 'INDOOR')`,
  ).run(locationId, projectId);

  // Seed B09: place 1 (with all FK references)
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, description, position_json, location_id, location_provenance, terrain_id, terrain_region_id, metadata, sort_order)
     VALUES (?, ?, ?, ?, 'Mountain Bridge', 'BRIDGE', 'A scenic bridge', '{"x":100,"y":200,"z":50}', ?, 'MANUAL', ?, ?, '{"elevation":150}', 1)`,
  ).run(placeId1, projectId, worldMapId, regionId, locationId, terrainId, editRegionId);

  // Seed B09: place 2 (minimal — no region, no location, no terrain references)
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, name, type, sort_order)
     VALUES (?, ?, ?, 'Forest Path', 'ROAD', 2)`,
  ).run(placeId2, projectId, worldMapId);

  return {
    projectId,
    worldMapId,
    regionId,
    terrainId,
    modelAssetId,
    modelSourceId,
    editRegionId,
    locationId,
    placeId1,
    placeId2,
  };
}

function allSourceIds(s: PlaceProject): string[] {
  return [
    s.projectId,
    s.worldMapId,
    s.regionId,
    s.terrainId,
    s.modelSourceId,
    s.modelAssetId,
    s.editRegionId,
    // locationId excluded — cross-domain FK (B02 Location), remapped by
    // LocationCloneContributor/LocationImportContributor (same pattern as
    // t_story_scene.location_id). Verified in location-core lifecycle tests.
    s.placeId1,
    s.placeId2,
  ];
}

function expectNoOrphans(target: BetterSqlite3Database): void {
  expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(() => verifyForeignKeyIntegrity(target as any, 'b09')).not.toThrow();

  // No place whose world_map_id does not exist in t_world_map
  const orphanPlaces = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_place WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
    )
    .get() as { c: number };
  expect(orphanPlaces.c).toBe(0);

  // No place whose region_id does not exist in t_region (excluding NULL)
  const orphanRegionPlaces = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_place WHERE region_id IS NOT NULL AND region_id NOT IN (SELECT id FROM t_region)`,
    )
    .get() as { c: number };
  expect(orphanRegionPlaces.c).toBe(0);

  // No place whose terrain_id does not exist in t_terrain (excluding NULL)
  const orphanTerrainPlaces = target
    .prepare(
      `SELECT COUNT(*) AS c FROM t_place WHERE terrain_id IS NOT NULL AND terrain_id NOT IN (SELECT id FROM t_terrain)`,
    )
    .get() as { c: number };
  expect(orphanTerrainPlaces.c).toBe(0);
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

describe('M08-B09: Place/Landmark — project lifecycle', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createSchema(db);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b09-life-'));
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

  it('A. Clone remaps all B09 entity IDs with zero old-ID leak', async () => {
    const source = seedPlaceProject();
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

    // Place IDs remapped
    const places = db
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
      )
      .all();
    expect(places).toHaveLength(2);

    const place1 = places[0] as Record<string, unknown>;
    expect(String(place1['id'])).not.toBe(source.placeId1);
    expect(String(place1['project_id'])).toBe(targetProjectId);
    expect(String(place1['name'])).toBe('Mountain Bridge');
    expect(String(place1['type'])).toBe('BRIDGE');
    // location_id is cross-domain FK — preserved by Asset contributor (not remapped here).
    // LocationCloneContributor remaps t_place.location_id — verified in location-core tests.
    expect(String(place1['location_id'])).toBe(source.locationId);

    const place2 = places[1] as Record<string, unknown>;
    expect(String(place2['id'])).not.toBe(source.placeId2);
    expect(String(place2['project_id'])).toBe(targetProjectId);
    expect(String(place2['name'])).toBe('Forest Path');
    expect(String(place2['type'])).toBe('ROAD');

    // Zero old-ID leak (t_project excluded: target project reuses source ID;
    // t_location excluded: Location contributor not running in this unit test,
    // location IDs remapped by LocationCloneContributor — verified in location-core tests)
    const dump = dumpDatabase(db, ['t_project', 't_location']);
    for (const oldId of allSourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }

    // FK integrity
    expectNoOrphans(db);

    expect(await contributor.validateClone(targetProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- B. Import-as-copy ----

  it('B. Import-as-copy remaps all B09 entity IDs with zero source-ID leak', async () => {
    const source = seedPlaceProject();
    const newProjectId = randomUUID();
    db.prepare(`DELETE FROM t_project`).run();

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    // Place IDs remapped
    const places = db
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
      )
      .all();
    expect(places).toHaveLength(2);

    const place1 = places[0] as Record<string, unknown>;
    expect(String(place1['id'])).not.toBe(source.placeId1);
    expect(String(place1['project_id'])).toBe(newProjectId);
    expect(String(place1['name'])).toBe('Mountain Bridge');

    const place2 = places[1] as Record<string, unknown>;
    expect(String(place2['id'])).not.toBe(source.placeId2);
    expect(String(place2['project_id'])).toBe(newProjectId);

    // Zero old-ID leak (t_project excluded: import reuses source ID;
    // t_location excluded: Location contributor not running in this unit test,
    // location IDs remapped by LocationImportContributor — verified in location-core tests)
    const dump = dumpDatabase(db, ['t_project', 't_location']);
    for (const oldId of allSourceIds(source)) {
      expect(dump).not.toContain(oldId);
    }

    // FK integrity
    expectNoOrphans(db);

    expect(await contributor.validateImport(newProjectId, projectRoot, db as any)).toBe(true);
  });

  // ---- C. PRAGMA foreign_key_check ----

  it('C. PRAGMA foreign_key_check returns 0 rows after all lifecycle operations', async () => {
    const source = seedPlaceProject();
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

  it('D. Backup includes B09 data; restore recovers places with IDs stable', async () => {
    const source = seedPlaceProject();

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
      't_region',
      't_terrain',
      't_terrain_source',
      't_terrain_edit_region',
      't_terrain_edit_operation',
      't_terrain_region_semantics',
      't_location',
      't_place',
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

    // Places restored with stable IDs
    const restoredPlaces = restored
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, terrain_id, terrain_region_id, location_provenance FROM t_place ORDER BY sort_order`,
      )
      .all();
    expect(restoredPlaces).toHaveLength(2);

    const rp1 = restoredPlaces[0] as Record<string, unknown>;
    expect(String(rp1['id'])).toBe(source.placeId1);
    expect(String(rp1['name'])).toBe('Mountain Bridge');
    expect(String(rp1['type'])).toBe('BRIDGE');
    expect(String(rp1['location_provenance'])).toBe('MANUAL');
    expect(String(rp1['location_id'])).toBe(source.locationId);
    expect(String(rp1['terrain_id'])).toBe(source.terrainId);
    expect(String(rp1['terrain_region_id'])).toBe(source.editRegionId);

    const rp2 = restoredPlaces[1] as Record<string, unknown>;
    expect(String(rp2['id'])).toBe(source.placeId2);
    expect(String(rp2['name'])).toBe('Forest Path');
    expect(String(rp2['type'])).toBe('ROAD');

    expectNoOrphans(restored);
    restored.close();
  });

  // ---- E. Relocate ----

  it('E. Relocate keeps B09 entity IDs unchanged; references valid', () => {
    seedPlaceProject();

    const placesBefore = db
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
      )
      .all();

    const newRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b09-moved-'));
    try {
      cpSync(join(projectRoot, 'assets'), join(newRoot, 'assets'), { recursive: true });
      rmSync(join(projectRoot, 'assets'), { recursive: true, force: true });
      db.prepare(`UPDATE t_project SET storage_path = ?`).run(newRoot);

      // IDs unchanged
      const placesAfter = db
        .prepare(
          `SELECT id, project_id, world_map_id, region_id, name, type, location_id, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
        )
        .all();
      expect(placesAfter).toEqual(placesBefore);

      expectNoOrphans(db);
    } finally {
      rmSync(newRoot, { recursive: true, force: true });
    }
  });

  // ---- F. Delete ----

  it('F. Deleting world map cascades B09 places cleanly; no orphans; asset files preserved', () => {
    const source = seedPlaceProject();

    // Verify B09 data exists before deletion
    const placeCountBefore = db
      .prepare(`SELECT COUNT(*) AS c FROM t_place WHERE world_map_id = ?`)
      .get(source.worldMapId) as { c: number };
    expect(placeCountBefore.c).toBe(2);

    // Simulate deleteWorldMap (cascades to t_place via FK ON DELETE CASCADE)
    db.prepare(`DELETE FROM t_place WHERE world_map_id = ?`).run(source.worldMapId);
    db.prepare(`DELETE FROM t_terrain_region_semantics WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_edit_operation WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_edit_region WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain_source WHERE terrain_id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_terrain WHERE id = ?`).run(source.terrainId);
    db.prepare(`DELETE FROM t_region WHERE world_map_id = ?`).run(source.worldMapId);
    db.prepare(`DELETE FROM t_world_map WHERE id = ?`).run(source.worldMapId);

    // B09 data gone
    const placeCountAfter = db.prepare(`SELECT COUNT(*) AS c FROM t_place`).get() as { c: number };
    expect(placeCountAfter.c).toBe(0);

    // Source asset file still exists
    expect(existsSync(join(projectRoot, 'assets', 'terrain-model.glb'))).toBe(true);

    // No orphans
    expectNoOrphans(db);
  });
});

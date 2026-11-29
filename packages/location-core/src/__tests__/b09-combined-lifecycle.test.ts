/**
 * M08-B09: Combined Lifecycle Orchestration Test
 *
 * Proves that Asset + Location contributors execute correctly together:
 * - Asset contributor remaps Place own IDs + worldMap/terrain/region refs
 * - Location contributor remaps Place.location_id (cross-domain)
 * - Final Place.location_id points to cloned Location, not source Location
 * - Contributor order: Asset → Location (Asset does NOT overwrite location_id)
 *
 * This is the highest-priority integration test for the B09 BLOCKER fix.
 * Placed in location-core because location-core depends on asset-core.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import {
  createLocationTables,
  createProjectTable,
  insertTestProject,
} from '../test-helpers/location-schema';
import {
  LocationCloneContributor,
  LocationImportContributor,
} from '../location-project-lifecycle-contributor';
import { AssetCloneContributor, AssetImportContributor } from '@hairuibo/asset-core';

// ---- Inline Asset Schema DDL (avoids TS2614 from transitive sql.js import) ----

/** Create all asset tables inline (mirrors asset-core/src/test-helpers/asset-schema.ts) */
function createAssetTablesInline(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_asset (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'image',
      name                  TEXT NOT NULL,
      description           TEXT,
      mime_type             TEXT NOT NULL DEFAULT '',
      storage_path          TEXT NOT NULL DEFAULT '',
      size_bytes            INTEGER NOT NULL DEFAULT 0,
      hash_sha256           TEXT NOT NULL DEFAULT '',
      width                 INTEGER,
      height                INTEGER,
      duration_ms           INTEGER,
      metadata              TEXT,
      lifecycle_state       TEXT NOT NULL DEFAULT 'ACTIVE',
      health_state          TEXT NOT NULL DEFAULT 'UNKNOWN',
      current_version_id    TEXT,
      previous_version_id   TEXT,
      recycled_at           TEXT,
      purge_after           TEXT,
      deleted_at            TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_asset_project ON t_asset(project_id);
    CREATE INDEX IF NOT EXISTS idx_asset_lifecycle ON t_asset(lifecycle_state);
    CREATE INDEX IF NOT EXISTS idx_asset_health ON t_asset(health_state);
    CREATE INDEX IF NOT EXISTS idx_asset_hash ON t_asset(hash_sha256);

    CREATE TABLE IF NOT EXISTS t_asset_version (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL,
      version_number        INTEGER NOT NULL,
      storage_path          TEXT NOT NULL DEFAULT '',
      hash_sha256           TEXT NOT NULL DEFAULT '',
      size_bytes            INTEGER NOT NULL DEFAULT 0,
      mime_type             TEXT NOT NULL DEFAULT '',
      width                 INTEGER,
      height                INTEGER,
      duration_ms           INTEGER,
      created_by_operation  TEXT NOT NULL DEFAULT 'REPLACE',
      metadata_snapshot     TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_asset_version_asset ON t_asset_version(asset_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_asset_version_unique ON t_asset_version(asset_id, version_number);

    CREATE TABLE IF NOT EXISTS t_asset_reference (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      asset_id              TEXT NOT NULL,
      domain_type           TEXT NOT NULL,
      target_type           TEXT NOT NULL,
      target_id             TEXT NOT NULL,
      role                  TEXT NOT NULL DEFAULT 'primary',
      context               TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_asset_ref_asset ON t_asset_reference(asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_ref_target ON t_asset_reference(target_type, target_id);

    CREATE TABLE IF NOT EXISTS t_asset_tag (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL,
      namespace             TEXT NOT NULL DEFAULT 'default',
      name                  TEXT NOT NULL,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_asset_tag_asset ON t_asset_tag(asset_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_asset_tag_unique ON t_asset_tag(asset_id, namespace, name);

    CREATE TABLE IF NOT EXISTS t_generation_provenance (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL UNIQUE,
      project_id            TEXT NOT NULL,
      provider_id           TEXT,
      model_profile_id      TEXT,
      generation_task_id    TEXT,
      generation_type       TEXT NOT NULL DEFAULT 'unknown',
      prompt                TEXT,
      negative_prompt       TEXT,
      seed                  INTEGER,
      parameters            TEXT,
      source_project_id     TEXT,
      source_story_id       TEXT,
      source_scene_id       TEXT,
      source_character_id   TEXT,
      source_shot_id        TEXT,
      source_asset_ids      TEXT,
      provider_request_id   TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_provenance_asset ON t_generation_provenance(asset_id);

    CREATE TABLE IF NOT EXISTS t_temporary_asset_result (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      temp_path             TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'image',
      mime                  TEXT,
      size                  INTEGER,
      hash                  TEXT,
      generation_provenance_draft TEXT,
      status                TEXT NOT NULL DEFAULT 'ACTIVE',
      promoted_asset_id     TEXT,
      expires_at            TEXT NOT NULL,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_temp_asset_project ON t_temporary_asset_result(project_id);
    CREATE INDEX IF NOT EXISTS idx_temp_asset_status ON t_temporary_asset_result(status);
    CREATE INDEX IF NOT EXISTS idx_temp_asset_expires ON t_temporary_asset_result(expires_at);

    CREATE TABLE IF NOT EXISTS t_asset_link (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      local_asset_id        TEXT NOT NULL,
      external_scope        TEXT NOT NULL,
      external_entity_type  TEXT NOT NULL,
      external_entity_id    TEXT NOT NULL,
      external_version_id   TEXT,
      relationship_type     TEXT NOT NULL DEFAULT 'sync',
      link_state            TEXT NOT NULL DEFAULT 'LINKED',
      last_synced_at        TEXT,
      last_synced_local_hash  TEXT,
      last_synced_external_hash TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_asset_link_local ON t_asset_link(local_asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_link_external ON t_asset_link(external_scope, external_entity_type, external_entity_id);

    -- B05: World Map tables
    CREATE TABLE IF NOT EXISTS t_world_map (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      name                  TEXT NOT NULL,
      coord_system          TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status                TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json           TEXT,
      scale_json            TEXT,
      deleted_at            TEXT
    );

    CREATE TABLE IF NOT EXISTS t_region (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL,
      name                  TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'CUSTOM',
      extent_json           TEXT,
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_area (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      region_id             TEXT,
      world_map_id          TEXT NOT NULL,
      name                  TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'ZONE',
      position_json         TEXT,
      extent_json           TEXT,
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_relation (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL,
      source_area_id        TEXT NOT NULL,
      target_area_id        TEXT NOT NULL,
      direction             TEXT NOT NULL DEFAULT 'BIDIRECTIONAL',
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    -- B07: Terrain Normalization tables
    CREATE TABLE IF NOT EXISTS t_terrain (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL UNIQUE,
      status                TEXT NOT NULL DEFAULT 'PENDING',
      normalization_version TEXT,
      model_json            TEXT,
      heightmap_json        TEXT,
      canonical_bounds_json TEXT,
      world_map_scale_json  TEXT,
      elevation_mapping_json TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at            TEXT
    );

    CREATE TABLE IF NOT EXISTS t_terrain_source (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      terrain_id            TEXT NOT NULL,
      source_asset_id       TEXT NOT NULL,
      source_type           TEXT NOT NULL,
      adapter_id            TEXT NOT NULL,
      source_hash_sha256    TEXT NOT NULL,
      normalization_version TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(terrain_id, source_asset_id)
    );
  `);
}

// ---- Setup ----

let db: BetterSqlite3Database;
let projectRoot: string;

function createCombinedSchema(target: BetterSqlite3Database): void {
  createProjectTable(target);
  createAssetTablesInline(target);
  // Create B08 terrain editing tables (not in createAssetTablesInline)
  target.exec(`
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
  createLocationTables(target);
}

interface CombinedProject {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId: string;
  readonly terrainId: string;
  readonly modelAssetId: string;
  readonly modelSourceId: string;
  readonly editRegionId: string;
  readonly locationId: string;
  readonly envStateId: string;
  readonly anchorId: string;
  readonly presetId: string;
  readonly placeId1: string;
  readonly placeId2: string;
}

function seedCombinedProject(): CombinedProject {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const regionId = randomUUID();
  const terrainId = randomUUID();
  const modelAssetId = randomUUID();
  const modelSourceId = randomUUID();
  const editRegionId = randomUUID();
  const locationId = randomUUID();
  const envStateId = randomUUID();
  const anchorId = randomUUID();
  const presetId = randomUUID();
  const placeId1 = randomUUID();
  const placeId2 = randomUUID();

  insertTestProject(db, projectId);
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'B09Map')`).run(
    worldMapId,
    projectId,
  );
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, 'Central Region', 'CUSTOM')`,
  ).run(regionId, projectId, worldMapId);

  mkdirSync(join(projectRoot, 'assets'), { recursive: true });
  writeFileSync(
    join(projectRoot, 'assets', 'terrain-model.glb'),
    Uint8Array.from([0x0f, 0x9e, 0x0b, 0x0b]),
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

  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, elevation_mapping_json)
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0', '{"minElevationMeters":0,"maxElevationMeters":100}')`,
  ).run(terrainId, projectId, worldMapId);
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES (?, ?, ?, ?, 'MODEL', 'GLB', 'aaa-sha256', '2.0.0')`,
  ).run(modelSourceId, projectId, terrainId, modelAssetId);
  db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, sort_order)
     VALUES (?, ?, ?, 'Mountain Zone', 'ZONE', '{"minX":-10,"minY":0,"maxX":10,"maxY":20}', 1)`,
  ).run(editRegionId, projectId, terrainId);

  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, 'Castle', 'BUILDING', 'INDOOR')`,
  ).run(locationId, projectId);
  db.prepare(
    `INSERT INTO t_scene_environment_state (id, project_id, location_id, name, is_default) VALUES (?, ?, ?, 'Sunny', 1)`,
  ).run(envStateId, projectId, locationId);
  db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type) VALUES (?, ?, ?, 'Door', 'POINT')`,
  ).run(anchorId, projectId, locationId);
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default) VALUES (?, ?, ?, 'Default', 1)`,
  ).run(presetId, projectId, locationId);

  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, description, position_json, location_id, location_provenance, terrain_id, terrain_region_id, metadata, sort_order)
     VALUES (?, ?, ?, ?, 'Mountain Bridge', 'BRIDGE', 'A scenic bridge', '{"x":100,"y":200,"z":50}', ?, 'MANUAL', ?, ?, '{"elevation":150}', 1)`,
  ).run(placeId1, projectId, worldMapId, regionId, locationId, terrainId, editRegionId);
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
    envStateId,
    anchorId,
    presetId,
    placeId1,
    placeId2,
  };
}

// ---- Tests ----

describe('M08-B09: Combined Asset+Location Lifecycle Orchestration', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createCombinedSchema(db);
    projectRoot = mkdtempSync(join(tmpdir(), 'hairuibo-b09-combined-'));
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      /* best-effort */
    }
    rmSync(projectRoot, { recursive: true, force: true });
  });

  // ---- A. Clone: Asset → Location contributor order (production order) ----

  it('A. Clone: Asset→Location produces Place with location_id remapped to cloned Location', async () => {
    const source = seedCombinedProject();
    const targetProjectId = randomUUID();
    // Insert target project row (simulates production Clone: DB copy + new project record)
    insertTestProject(db, targetProjectId);

    // Execute in production order: Asset → Location
    // (In production, the database is copied first, then contributors remap project_id)
    const assetClone = new AssetCloneContributor();
    await assetClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await assetClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    const locationClone = new LocationCloneContributor();
    await locationClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await locationClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    // ---- Assert Place 1 (with location_id) ----
    const places = db
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, location_provenance, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
      )
      .all();
    expect(places).toHaveLength(2);

    const place1 = places[0] as Record<string, unknown>;
    const clonedPlaceId = String(place1['id']);
    const clonedLocationId = String(place1['location_id']);
    const clonedWorldMapId = String(place1['world_map_id']);
    const clonedRegionId = String(place1['region_id']);
    const clonedTerrainId = String(place1['terrain_id']);
    const clonedTerrainRegionId = String(place1['terrain_region_id']);

    // P2 != P1, PL2 != PL1, L2 != L1
    expect(clonedPlaceId).not.toBe(source.placeId1);
    expect(clonedLocationId).not.toBe(source.locationId);

    // PL2.project_id = P2
    expect(String(place1['project_id'])).toBe(targetProjectId);
    expect(String(place1['name'])).toBe('Mountain Bridge');
    expect(String(place1['type'])).toBe('BRIDGE');
    expect(String(place1['location_provenance'])).toBe('MANUAL');

    // PL2.location_id = L2 (points to CLONED location, not source)
    expect(clonedLocationId).not.toBe(source.locationId);

    // L2 actually exists in t_location with project_id = P2
    const locationRow = db
      .prepare(`SELECT id, project_id FROM t_location WHERE id = ?`)
      .get(clonedLocationId) as { id: string; project_id: string } | undefined;
    expect(locationRow).toBeDefined();
    expect(locationRow?.project_id).toBe(targetProjectId);

    // All Place FK refs point to destination objects
    expect(clonedWorldMapId).not.toBe(source.worldMapId);
    const wmRow = db
      .prepare(`SELECT id, project_id FROM t_world_map WHERE id = ?`)
      .get(clonedWorldMapId) as { id: string; project_id: string } | undefined;
    expect(wmRow).toBeDefined();
    expect(wmRow?.project_id).toBe(targetProjectId);

    expect(clonedRegionId).not.toBe(source.regionId);
    expect(clonedTerrainId).not.toBe(source.terrainId);
    expect(clonedTerrainRegionId).not.toBe(source.editRegionId);

    // ---- Assert Place 2 (without location_id) ----
    const place2 = places[1] as Record<string, unknown>;
    expect(String(place2['id'])).not.toBe(source.placeId2);
    expect(String(place2['project_id'])).toBe(targetProjectId);
    expect(String(place2['name'])).toBe('Forest Path');
    expect(place2['location_id']).toBeNull();

    // ---- Zero old-ID leak across ALL tables (except t_project) ----
    const allSourceIds = [
      source.worldMapId,
      source.regionId,
      source.terrainId,
      source.modelSourceId,
      source.modelAssetId,
      source.editRegionId,
      source.locationId,
      source.envStateId,
      source.anchorId,
      source.presetId,
      source.placeId1,
      source.placeId2,
    ];
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name != 't_project' ORDER BY name`,
      )
      .all()
      .map((r) => String(r['name']));
    for (const table of tables) {
      const rows = db.prepare(`SELECT * FROM ${table}`).all();
      const dump = JSON.stringify(rows);
      for (const oldId of allSourceIds) {
        expect(dump).not.toContain(oldId);
      }
    }

    // ---- FK integrity ----
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    // ---- No dangling location refs ----
    const danglingLoc = db
      .prepare(
        `SELECT COUNT(*) AS c FROM t_place WHERE location_id IS NOT NULL AND location_id NOT IN (SELECT id FROM t_location)`,
      )
      .get() as { c: number };
    expect(danglingLoc.c).toBe(0);

    // ---- No dangling terrain refs ----
    const danglingTerrain = db
      .prepare(
        `SELECT COUNT(*) AS c FROM t_place WHERE terrain_id IS NOT NULL AND terrain_id NOT IN (SELECT id FROM t_terrain)`,
      )
      .get() as { c: number };
    expect(danglingTerrain.c).toBe(0);
  });

  // ---- B. Import-as-copy: Asset → Location contributor order ----

  it('B. Import: Asset→Location produces Place with location_id remapped to imported Location', async () => {
    const source = seedCombinedProject();
    const newProjectId = randomUUID();
    // Insert target project row (simulates production Import: new project record)
    insertTestProject(db, newProjectId);

    // Execute in production order: Asset → Location
    const assetImport = new AssetImportContributor();
    await assetImport.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    const locationImport = new LocationImportContributor();
    await locationImport.contributeImport(source.projectId, newProjectId, projectRoot, db as any);

    // ---- Assert Place 1 (with location_id) ----
    const places = db
      .prepare(
        `SELECT id, project_id, world_map_id, region_id, name, type, location_id, location_provenance, terrain_id, terrain_region_id FROM t_place ORDER BY sort_order`,
      )
      .all();
    expect(places).toHaveLength(2);

    const place1 = places[0] as Record<string, unknown>;
    const importedPlaceId = String(place1['id']);
    const importedLocationId = String(place1['location_id']);

    expect(importedPlaceId).not.toBe(source.placeId1);
    expect(importedLocationId).not.toBe(source.locationId);
    expect(String(place1['project_id'])).toBe(newProjectId);

    // L2 actually exists with project_id = P2
    const locationRow = db
      .prepare(`SELECT id, project_id FROM t_location WHERE id = ?`)
      .get(importedLocationId) as { id: string; project_id: string } | undefined;
    expect(locationRow).toBeDefined();
    expect(locationRow?.project_id).toBe(newProjectId);

    // All FK refs point to destination objects
    expect(String(place1['world_map_id'])).not.toBe(source.worldMapId);
    expect(String(place1['region_id'])).not.toBe(source.regionId);
    expect(String(place1['terrain_id'])).not.toBe(source.terrainId);
    expect(String(place1['terrain_region_id'])).not.toBe(source.editRegionId);

    // ---- Assert Place 2 ----
    const place2 = places[1] as Record<string, unknown>;
    expect(String(place2['id'])).not.toBe(source.placeId2);
    expect(String(place2['project_id'])).toBe(newProjectId);
    expect(place2['location_id']).toBeNull();

    // ---- Zero old-ID leak ----
    const allSourceIds = [
      source.worldMapId,
      source.regionId,
      source.terrainId,
      source.modelSourceId,
      source.modelAssetId,
      source.editRegionId,
      source.locationId,
      source.envStateId,
      source.anchorId,
      source.presetId,
      source.placeId1,
      source.placeId2,
    ];
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name != 't_project' ORDER BY name`,
      )
      .all()
      .map((r) => String(r['name']));
    for (const table of tables) {
      const rows = db.prepare(`SELECT * FROM ${table}`).all();
      const dump = JSON.stringify(rows);
      for (const oldId of allSourceIds) {
        expect(dump).not.toContain(oldId);
      }
    }

    // ---- FK integrity ----
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const danglingLoc = db
      .prepare(
        `SELECT COUNT(*) AS c FROM t_place WHERE location_id IS NOT NULL AND location_id NOT IN (SELECT id FROM t_location)`,
      )
      .get() as { c: number };
    expect(danglingLoc.c).toBe(0);

    const danglingTerrain = db
      .prepare(
        `SELECT COUNT(*) AS c FROM t_place WHERE terrain_id IS NOT NULL AND terrain_id NOT IN (SELECT id FROM t_terrain)`,
      )
      .get() as { c: number };
    expect(danglingTerrain.c).toBe(0);
  });

  // ---- C. Reverse order: Location → Asset should NOT corrupt location_id ----

  it('C. Clone reverse order (Location→Asset): Asset does NOT overwrite location_id back to old', async () => {
    const source = seedCombinedProject();
    const targetProjectId = randomUUID();
    // Insert target project row (simulates production Clone: DB copy + new project record)
    insertTestProject(db, targetProjectId);

    // Execute in REVERSE order: Location → Asset
    const locationClone = new LocationCloneContributor();
    await locationClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await locationClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    const assetClone = new AssetCloneContributor();
    await assetClone.contributeClone(
      source.projectId,
      projectRoot,
      targetProjectId,
      projectRoot,
      db as any,
    );
    await assetClone.remapProjectReferences(source.projectId, targetProjectId, db as any);

    // Place should still have valid location_id
    const places = db
      .prepare(`SELECT id, project_id, location_id, name FROM t_place ORDER BY sort_order`)
      .all();
    expect(places).toHaveLength(2);

    const place1 = places[0] as Record<string, unknown>;
    const clonedLocationId = String(place1['location_id']);

    // location_id should NOT be the source location ID
    // (Asset contributor does NOT touch location_id, so Location's remap persists)
    expect(clonedLocationId).not.toBe(source.locationId);

    // location_id should reference a valid location
    if (clonedLocationId && clonedLocationId !== 'null') {
      const locationRow = db
        .prepare(`SELECT id FROM t_location WHERE id = ?`)
        .get(clonedLocationId) as { id: string } | undefined;
      expect(locationRow).toBeDefined();
    }

    // FK integrity
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});

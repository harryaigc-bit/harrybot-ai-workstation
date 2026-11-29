/**
 * M08-B09 Place Repository Tests
 *
 * Tests cover: CRUD, project-scoped queries, JSON column mapping,
 * soft delete/restore, FK validation, cross-project guards,
 * position/location/terrain relation queries.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { PlaceRepository } from './place-repository';
import type { CreatePlaceInput } from '@hairuibo/shared-types';

// ---- Test Database Setup ----

/** Create an in-memory database with B09 schema tables */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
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
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_region (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'DISTRICT',
      extent_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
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
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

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
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE,
      FOREIGN KEY (region_id) REFERENCES t_region(id) ON DELETE SET NULL,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE SET NULL,
      FOREIGN KEY (terrain_id) REFERENCES t_terrain(id) ON DELETE SET NULL,
      FOREIGN KEY (terrain_region_id) REFERENCES t_terrain_edit_region(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_place_project ON t_place(project_id);
    CREATE INDEX IF NOT EXISTS idx_place_world_map ON t_place(world_map_id);
    CREATE INDEX IF NOT EXISTS idx_place_region ON t_place(region_id);
    CREATE INDEX IF NOT EXISTS idx_place_type ON t_place(type);
    CREATE INDEX IF NOT EXISTS idx_place_deleted ON t_place(deleted_at);
  `);
  return db;
}

// ---- Helpers ----

const PROJECT_ID = 'proj-1';
const PROJECT_ID_2 = 'proj-2';

function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

function insertWorldMap(db: BetterSqlite3Database, id: string, projectId: string): void {
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status, created_at, updated_at)
     VALUES (?, ?, 'Test WorldMap', 'LOGICAL_2D', 'ACTIVE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(id, projectId);
}

function insertRegion(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  worldMapId: string,
): void {
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, 'Test Region', 'ZONE', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(id, projectId, worldMapId);
}

function insertLocation(db: BetterSqlite3Database, id: string, projectId: string): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order, created_at, updated_at)
     VALUES (?, ?, 'Test Location', 'INTERIOR', 'INDOOR', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(id, projectId);
}

function insertTerrain(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  worldMapId: string,
): void {
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
     VALUES (?, ?, ?, 'NORMALIZED', 'v1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(id, projectId, worldMapId);
}

function insertTerrainEditRegion(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  terrainId: string,
): void {
  db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, 'Test Terrain Region', 'ZONE', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(id, projectId, terrainId);
}

function createPlaceInput(
  projectId: string,
  worldMapId: string,
  overrides: Partial<CreatePlaceInput> = {},
): CreatePlaceInput {
  return {
    projectId,
    worldMapId,
    name: 'Test Place',
    ...overrides,
  };
}

// ====================================================================
// Place Repository Tests
// ====================================================================

describe('PlaceRepository', () => {
  let db: BetterSqlite3Database;
  let repo: PlaceRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new PlaceRepository(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
    insertWorldMap(db, 'wm-1', PROJECT_ID);
    insertWorldMap(db, 'wm-2', PROJECT_ID_2);
  });

  afterEach(() => {
    db.close();
  });

  // ---- create ----
  describe('create', () => {
    it('should create a Place with default values', () => {
      const result = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.worldMapId).toBe('wm-1');
      expect(result.name).toBe('Test Place');
      expect(result.type).toBe('CUSTOM');
      expect(result.regionId).toBeNull();
      expect(result.position).toBeNull();
      expect(result.locationId).toBeNull();
      expect(result.locationProvenance).toBeNull();
      expect(result.terrainId).toBeNull();
      expect(result.terrainRegionId).toBeNull();
      expect(result.deletedAt).toBeNull();
    });

    it('should create a Place with all fields', () => {
      insertRegion(db, 'region-1', PROJECT_ID, 'wm-1');
      insertLocation(db, 'loc-1', PROJECT_ID);
      insertTerrain(db, 'terrain-1', PROJECT_ID, 'wm-1');
      insertTerrainEditRegion(db, 'tregion-1', PROJECT_ID, 'terrain-1');

      const result = repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', {
          regionId: 'region-1',
          name: 'Mountain Viewpoint',
          type: 'VIEWPOINT',
          description: 'A scenic viewpoint',
          position: { x: 10, y: 20, z: 5 },
          locationId: 'loc-1',
          locationProvenance: 'MANUAL',
          terrainId: 'terrain-1',
          terrainRegionId: 'tregion-1',
          metadata: '{"key":"value"}',
          sortOrder: 1,
        }),
      );

      expect(result.type).toBe('VIEWPOINT');
      expect(result.regionId).toBe('region-1');
      expect(result.description).toBe('A scenic viewpoint');
      expect(result.position).toEqual({ x: 10, y: 20, z: 5 });
      expect(result.locationId).toBe('loc-1');
      expect(result.locationProvenance).toBe('MANUAL');
      expect(result.terrainId).toBe('terrain-1');
      expect(result.terrainRegionId).toBe('tregion-1');
      expect(result.metadata).toBe('{"key":"value"}');
      expect(result.sortOrder).toBe(1);
    });

    it('should create a Place with each PlaceType', () => {
      const types = [
        'ROAD',
        'BRIDGE',
        'MOUNTAIN',
        'RIVER',
        'LAKE',
        'FOREST',
        'BUILDING_ENTRANCE',
        'VIEWPOINT',
        'CUSTOM',
      ];
      for (const type of types) {
        const result = repo.create(
          createPlaceInput(PROJECT_ID, 'wm-1', { name: `Place-${type}`, type: type as any }),
        );
        expect(result.type).toBe(type);
      }
      expect(repo.findByProjectId(PROJECT_ID)).toHaveLength(9);
    });
  });

  // ---- findById ----
  describe('findById', () => {
    it('should find a Place by ID', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      const found = repo.findById(created.id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
      expect(found!.name).toBe('Test Place');
    });

    it('should return null for non-existent ID', () => {
      expect(repo.findById('nonexistent')).toBeNull();
    });

    it('should not find soft-deleted Place', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      repo.softDelete(created.id);
      expect(repo.findById(created.id)).toBeNull();
    });

    it('should find soft-deleted Place with includeDeleted', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      repo.softDelete(created.id);
      expect(repo.findById(created.id, true)).not.toBeNull();
    });
  });

  // ---- findByIdAndProject ----
  describe('findByIdAndProject', () => {
    it('should find a Place by ID within project', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      const found = repo.findByIdAndProject(created.id, PROJECT_ID);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should return null for wrong project', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(repo.findByIdAndProject(created.id, PROJECT_ID_2)).toBeNull();
    });
  });

  // ---- update ----
  describe('update', () => {
    it('should update Place fields', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      const updated = repo.update(created.id, {
        name: 'Updated Place',
        type: 'MOUNTAIN',
        description: 'Updated description',
        position: { x: 50, y: 60 },
      });
      expect(updated.name).toBe('Updated Place');
      expect(updated.type).toBe('MOUNTAIN');
      expect(updated.description).toBe('Updated description');
      expect(updated.position).toEqual({ x: 50, y: 60 });
    });

    it('should clear nullable fields with null', () => {
      insertRegion(db, 'region-1', PROJECT_ID, 'wm-1');
      const created = repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', {
          regionId: 'region-1',
          description: 'Has description',
        }),
      );
      const updated = repo.update(created.id, {
        regionId: null,
        description: null,
      });
      expect(updated.regionId).toBeNull();
      expect(updated.description).toBeNull();
    });
  });

  // ---- softDelete / restore ----
  describe('softDelete / restore', () => {
    it('should soft delete and restore a Place', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      repo.softDelete(created.id);
      expect(repo.findById(created.id)).toBeNull();
      expect(repo.findById(created.id, true)).not.toBeNull();

      repo.restore(created.id);
      expect(repo.findById(created.id)).not.toBeNull();
    });
  });

  // ---- findByWorldMapId ----
  describe('findByWorldMapId', () => {
    it('should find places by world map', () => {
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { name: 'Place 1' }));
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { name: 'Place 2' }));
      const places = repo.findByWorldMapId('wm-1', PROJECT_ID);
      expect(places).toHaveLength(2);
    });

    it('should not find places from another project', () => {
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(repo.findByWorldMapId('wm-1', PROJECT_ID_2)).toHaveLength(0);
    });
  });

  // ---- findByRegionId ----
  describe('findByRegionId', () => {
    it('should find places by region', () => {
      insertRegion(db, 'region-1', PROJECT_ID, 'wm-1');
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { regionId: 'region-1' }));
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { regionId: 'region-1' }));
      const places = repo.findByRegionId('region-1', PROJECT_ID);
      expect(places).toHaveLength(2);
    });
  });

  // ---- findByLocationId ----
  describe('findByLocationId', () => {
    it('should find places linked to a location', () => {
      insertLocation(db, 'loc-1', PROJECT_ID);
      repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', { locationId: 'loc-1', locationProvenance: 'MANUAL' }),
      );
      const places = repo.findByLocationId('loc-1', PROJECT_ID);
      expect(places).toHaveLength(1);
      expect(places[0]!.locationProvenance).toBe('MANUAL');
    });
  });

  // ---- findByTerrainId ----
  describe('findByTerrainId', () => {
    it('should find places referencing a terrain', () => {
      insertTerrain(db, 'terrain-1', PROJECT_ID, 'wm-1');
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { terrainId: 'terrain-1' }));
      const places = repo.findByTerrainId('terrain-1', PROJECT_ID);
      expect(places).toHaveLength(1);
    });
  });

  // ---- existsByIdAndProject ----
  describe('existsByIdAndProject', () => {
    it('should return true for existing place in project', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(repo.existsByIdAndProject(created.id, PROJECT_ID)).toBe(true);
    });

    it('should return false for wrong project', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(repo.existsByIdAndProject(created.id, PROJECT_ID_2)).toBe(false);
    });
  });

  // ---- countByWorldMapId / countByLocationId / countByTerrainId ----
  describe('count queries', () => {
    it('should count places by world map', () => {
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(repo.countByWorldMapId('wm-1', PROJECT_ID)).toBe(2);
    });

    it('should count places by location', () => {
      insertLocation(db, 'loc-1', PROJECT_ID);
      repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', { locationId: 'loc-1', locationProvenance: 'COPIED' }),
      );
      expect(repo.countByLocationId('loc-1')).toBe(1);
    });

    it('should count places by terrain', () => {
      insertTerrain(db, 'terrain-1', PROJECT_ID, 'wm-1');
      repo.create(createPlaceInput(PROJECT_ID, 'wm-1', { terrainId: 'terrain-1' }));
      expect(repo.countByTerrainId('terrain-1')).toBe(1);
    });
  });

  // ---- Position JSON round-trip ----
  describe('position JSON', () => {
    it('should round-trip SpatialPosition with x, y, z', () => {
      const created = repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', {
          position: { x: 1.5, y: 2.5, z: 3.5 },
        }),
      );
      const found = repo.findById(created.id)!;
      expect(found.position).toEqual({ x: 1.5, y: 2.5, z: 3.5 });
    });

    it('should round-trip SpatialPosition with x, y only', () => {
      const created = repo.create(
        createPlaceInput(PROJECT_ID, 'wm-1', {
          position: { x: 10, y: 20 },
        }),
      );
      const found = repo.findById(created.id)!;
      expect(found.position).toEqual({ x: 10, y: 20 });
      expect(found.position!.z).toBeUndefined();
    });

    it('should handle null position', () => {
      const created = repo.create(createPlaceInput(PROJECT_ID, 'wm-1'));
      expect(created.position).toBeNull();
    });
  });

  // ---- Location provenance ----
  describe('location provenance', () => {
    it('should store and retrieve location provenance', () => {
      insertLocation(db, 'loc-1', PROJECT_ID);
      const provenances: Array<'MANUAL' | 'COPIED' | 'IMPORTED'> = ['MANUAL', 'COPIED', 'IMPORTED'];
      for (const p of provenances) {
        const created = repo.create(
          createPlaceInput(PROJECT_ID, 'wm-1', {
            name: `Place-${p}`,
            locationId: 'loc-1',
            locationProvenance: p,
          }),
        );
        expect(created.locationProvenance).toBe(p);
      }
    });
  });
});

/**
 * M08-B10 Place Search Service Tests
 *
 * Tests cover: A-O 15 categories
 * A. Basic search (no query, no filters)
 * B. Text query search (exact/prefix/substring/description matchKind)
 * C. Type filter (single + multiple OR semantics)
 * D. Region filter
 * E. Location filter
 * F. Terrain filter
 * G. TerrainRegion filter
 * H. WorldMap filter
 * I. Combined filters
 * J. Pagination (limit, offset)
 * K. Sort (name/type/sortOrder/createdAt, asc/desc, id tie-breaker)
 * L. Project isolation
 * M. Soft delete exclusion
 * N. Input validation
 * O. Edge cases (empty query, special chars, LIKE injection)
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { PlaceSearchService } from './place-search-service';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Test Database Setup ----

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

const PROJECT_ID = 'proj-search-1';
const PROJECT_ID_2 = 'proj-search-2';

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

/** Insert a place directly into t_place for search testing */
function insertPlace(
  db: BetterSqlite3Database,
  opts: {
    id: string;
    projectId: string;
    worldMapId: string;
    name: string;
    type?: string;
    description?: string | null;
    regionId?: string | null;
    locationId?: string | null;
    terrainId?: string | null;
    terrainRegionId?: string | null;
    sortOrder?: number;
    createdAt?: string;
    deletedAt?: string | null;
  },
): void {
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, description, position_json,
     location_id, location_provenance, terrain_id, terrain_region_id, metadata, sort_order, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, NULL, ?, ?, ?, ?)`,
  ).run(
    opts.id,
    opts.projectId,
    opts.worldMapId,
    opts.regionId ?? null,
    opts.name,
    opts.type ?? 'CUSTOM',
    opts.description ?? null,
    opts.locationId ?? null,
    opts.terrainId ?? null,
    opts.terrainRegionId ?? null,
    opts.sortOrder ?? 0,
    opts.createdAt ?? '2026-01-01T00:00:00Z',
    '2026-01-01T00:00:00Z',
    opts.deletedAt ?? null,
  );
}

// ====================================================================
// Place Search Service Tests
// ====================================================================

describe('PlaceSearchService', () => {
  let db: BetterSqlite3Database;
  let service: PlaceSearchService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    service = new PlaceSearchService(db as any);
    insertProject(db, PROJECT_ID, 'Search Project 1');
    insertProject(db, PROJECT_ID_2, 'Search Project 2');
    insertWorldMap(db, 'wm-s1', PROJECT_ID);
    insertWorldMap(db, 'wm-s2', PROJECT_ID_2);
  });

  afterEach(() => {
    db.close();
  });

  // ---- A. Basic search (no query, no filters) ----
  describe('A. Basic search', () => {
    it('should return all non-deleted places for a project', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      insertPlace(db, { id: 'p2', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Beta' });
      insertPlace(db, { id: 'p3', projectId: PROJECT_ID_2, worldMapId: 'wm-s2', name: 'Gamma' });

      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.total).toBe(2);
      expect(result.items).toHaveLength(2);
      expect(result.items.map((i) => i.name)).toEqual(['Alpha', 'Beta']);
    });

    it('should return empty result for project with no places', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.total).toBe(0);
      expect(result.items).toHaveLength(0);
    });

    it('should return matchKind=filter when no query', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.items[0]!.matchKind).toBe('filter');
    });
  });

  // ---- B. Text query search ----
  describe('B. Text query search', () => {
    beforeEach(() => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Golden Gate Bridge',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Golden Pavilion',
      });
      insertPlace(db, {
        id: 'p3',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Silver Gate',
        description: 'A golden sunset view',
      });
      insertPlace(db, {
        id: 'p4',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Mountain Peak',
      });
    });

    it('should find exact name match with matchKind=exact', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Golden Gate Bridge' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Golden Gate Bridge');
      expect(result.items[0]!.matchKind).toBe('exact');
    });

    it('should find prefix matches with matchKind=prefix', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Golden' });
      // 'Golden Gate Bridge' and 'Golden Pavilion' are prefix matches
      expect(result.total).toBe(3); // 2 name matches + 1 description match
      const nameMatches = result.items.filter((i) => i.matchKind === 'prefix');
      expect(nameMatches).toHaveLength(2);
    });

    it('should find substring matches with matchKind=substring', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Gate' });
      expect(result.total).toBe(2); // Golden Gate Bridge + Silver Gate
    });

    it('should find description matches with matchKind=description', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'sunset' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Silver Gate');
      expect(result.items[0]!.matchKind).toBe('description');
    });

    it('should be case-insensitive', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'golden' });
      expect(result.total).toBe(3); // 2 name + 1 description
    });

    it('should return empty for non-matching query', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'nonexistent' });
      expect(result.total).toBe(0);
      expect(result.items).toHaveLength(0);
    });
  });

  // ---- C. Type filter ----
  describe('C. Type filter', () => {
    beforeEach(() => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Road A',
        type: 'ROAD',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Bridge B',
        type: 'BRIDGE',
      });
      insertPlace(db, {
        id: 'p3',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Mountain C',
        type: 'MOUNTAIN',
      });
      insertPlace(db, {
        id: 'p4',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Custom D',
        type: 'CUSTOM',
      });
    });

    it('should filter by single type', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, types: ['ROAD'] });
      expect(result.total).toBe(1);
      expect(result.items[0]!.type).toBe('ROAD');
    });

    it('should filter by multiple types with OR semantics', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, types: ['ROAD', 'BRIDGE'] });
      expect(result.total).toBe(2);
      const types = result.items.map((i) => i.type);
      expect(types).toContain('ROAD');
      expect(types).toContain('BRIDGE');
    });

    it('should combine type filter with text query', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'B', types: ['BRIDGE'] });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Bridge B');
    });
  });

  // ---- D. Region filter ----
  describe('D. Region filter', () => {
    it('should filter by regionId', () => {
      insertRegion(db, 'reg-1', PROJECT_ID, 'wm-s1');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
        regionId: 'reg-1',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place B',
        regionId: null,
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, regionId: 'reg-1' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Place A');
    });
  });

  // ---- E. Location filter ----
  describe('E. Location filter', () => {
    it('should filter by locationId', () => {
      insertLocation(db, 'loc-1', PROJECT_ID);
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
        locationId: 'loc-1',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place B',
        locationId: null,
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, locationId: 'loc-1' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Place A');
    });
  });

  // ---- F. Terrain filter ----
  describe('F. Terrain filter', () => {
    it('should filter by terrainId', () => {
      insertTerrain(db, 'ter-1', PROJECT_ID, 'wm-s1');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
        terrainId: 'ter-1',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place B',
        terrainId: null,
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, terrainId: 'ter-1' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Place A');
    });
  });

  // ---- G. TerrainRegion filter ----
  describe('G. TerrainRegion filter', () => {
    it('should filter by terrainRegionId', () => {
      insertTerrain(db, 'ter-1', PROJECT_ID, 'wm-s1');
      insertTerrainEditRegion(db, 'treg-1', PROJECT_ID, 'ter-1');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
        terrainRegionId: 'treg-1',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place B',
        terrainRegionId: null,
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, terrainRegionId: 'treg-1' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Place A');
    });
  });

  // ---- H. WorldMap filter ----
  describe('H. WorldMap filter', () => {
    it('should filter by worldMapId', () => {
      insertWorldMap(db, 'wm-s3', PROJECT_ID);
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      insertPlace(db, { id: 'p2', projectId: PROJECT_ID, worldMapId: 'wm-s3', name: 'Place B' });

      const result = service.searchPlaces({ projectId: PROJECT_ID, worldMapId: 'wm-s1' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Place A');
    });
  });

  // ---- I. Combined filters ----
  describe('I. Combined filters', () => {
    it('should combine query + type + region', () => {
      insertRegion(db, 'reg-1', PROJECT_ID, 'wm-s1');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Golden Bridge',
        type: 'BRIDGE',
        regionId: 'reg-1',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Golden Road',
        type: 'ROAD',
        regionId: 'reg-1',
      });
      insertPlace(db, {
        id: 'p3',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Golden Mountain',
        type: 'MOUNTAIN',
        regionId: null,
      });

      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        query: 'Golden',
        types: ['BRIDGE'],
        regionId: 'reg-1',
      });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Golden Bridge');
    });

    it('should combine worldMapId + type filter', () => {
      insertWorldMap(db, 'wm-s3', PROJECT_ID);
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Road A',
        type: 'ROAD',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s3',
        name: 'Road B',
        type: 'ROAD',
      });
      insertPlace(db, {
        id: 'p3',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Bridge C',
        type: 'BRIDGE',
      });

      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        types: ['ROAD'],
      });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Road A');
    });
  });

  // ---- J. Pagination ----
  describe('J. Pagination', () => {
    beforeEach(() => {
      for (let i = 1; i <= 10; i++) {
        insertPlace(db, {
          id: `p${i}`,
          projectId: PROJECT_ID,
          worldMapId: 'wm-s1',
          name: `Place ${String(i).padStart(2, '0')}`,
          sortOrder: i,
        });
      }
    });

    it('should respect limit', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, limit: 3 });
      expect(result.total).toBe(10);
      expect(result.items).toHaveLength(3);
      expect(result.limit).toBe(3);
    });

    it('should respect offset', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, limit: 3, offset: 3 });
      expect(result.total).toBe(10);
      expect(result.items).toHaveLength(3);
      expect(result.offset).toBe(3);
      // Items should be different from first page
      expect(result.items[0]!.name).toBe('Place 04');
    });

    it('should default limit to 50', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.limit).toBe(50);
    });

    it('should cap limit at 200', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID, limit: 500 });
      expect(result.limit).toBe(200);
    });

    it('should default offset to 0', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.offset).toBe(0);
    });

    it('should return correct total regardless of pagination', () => {
      const page1 = service.searchPlaces({ projectId: PROJECT_ID, limit: 5, offset: 0 });
      const page2 = service.searchPlaces({ projectId: PROJECT_ID, limit: 5, offset: 5 });
      expect(page1.total).toBe(10);
      expect(page2.total).toBe(10);
      expect(page1.items).toHaveLength(5);
      expect(page2.items).toHaveLength(5);
    });
  });

  // ---- K. Sort ----
  describe('K. Sort', () => {
    beforeEach(() => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Zebra',
        type: 'ROAD',
        sortOrder: 1,
        createdAt: '2026-01-03T00:00:00Z',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Alpha',
        type: 'MOUNTAIN',
        sortOrder: 3,
        createdAt: '2026-01-01T00:00:00Z',
      });
      insertPlace(db, {
        id: 'p3',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Middle',
        type: 'BRIDGE',
        sortOrder: 2,
        createdAt: '2026-01-02T00:00:00Z',
      });
    });

    it('should sort by name asc by default', () => {
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.items.map((i) => i.name)).toEqual(['Alpha', 'Middle', 'Zebra']);
    });

    it('should sort by name desc', () => {
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        sortField: 'name',
        sortDirection: 'desc',
      });
      expect(result.items.map((i) => i.name)).toEqual(['Zebra', 'Middle', 'Alpha']);
    });

    it('should sort by type', () => {
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        sortField: 'type',
        sortDirection: 'asc',
      });
      expect(result.items.map((i) => i.type)).toEqual(['BRIDGE', 'MOUNTAIN', 'ROAD']);
    });

    it('should sort by sortOrder', () => {
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        sortField: 'sortOrder',
        sortDirection: 'asc',
      });
      expect(result.items.map((i) => i.sortOrder)).toEqual([1, 2, 3]);
    });

    it('should sort by sortOrder correctly for multi-digit values (no LOWER text semantics)', () => {
      // LOWER() on INTEGER would cause '10' < '2' in text comparison
      // Must use native numeric sort for sort_order
      insertPlace(db, {
        id: 'p10',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Multi Digit',
        sortOrder: 10,
      });
      insertPlace(db, {
        id: 'p20',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Twenty',
        sortOrder: 20,
      });
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        sortField: 'sortOrder',
        sortDirection: 'asc',
      });
      // Must be 1, 2, 3, 10, 20 — NOT 1, 10, 2, 20, 3 (text sort)
      expect(result.items.map((i) => i.sortOrder)).toEqual([1, 2, 3, 10, 20]);
    });

    it('should sort by createdAt', () => {
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        sortField: 'createdAt',
        sortDirection: 'asc',
      });
      expect(result.items.map((i) => i.createdAt)).toEqual([
        '2026-01-01T00:00:00Z',
        '2026-01-02T00:00:00Z',
        '2026-01-03T00:00:00Z',
      ]);
    });

    it('should use id as tie-breaker for deterministic ordering', () => {
      // Insert two places with same name
      insertPlace(db, {
        id: 'p5',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Same Name',
        sortOrder: 0,
      });
      insertPlace(db, {
        id: 'p4',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Same Name',
        sortOrder: 0,
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Same Name' });
      expect(result.items).toHaveLength(2);
      // p4 should come before p5 due to id tie-breaker
      expect(result.items[0]!.placeId).toBe('p4');
      expect(result.items[1]!.placeId).toBe('p5');
    });
  });

  // ---- L. Project isolation ----
  describe('L. Project isolation', () => {
    it('should only return places from the specified project', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Project 1 Place',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID_2,
        worldMapId: 'wm-s2',
        name: 'Project 2 Place',
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Project 1 Place');
    });

    it('should not leak cross-project data even with same query', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Shared Name',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID_2,
        worldMapId: 'wm-s2',
        name: 'Shared Name',
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Shared' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.projectId).toBe(PROJECT_ID);
    });
  });

  // ---- M. Soft delete exclusion ----
  describe('M. Soft delete exclusion', () => {
    it('should exclude soft-deleted places', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Active Place',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Deleted Place',
        deletedAt: '2026-01-01T00:00:00Z',
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Active Place');
    });

    it('should exclude soft-deleted places even with matching query', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Deleted Bridge',
        deletedAt: '2026-01-01T00:00:00Z',
      });
      insertPlace(db, {
        id: 'p2',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Active Bridge',
      });

      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Bridge' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Active Bridge');
    });
  });

  // ---- N. Input validation ----
  describe('N. Input validation', () => {
    it('should throw SEARCH_SCOPE_MISMATCH when projectId is empty', () => {
      expect(() => service.searchPlaces({ projectId: '' })).toThrow(HairuiboError);
      try {
        service.searchPlaces({ projectId: '' });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_SCOPE_MISMATCH);
      }
    });

    it('should throw SEARCH_FILTER_INVALID for invalid type', () => {
      expect(() =>
        service.searchPlaces({ projectId: PROJECT_ID, types: ['INVALID_TYPE' as any] }),
      ).toThrow(HairuiboError);
      try {
        service.searchPlaces({ projectId: PROJECT_ID, types: ['INVALID_TYPE' as any] });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_FILTER_INVALID);
      }
    });

    it('should throw SEARCH_LIMIT_INVALID for negative limit', () => {
      expect(() => service.searchPlaces({ projectId: PROJECT_ID, limit: -1 })).toThrow(
        HairuiboError,
      );
      try {
        service.searchPlaces({ projectId: PROJECT_ID, limit: -1 });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_LIMIT_INVALID);
      }
    });

    it('should throw SEARCH_LIMIT_INVALID for negative offset', () => {
      expect(() => service.searchPlaces({ projectId: PROJECT_ID, offset: -1 })).toThrow(
        HairuiboError,
      );
      try {
        service.searchPlaces({ projectId: PROJECT_ID, offset: -1 });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_LIMIT_INVALID);
      }
    });

    it('should throw SEARCH_SORT_INVALID for invalid sort field', () => {
      expect(() =>
        service.searchPlaces({ projectId: PROJECT_ID, sortField: 'invalid' as any }),
      ).toThrow(HairuiboError);
      try {
        service.searchPlaces({ projectId: PROJECT_ID, sortField: 'invalid' as any });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_SORT_INVALID);
      }
    });

    it('should throw SEARCH_SORT_INVALID for invalid sort direction', () => {
      expect(() =>
        service.searchPlaces({ projectId: PROJECT_ID, sortDirection: 'invalid' as any }),
      ).toThrow(HairuiboError);
      try {
        service.searchPlaces({ projectId: PROJECT_ID, sortDirection: 'invalid' as any });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_SORT_INVALID);
      }
    });

    it('should treat limit=0 as default (50)', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, limit: 0 });
      expect(result.limit).toBe(50);
    });

    it('should throw SEARCH_QUERY_INVALID for query exceeding 500 characters', () => {
      const longQuery = 'a'.repeat(501);
      expect(() => service.searchPlaces({ projectId: PROJECT_ID, query: longQuery })).toThrow(
        HairuiboError,
      );
      try {
        service.searchPlaces({ projectId: PROJECT_ID, query: longQuery });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SEARCH_QUERY_INVALID);
      }
    });

    it('should accept query at exactly 500 characters', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      const maxQuery = 'a'.repeat(500);
      // Should not throw — just return empty results since no match
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: maxQuery });
      expect(result.total).toBe(0);
    });
  });

  // ---- O. Edge cases ----
  describe('O. Edge cases', () => {
    it('should treat empty query as no query (filter mode)', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: '' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.matchKind).toBe('filter');
    });

    it('should treat whitespace-only query as no query', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: '   ' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.matchKind).toBe('filter');
    });

    it('should handle LIKE special characters safely (%, _)', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: '100% Complete',
      });
      insertPlace(db, { id: 'p2', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'test_value' });

      // Searching for '%' should not match everything
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: '%' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('100% Complete');

      // Searching for '_' should not match everything
      const result2 = service.searchPlaces({ projectId: PROJECT_ID, query: '_' });
      expect(result2.total).toBe(1);
      expect(result2.items[0]!.name).toBe('test_value');
    });

    it('should handle backslash in query', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Path\\To\\Place',
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID, query: 'Path\\' });
      expect(result.total).toBe(1);
      expect(result.items[0]!.name).toBe('Path\\To\\Place');
    });

    it('should return correct PlaceSearchResult structure', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Alpha' });
      const result = service.searchPlaces({ projectId: PROJECT_ID });

      // SQL injection safety: parameterized queries prevent injection
      const injectionResult = service.searchPlaces({
        projectId: PROJECT_ID,
        query: "'; DROP TABLE t_place; --",
      });
      expect(injectionResult.total).toBe(0);
      expect(result).toHaveProperty('items');
      expect(result).toHaveProperty('total');
      expect(result).toHaveProperty('limit');
      expect(result).toHaveProperty('offset');
      expect(Array.isArray(result.items)).toBe(true);
      expect(typeof result.total).toBe('number');
    });

    it('should return correct PlaceSearchResultItem fields', () => {
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Alpha',
        type: 'MOUNTAIN',
        description: 'A tall mountain',
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID });
      const item = result.items[0]!;
      expect(item.placeId).toBe('p1');
      expect(item.projectId).toBe(PROJECT_ID);
      expect(item.worldMapId).toBe('wm-s1');
      expect(item.name).toBe('Alpha');
      expect(item.type).toBe('MOUNTAIN');
      expect(item.description).toBe('A tall mountain');
      expect(item).toHaveProperty('regionId');
      expect(item).toHaveProperty('locationId');
      expect(item).toHaveProperty('terrainId');
      expect(item).toHaveProperty('terrainRegionId');
      expect(item).toHaveProperty('sortOrder');
      expect(item).toHaveProperty('createdAt');
      expect(item).toHaveProperty('matchKind');
    });
  });

  // ---- P. Cross-project filter guards ----
  describe('P. Cross-project filter guards', () => {
    it('worldMapId: foreign-project worldMapId returns 0 results (no entity leak)', () => {
      // wm-s2 belongs to PROJECT_ID_2
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, worldMapId: 'wm-s2' });
      expect(result.total).toBe(0);
    });

    it('worldMapId: nonexistent ID returns 0 results', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, worldMapId: 'nonexistent' });
      expect(result.total).toBe(0);
    });

    it('regionId: foreign-project region returns 0 results', () => {
      insertRegion(db, 'reg-foreign', PROJECT_ID_2, 'wm-s2');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID, regionId: 'reg-foreign' });
      expect(result.total).toBe(0);
    });

    it('regionId: nonexistent ID returns 0 results', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, regionId: 'nonexistent' });
      expect(result.total).toBe(0);
    });

    it('locationId: foreign-project location returns 0 results', () => {
      insertLocation(db, 'loc-foreign', PROJECT_ID_2);
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID, locationId: 'loc-foreign' });
      expect(result.total).toBe(0);
    });

    it('locationId: nonexistent ID returns 0 results', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, locationId: 'nonexistent' });
      expect(result.total).toBe(0);
    });

    it('terrainId: foreign-project terrain returns 0 results', () => {
      insertTerrain(db, 'ter-foreign', PROJECT_ID_2, 'wm-s2');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
      });
      const result = service.searchPlaces({ projectId: PROJECT_ID, terrainId: 'ter-foreign' });
      expect(result.total).toBe(0);
    });

    it('terrainId: nonexistent ID returns 0 results', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({ projectId: PROJECT_ID, terrainId: 'nonexistent' });
      expect(result.total).toBe(0);
    });

    it('terrainRegionId: foreign-project terrainRegion returns 0 results', () => {
      insertTerrain(db, 'ter-foreign', PROJECT_ID_2, 'wm-s2');
      insertTerrainEditRegion(db, 'treg-foreign', PROJECT_ID_2, 'ter-foreign');
      insertPlace(db, {
        id: 'p1',
        projectId: PROJECT_ID,
        worldMapId: 'wm-s1',
        name: 'Place A',
      });
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        terrainRegionId: 'treg-foreign',
      });
      expect(result.total).toBe(0);
    });

    it('terrainRegionId: nonexistent ID returns 0 results', () => {
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });
      const result = service.searchPlaces({
        projectId: PROJECT_ID,
        terrainRegionId: 'nonexistent',
      });
      expect(result.total).toBe(0);
    });

    it('cross-project filter behavior is indistinguishable from nonexistent filter', () => {
      // Both foreign and nonexistent IDs return 0 results
      // This prevents entity existence leakage
      insertPlace(db, { id: 'p1', projectId: PROJECT_ID, worldMapId: 'wm-s1', name: 'Place A' });

      const foreignResult = service.searchPlaces({ projectId: PROJECT_ID, worldMapId: 'wm-s2' });
      const nonexistentResult = service.searchPlaces({
        projectId: PROJECT_ID,
        worldMapId: 'nonexistent',
      });
      expect(foreignResult.total).toBe(0);
      expect(nonexistentResult.total).toBe(0);
      // Same behavior — no way to distinguish foreign-exists from nonexistent
    });
  });
});

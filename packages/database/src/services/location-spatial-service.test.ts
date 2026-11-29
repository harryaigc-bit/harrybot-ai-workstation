/**
 * M08-B02 Location Spatial Integration — Service & Repository Tests
 *
 * Tests cover:
 * - LocationSpatialService: bind, move, remove, context query, list, count
 * - SpatialAreaService delete guard with Location references (B02)
 * - LocationRepository: spatial binding methods (bindSpatialArea, unbindSpatialArea,
 *   findBySpatialAreaId, countBySpatialAreaId, findByIdAndProjectIncludeDeleted)
 * - Cross-project guards, soft-delete awareness, error codes
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { LocationRepository } from '../repositories/location-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { RegionRepository } from '../repositories/region-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import {
  LocationSpatialService,
  type LocationSpatialServiceDeps,
} from './location-spatial-service';
import { SpatialAreaService, type SpatialAreaServiceDeps } from './spatial-area-service';
import { HairuiboError, WORLD_MAP_ERROR_CODES, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Test Database Setup ----

/** Create an in-memory database with B01+B02 schema tables */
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
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_area (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      region_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'BUILDING',
      position_json TEXT,
      extent_json TEXT,
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (region_id) REFERENCES t_region(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_relation (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      world_map_id TEXT NOT NULL,
      source_area_id TEXT NOT NULL,
      target_area_id TEXT NOT NULL,
      direction TEXT NOT NULL,
      distance REAL,
      label TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE,
      FOREIGN KEY (source_area_id) REFERENCES t_spatial_area(id) ON DELETE CASCADE,
      FOREIGN KEY (target_area_id) REFERENCES t_spatial_area(id) ON DELETE CASCADE
    );

    -- B02: t_location table with spatial_area_id column
    CREATE TABLE IF NOT EXISTS t_location (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      spatial_area_id TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_world_map_project ON t_world_map(project_id);
    CREATE INDEX IF NOT EXISTS idx_world_map_status ON t_world_map(status);
    CREATE INDEX IF NOT EXISTS idx_world_map_deleted ON t_world_map(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_region_project ON t_region(project_id);
    CREATE INDEX IF NOT EXISTS idx_region_world_map ON t_region(world_map_id);
    CREATE INDEX IF NOT EXISTS idx_region_deleted ON t_region(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_spatial_area_project ON t_spatial_area(project_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_area_region ON t_spatial_area(region_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_area_world_map ON t_spatial_area(world_map_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_area_deleted ON t_spatial_area(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_spatial_relation_project ON t_spatial_relation(project_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_relation_world_map ON t_spatial_relation(world_map_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_relation_source ON t_spatial_relation(source_area_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_relation_target ON t_spatial_relation(target_area_id);
    CREATE INDEX IF NOT EXISTS idx_spatial_relation_deleted ON t_spatial_relation(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_location_spatial_area ON t_location(spatial_area_id);
    CREATE INDEX IF NOT EXISTS idx_location_project_spatial_area ON t_location(project_id, spatial_area_id);
  `);
  return db;
}

// ---- Helpers ----

const PROJECT_ID = 'proj-b02-1';
const PROJECT_ID_2 = 'proj-b02-2';

function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

function insertWorldMap(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name = 'Test WorldMap',
): void {
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status) VALUES (?, ?, ?, 'LOGICAL_2D', 'DRAFT')`,
  ).run(id, projectId, name);
}

function insertRegion(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  worldMapId: string,
  name = 'Test Region',
): void {
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, ?, 'DISTRICT')`,
  ).run(id, projectId, worldMapId, name);
}

function insertSpatialArea(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  regionId: string,
  worldMapId: string,
  name = 'Test Area',
): void {
  db.prepare(
    `INSERT INTO t_spatial_area (id, project_id, region_id, world_map_id, name, type) VALUES (?, ?, ?, ?, ?, 'BUILDING')`,
  ).run(id, projectId, regionId, worldMapId, name);
}

function insertLocation(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  spatialAreaId: string | null = null,
  name = 'Test Location',
): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, spatial_area_id) VALUES (?, ?, ?, ?)`,
  ).run(id, projectId, name, spatialAreaId);
}

function softDeleteSpatialArea(db: BetterSqlite3Database, id: string): void {
  db.prepare(`UPDATE t_spatial_area SET deleted_at = datetime('now') WHERE id = ?`).run(id);
}

// ====================================================================
// LocationSpatialService Tests
// ====================================================================

describe('LocationSpatialService', () => {
  let db: BetterSqlite3Database;
  let locationRepo: LocationRepository;
  let spatialAreaRepo: SpatialAreaRepository;
  let regionRepo: RegionRepository;
  let worldMapRepo: WorldMapRepository;
  let service: LocationSpatialService;

  // Test IDs
  const WM_ID = 'wm-b02-1';
  const REGION_ID = 'region-b02-1';
  const AREA_ID = 'area-b02-1';
  const AREA_ID_2 = 'area-b02-2';
  const LOC_ID = 'loc-b02-1';
  const LOC_ID_2 = 'loc-b02-2';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    locationRepo = new LocationRepository(db as any);
    spatialAreaRepo = new SpatialAreaRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    worldMapRepo = new WorldMapRepository(db as any);

    const deps: LocationSpatialServiceDeps = {
      locationRepo,
      spatialAreaRepo,
      regionRepo,
      worldMapRepo,
    };
    service = new LocationSpatialService(deps);

    // Seed common data
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
    insertWorldMap(db, WM_ID, PROJECT_ID);
    insertRegion(db, REGION_ID, PROJECT_ID, WM_ID);
    insertSpatialArea(db, AREA_ID, PROJECT_ID, REGION_ID, WM_ID);
    insertSpatialArea(db, AREA_ID_2, PROJECT_ID, REGION_ID, WM_ID);
  });

  afterEach(() => {
    db.close();
  });

  // ---- bindLocationToArea ----

  describe('bindLocationToArea', () => {
    it('should bind an unbound Location to a SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      const result = service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID);

      expect(result.spatialAreaId).toBe(AREA_ID);
    });

    it('should throw LOCATION_NOT_FOUND if Location does not exist', () => {
      expect(() => service.bindLocationToArea('nonexistent', PROJECT_ID, AREA_ID)).toThrow(
        HairuiboError,
      );
      try {
        service.bindLocationToArea('nonexistent', PROJECT_ID, AREA_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });

    it('should throw LOCATION_NOT_FOUND if Location belongs to different project', () => {
      insertLocation(db, LOC_ID, PROJECT_ID_2);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID)).toThrow(HairuiboError);
    });

    it('should throw LOCATION_SPATIAL_AREA_NOT_FOUND if SpatialArea does not exist', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, 'nonexistent')).toThrow(
        HairuiboError,
      );
      try {
        service.bindLocationToArea(LOC_ID, PROJECT_ID, 'nonexistent');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_NOT_FOUND,
        );
      }
    });

    it('should throw LOCATION_SPATIAL_AREA_NOT_FOUND if SpatialArea belongs to different project', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);
      // Create area in project 2
      const WM2 = 'wm-b02-2';
      const REGION2 = 'region-b02-2';
      const AREA2 = 'area-cross-project';
      insertWorldMap(db, WM2, PROJECT_ID_2);
      insertRegion(db, REGION2, PROJECT_ID_2, WM2);
      insertSpatialArea(db, AREA2, PROJECT_ID_2, REGION2, WM2);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA2)).toThrow(HairuiboError);
    });

    it('should throw LOCATION_SPATIAL_SAME_AREA if already bound to the same SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID)).toThrow(HairuiboError);
      try {
        service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_SAME_AREA);
      }
    });

    it('should throw LOCATION_SPATIAL_ALREADY_BOUND if already bound to a different SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID_2)).toThrow(
        HairuiboError,
      );
      try {
        service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID_2);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_ALREADY_BOUND,
        );
      }
    });

    it('should throw LOCATION_SPATIAL_AREA_DELETED if binding to a soft-deleted SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);
      softDeleteSpatialArea(db, AREA_ID);

      expect(() => service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID)).toThrow(HairuiboError);
      try {
        service.bindLocationToArea(LOC_ID, PROJECT_ID, AREA_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_DELETED);
      }
    });
  });

  // ---- moveLocationToArea ----

  describe('moveLocationToArea', () => {
    it('should move a Location from one SpatialArea to another', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      const result = service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID_2);

      expect(result.spatialAreaId).toBe(AREA_ID_2);
    });

    it('should bind an unbound Location when moving (acts as initial bind)', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      const result = service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID);

      expect(result.spatialAreaId).toBe(AREA_ID);
    });

    it('should throw LOCATION_NOT_FOUND if Location does not exist', () => {
      expect(() => service.moveLocationToArea('nonexistent', PROJECT_ID, AREA_ID)).toThrow(
        HairuiboError,
      );
    });

    it('should throw LOCATION_SPATIAL_AREA_NOT_FOUND if new SpatialArea does not exist', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      expect(() => service.moveLocationToArea(LOC_ID, PROJECT_ID, 'nonexistent')).toThrow(
        HairuiboError,
      );
    });

    it('should throw LOCATION_SPATIAL_SAME_AREA if moving to the same area', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      expect(() => service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID)).toThrow(HairuiboError);
      try {
        service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_SAME_AREA);
      }
    });

    it('should throw LOCATION_SPATIAL_AREA_DELETED if moving to a soft-deleted SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      softDeleteSpatialArea(db, AREA_ID_2);

      expect(() => service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID_2)).toThrow(
        HairuiboError,
      );
      try {
        service.moveLocationToArea(LOC_ID, PROJECT_ID, AREA_ID_2);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_DELETED);
      }
    });
  });

  // ---- removeLocationFromArea ----

  describe('removeLocationFromArea', () => {
    it('should unbind a Location from its SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      const result = service.removeLocationFromArea(LOC_ID, PROJECT_ID);

      expect(result.spatialAreaId).toBeNull();
    });

    it('should throw LOCATION_NOT_FOUND if Location does not exist', () => {
      expect(() => service.removeLocationFromArea('nonexistent', PROJECT_ID)).toThrow(
        HairuiboError,
      );
    });

    it('should throw LOCATION_SPATIAL_NOT_BOUND if Location is not bound', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      expect(() => service.removeLocationFromArea(LOC_ID, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.removeLocationFromArea(LOC_ID, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_NOT_BOUND);
      }
    });
  });

  // ---- getLocationSpatialContext ----

  describe('getLocationSpatialContext', () => {
    it('should return full context when Location is bound to an active SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

      const ctx = service.getLocationSpatialContext(LOC_ID, PROJECT_ID);

      expect(ctx.location.id).toBe(LOC_ID);
      expect(ctx.location.spatialAreaId).toBe(AREA_ID);
      expect(ctx.spatialArea).not.toBeNull();
      expect(ctx.spatialArea!.id).toBe(AREA_ID);
      expect(ctx.region).not.toBeNull();
      expect(ctx.region!.id).toBe(REGION_ID);
      expect(ctx.worldMap).not.toBeNull();
      expect(ctx.worldMap!.id).toBe(WM_ID);
    });

    it('should return null spatial context when Location is not bound', () => {
      insertLocation(db, LOC_ID, PROJECT_ID);

      const ctx = service.getLocationSpatialContext(LOC_ID, PROJECT_ID);

      expect(ctx.location.id).toBe(LOC_ID);
      expect(ctx.spatialArea).toBeNull();
      expect(ctx.region).toBeNull();
      expect(ctx.worldMap).toBeNull();
    });

    it('should return null chain when SpatialArea is soft-deleted', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      softDeleteSpatialArea(db, AREA_ID);

      const ctx = service.getLocationSpatialContext(LOC_ID, PROJECT_ID);

      expect(ctx.location.id).toBe(LOC_ID);
      expect(ctx.spatialArea).toBeNull();
      expect(ctx.region).toBeNull();
      expect(ctx.worldMap).toBeNull();
    });

    it('should return SpatialArea but null Region when Region is soft-deleted', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      db.prepare(`UPDATE t_region SET deleted_at = datetime('now') WHERE id = ?`).run(REGION_ID);

      const ctx = service.getLocationSpatialContext(LOC_ID, PROJECT_ID);

      expect(ctx.spatialArea).not.toBeNull();
      expect(ctx.region).toBeNull();
      expect(ctx.worldMap).toBeNull();
    });

    it('should throw LOCATION_NOT_FOUND if Location does not exist', () => {
      expect(() => service.getLocationSpatialContext('nonexistent', PROJECT_ID)).toThrow(
        HairuiboError,
      );
    });

    it('should throw LOCATION_NOT_FOUND if Location belongs to different project', () => {
      insertLocation(db, LOC_ID, PROJECT_ID_2);

      expect(() => service.getLocationSpatialContext(LOC_ID, PROJECT_ID)).toThrow(HairuiboError);
    });
  });

  // ---- listLocationsBySpatialArea ----

  describe('listLocationsBySpatialArea', () => {
    it('should list all Locations bound to a SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      insertLocation(db, LOC_ID_2, PROJECT_ID, AREA_ID);

      const locations = service.listLocationsBySpatialArea(AREA_ID, PROJECT_ID);

      expect(locations).toHaveLength(2);
      expect(locations.map((l) => l.id)).toContain(LOC_ID);
      expect(locations.map((l) => l.id)).toContain(LOC_ID_2);
    });

    it('should return empty array when no Locations are bound', () => {
      const locations = service.listLocationsBySpatialArea(AREA_ID, PROJECT_ID);

      expect(locations).toHaveLength(0);
    });

    it('should not return Locations from a different project', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      // Insert a location in project 2 bound to a different area
      const WM2 = 'wm-b02-list2';
      const REGION2 = 'region-b02-list2';
      const AREA_P2 = 'area-b02-p2';
      insertWorldMap(db, WM2, PROJECT_ID_2);
      insertRegion(db, REGION2, PROJECT_ID_2, WM2);
      insertSpatialArea(db, AREA_P2, PROJECT_ID_2, REGION2, WM2);
      insertLocation(db, 'loc-p2', PROJECT_ID_2, AREA_P2);

      const locations = service.listLocationsBySpatialArea(AREA_ID, PROJECT_ID);

      expect(locations).toHaveLength(1);
      expect(locations[0]!.id).toBe(LOC_ID);
    });
  });

  // ---- countLocationsBySpatialArea ----

  describe('countLocationsBySpatialArea', () => {
    it('should count Locations bound to a SpatialArea', () => {
      insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);
      insertLocation(db, LOC_ID_2, PROJECT_ID, AREA_ID);

      const count = service.countLocationsBySpatialArea(AREA_ID);

      expect(count).toBe(2);
    });

    it('should return 0 when no Locations are bound', () => {
      const count = service.countLocationsBySpatialArea(AREA_ID);

      expect(count).toBe(0);
    });
  });
});

// ====================================================================
// SpatialAreaService Delete Guard (B02) — Location Reference Check
// ====================================================================

describe('SpatialAreaService delete guard with Location references (B02)', () => {
  let db: BetterSqlite3Database;
  let locationRepo: LocationRepository;
  let spatialAreaRepo: SpatialAreaRepository;
  let regionRepo: RegionRepository;
  let worldMapRepo: WorldMapRepository;
  let service: SpatialAreaService;

  const WM_ID = 'wm-guard-1';
  const REGION_ID = 'region-guard-1';
  const AREA_ID = 'area-guard-1';
  const LOC_ID = 'loc-guard-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    locationRepo = new LocationRepository(db as any);
    spatialAreaRepo = new SpatialAreaRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    worldMapRepo = new WorldMapRepository(db as any);

    const deps: SpatialAreaServiceDeps = {
      spatialAreaRepo,
      regionRepo,
      worldMapRepo,
      locationRepo,
    };
    service = new SpatialAreaService(deps);

    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertWorldMap(db, WM_ID, PROJECT_ID);
    insertRegion(db, REGION_ID, PROJECT_ID, WM_ID);
    insertSpatialArea(db, AREA_ID, PROJECT_ID, REGION_ID, WM_ID);
  });

  afterEach(() => {
    db.close();
  });

  it('should delete SpatialArea when no Locations are bound', () => {
    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).not.toThrow();

    // Verify soft-deleted
    const area = spatialAreaRepo.findById(AREA_ID, true);
    expect(area).not.toBeNull();
    expect(area!.deletedAt).not.toBeNull();
  });

  it('should throw SPATIAL_AREA_HAS_LOCATIONS when Locations are bound', () => {
    insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).toThrow(HairuiboError);
    try {
      service.deleteSpatialArea(AREA_ID, PROJECT_ID);
    } catch (e) {
      expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_LOCATIONS);
    }

    // Verify NOT deleted
    const area = spatialAreaRepo.findById(AREA_ID, false);
    expect(area).not.toBeNull();
    expect(area!.deletedAt).toBeNull();
  });

  it('should allow delete after all Locations are unbound', () => {
    insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

    // Unbind the location
    locationRepo.unbindSpatialArea(LOC_ID);

    // Now delete should succeed
    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).not.toThrow();
  });

  it('should count soft-deleted Locations as bound references (integrity guard)', () => {
    insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

    // Soft-delete the location
    db.prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`).run(LOC_ID);

    // Delete should FAIL because the soft-deleted location still holds spatial_area_id
    // This prevents: bind→softDelete Location→delete Area→restore Location→dangling reference
    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).toThrow(HairuiboError);
    try {
      service.deleteSpatialArea(AREA_ID, PROJECT_ID);
    } catch (e) {
      expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_LOCATIONS);
    }

    // Verify NOT deleted
    const area = spatialAreaRepo.findById(AREA_ID, false);
    expect(area).not.toBeNull();
    expect(area!.deletedAt).toBeNull();
  });

  it('should prevent dangling reference after Location restore (integrity attack vector)', () => {
    // Attack vector: bind→softDelete Location→delete Area→restore Location→dangling reference
    // The delete guard blocks this at step 3 (delete Area fails)
    insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

    // Step 1: Soft-delete the Location (spatial_area_id is retained)
    db.prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`).run(LOC_ID);

    // Step 2: Attempt to delete the SpatialArea — should FAIL
    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).toThrow(HairuiboError);

    // Step 3: Restore the Location — binding should still be intact
    db.prepare(`UPDATE t_location SET deleted_at = NULL WHERE id = ?`).run(LOC_ID);
    const restoredLoc = locationRepo.findByIdAndProject(LOC_ID, PROJECT_ID);
    expect(restoredLoc).not.toBeNull();
    expect(restoredLoc!.spatialAreaId).toBe(AREA_ID);

    // Step 4: Verify SpatialArea is still active (not deleted)
    const area = spatialAreaRepo.findById(AREA_ID, false);
    expect(area).not.toBeNull();
    expect(area!.deletedAt).toBeNull();
  });

  it('should allow delete after explicit unbind even if Location was previously soft-deleted and restored', () => {
    insertLocation(db, LOC_ID, PROJECT_ID, AREA_ID);

    // Soft-delete and restore the Location
    db.prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`).run(LOC_ID);
    db.prepare(`UPDATE t_location SET deleted_at = NULL WHERE id = ?`).run(LOC_ID);

    // Explicitly unbind the Location
    locationRepo.unbindSpatialArea(LOC_ID);

    // Now delete should succeed
    expect(() => service.deleteSpatialArea(AREA_ID, PROJECT_ID)).not.toThrow();
  });
});

// ====================================================================
// LocationRepository Spatial Binding Methods (B02)
// ====================================================================

describe('LocationRepository spatial binding methods (B02)', () => {
  let db: BetterSqlite3Database;
  let repo: LocationRepository;

  const LOC_ID = 'loc-repo-1';
  const AREA_ID = 'area-repo-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new LocationRepository(db as any);

    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertWorldMap(db, 'wm-repo-1', PROJECT_ID);
    insertRegion(db, 'region-repo-1', PROJECT_ID, 'wm-repo-1');
    insertSpatialArea(db, AREA_ID, PROJECT_ID, 'region-repo-1', 'wm-repo-1');
    insertLocation(db, LOC_ID, PROJECT_ID);
  });

  afterEach(() => {
    db.close();
  });

  describe('bindSpatialArea', () => {
    it('should set spatial_area_id on a Location', () => {
      repo.bindSpatialArea(LOC_ID, AREA_ID);

      const loc = repo.findById(LOC_ID, false);
      expect(loc).not.toBeNull();
      expect(loc!.spatialAreaId).toBe(AREA_ID);
    });

    it('should throw LOCATION_NOT_FOUND for nonexistent Location', () => {
      expect(() => repo.bindSpatialArea('nonexistent', AREA_ID)).toThrow(HairuiboError);
    });
  });

  describe('unbindSpatialArea', () => {
    it('should set spatial_area_id to NULL', () => {
      repo.bindSpatialArea(LOC_ID, AREA_ID);
      repo.unbindSpatialArea(LOC_ID);

      const loc = repo.findById(LOC_ID, false);
      expect(loc).not.toBeNull();
      expect(loc!.spatialAreaId).toBeNull();
    });

    it('should throw LOCATION_NOT_FOUND for nonexistent Location', () => {
      expect(() => repo.unbindSpatialArea('nonexistent')).toThrow(HairuiboError);
    });
  });

  describe('findBySpatialAreaId', () => {
    it('should return Locations bound to a SpatialArea', () => {
      repo.bindSpatialArea(LOC_ID, AREA_ID);

      const locations = repo.findBySpatialAreaId(AREA_ID, PROJECT_ID);

      expect(locations).toHaveLength(1);
      expect(locations[0]!.id).toBe(LOC_ID);
    });

    it('should return empty array for unbound SpatialArea', () => {
      const locations = repo.findBySpatialAreaId(AREA_ID, PROJECT_ID);

      expect(locations).toHaveLength(0);
    });
  });

  describe('countBySpatialAreaId', () => {
    it('should count Locations bound to a SpatialArea', () => {
      repo.bindSpatialArea(LOC_ID, AREA_ID);
      insertLocation(db, 'loc-repo-2', PROJECT_ID);
      repo.bindSpatialArea('loc-repo-2', AREA_ID);

      expect(repo.countBySpatialAreaId(AREA_ID)).toBe(2);
    });

    it('should return 0 for unbound SpatialArea', () => {
      expect(repo.countBySpatialAreaId(AREA_ID)).toBe(0);
    });
  });

  describe('countBySpatialAreaIdIncludeDeleted', () => {
    it('should count ALL Locations including soft-deleted', () => {
      repo.bindSpatialArea(LOC_ID, AREA_ID);
      insertLocation(db, 'loc-repo-2', PROJECT_ID);
      repo.bindSpatialArea('loc-repo-2', AREA_ID);

      // Soft-delete one location
      db.prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`).run(LOC_ID);

      // countBySpatialAreaId excludes soft-deleted
      expect(repo.countBySpatialAreaId(AREA_ID)).toBe(1);
      // countBySpatialAreaIdIncludeDeleted includes soft-deleted
      expect(repo.countBySpatialAreaIdIncludeDeleted(AREA_ID)).toBe(2);
    });

    it('should return 0 for unbound SpatialArea', () => {
      expect(repo.countBySpatialAreaIdIncludeDeleted(AREA_ID)).toBe(0);
    });
  });

  describe('findByIdAndProjectIncludeDeleted', () => {
    it('should find an active Location', () => {
      const loc = repo.findByIdAndProjectIncludeDeleted(LOC_ID, PROJECT_ID);

      expect(loc).not.toBeNull();
      expect(loc!.id).toBe(LOC_ID);
    });

    it('should find a soft-deleted Location', () => {
      db.prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`).run(LOC_ID);

      const loc = repo.findByIdAndProjectIncludeDeleted(LOC_ID, PROJECT_ID);

      expect(loc).not.toBeNull();
      expect(loc!.deletedAt).not.toBeNull();
    });

    it('should return null for wrong project', () => {
      const loc = repo.findByIdAndProjectIncludeDeleted(LOC_ID, PROJECT_ID_2);

      expect(loc).toBeNull();
    });
  });
});

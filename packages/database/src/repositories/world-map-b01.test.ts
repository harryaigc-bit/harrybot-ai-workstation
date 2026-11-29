/**
 * M08-B01 World Spatial Data Foundation — Repository & Service Tests
 *
 * Tests cover: CRUD, project-scoped queries, JSON column mapping,
 * soft delete/restore, hierarchy guards, FK validation, cross-project guards.
 *
 * Hierarchy: WorldMap → Region → SpatialArea → SpatialRelation
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { WorldMapRepository } from '../repositories/world-map-repository';
import { RegionRepository } from '../repositories/region-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { SpatialRelationRepository } from '../repositories/spatial-relation-repository';
import { LocationRepository } from '../repositories/location-repository';
import { WorldMapService } from '../services/world-map-service';
import { RegionService, type RegionServiceDeps } from '../services/region-service';
import { SpatialAreaService, type SpatialAreaServiceDeps } from '../services/spatial-area-service';
import {
  SpatialRelationService,
  type SpatialRelationServiceDeps,
} from '../services/spatial-relation-service';
import type {
  CreateWorldMapInput,
  CreateRegionInput,
  CreateSpatialAreaInput,
  CreateSpatialRelationInput,
} from '@hairuibo/shared-types';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Test Database Setup ----

/** Create an in-memory database with B01 schema tables */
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

    -- B02: t_location table for Location reference guard in SpatialAreaService.deleteSpatialArea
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
    CREATE INDEX IF NOT EXISTS idx_location_spatial_area ON t_location(spatial_area_id);
    CREATE INDEX IF NOT EXISTS idx_location_project_spatial_area ON t_location(project_id, spatial_area_id);
  `);
  return db;
}

// ---- Helpers ----

const PROJECT_ID = 'proj-1';
const PROJECT_ID_2 = 'proj-2';

function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

function createWorldMapInput(
  projectId: string,
  overrides: Record<string, unknown> = {},
): CreateWorldMapInput {
  return {
    projectId,
    name: 'Test WorldMap',
    ...overrides,
  };
}

function createRegionInput(
  projectId: string,
  worldMapId: string,
  overrides: Record<string, unknown> = {},
): CreateRegionInput {
  return {
    projectId,
    worldMapId,
    name: 'Test Region',
    ...overrides,
  };
}

function createSpatialAreaInput(
  projectId: string,
  regionId: string,
  worldMapId: string,
  overrides: Record<string, unknown> = {},
): CreateSpatialAreaInput {
  return {
    projectId,
    regionId,
    worldMapId,
    name: 'Test Area',
    ...overrides,
  };
}

function createSpatialRelationInput(
  projectId: string,
  worldMapId: string,
  sourceAreaId: string,
  targetAreaId: string,
  overrides: Record<string, unknown> = {},
): CreateSpatialRelationInput {
  return {
    projectId,
    worldMapId,
    sourceAreaId,
    targetAreaId,
    direction: 'NORTH',
    ...overrides,
  };
}

// ====================================================================
// WorldMap Repository Tests
// ====================================================================

describe('WorldMapRepository', () => {
  let db: BetterSqlite3Database;
  let repo: WorldMapRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new WorldMapRepository(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('create', () => {
    it('should create a WorldMap with default values', () => {
      const result = repo.create(createWorldMapInput(PROJECT_ID));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.name).toBe('Test WorldMap');
      expect(result.coordSystem).toBe('LOGICAL_2D');
      expect(result.status).toBe('DRAFT');
      expect(result.extent).toBeNull();
      expect(result.deletedAt).toBeNull();
    });

    it('should create a WorldMap with extent JSON', () => {
      const result = repo.create(
        createWorldMapInput(PROJECT_ID, {
          extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
          status: 'ACTIVE',
        }),
      );
      expect(result.extent).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 100 });
      expect(result.status).toBe('ACTIVE');
    });
  });

  describe('findByIdAndProject', () => {
    it('should find a WorldMap by ID within project', () => {
      const created = repo.create(createWorldMapInput(PROJECT_ID));
      const found = repo.findByIdAndProject(created.id, PROJECT_ID);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should return null for cross-project access', () => {
      const created = repo.create(createWorldMapInput(PROJECT_ID));
      const found = repo.findByIdAndProject(created.id, PROJECT_ID_2);
      expect(found).toBeNull();
    });
  });

  describe('findByProjectId', () => {
    it('should list WorldMaps for a project with pagination', () => {
      repo.create(createWorldMapInput(PROJECT_ID, { name: 'WM 1' }));
      repo.create(createWorldMapInput(PROJECT_ID, { name: 'WM 2' }));
      repo.create(createWorldMapInput(PROJECT_ID_2, { name: 'WM 3' }));

      const result = repo.findByProjectId(PROJECT_ID);
      expect(result.records).toHaveLength(2);
      expect(result.total).toBe(2);
    });
  });

  describe('findByStatus', () => {
    it('should find WorldMaps by status within a project', () => {
      repo.create(createWorldMapInput(PROJECT_ID, { status: 'DRAFT' }));
      repo.create(createWorldMapInput(PROJECT_ID, { status: 'ACTIVE' }));
      repo.create(createWorldMapInput(PROJECT_ID, { status: 'ACTIVE' }));

      const active = repo.findByStatus(PROJECT_ID, 'ACTIVE');
      expect(active).toHaveLength(2);
    });
  });

  describe('countRegionsByWorldMapId', () => {
    it('should count regions for a WorldMap', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      const regionRepo = new RegionRepository(db as any);
      regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      regionRepo.create(createRegionInput(PROJECT_ID, wm.id));

      expect(repo.countRegionsByWorldMapId(wm.id)).toBe(2);
    });

    it('should return 0 for WorldMap with no regions', () => {
      const wm = repo.create(createWorldMapInput(PROJECT_ID));
      expect(repo.countRegionsByWorldMapId(wm.id)).toBe(0);
    });
  });

  describe('softDelete / restore', () => {
    it('should soft-delete and restore a WorldMap', () => {
      const created = repo.create(createWorldMapInput(PROJECT_ID));
      repo.softDelete(created.id);
      expect(repo.findByIdAndProject(created.id, PROJECT_ID)).toBeNull();

      repo.restore(created.id);
      const restored = repo.findByIdAndProject(created.id, PROJECT_ID);
      expect(restored).not.toBeNull();
      expect(restored!.deletedAt).toBeNull();
    });
  });
});

// ====================================================================
// Region Repository Tests
// ====================================================================

describe('RegionRepository', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('create', () => {
    it('should create a Region with default values', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const result = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.worldMapId).toBe(wm.id);
      expect(result.name).toBe('Test Region');
      expect(result.type).toBe('DISTRICT');
      expect(result.extent).toBeNull();
    });
  });

  describe('findByIdAndProject', () => {
    it('should find a Region by ID within project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const found = regionRepo.findByIdAndProject(created.id, PROJECT_ID);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should return null for cross-project access', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      expect(regionRepo.findByIdAndProject(created.id, PROJECT_ID_2)).toBeNull();
    });
  });

  describe('findByWorldMapId', () => {
    it('should list Regions for a WorldMap within a project', () => {
      const wm1 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM1' }));
      const wm2 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM2' }));
      regionRepo.create(createRegionInput(PROJECT_ID, wm1.id, { name: 'R1' }));
      regionRepo.create(createRegionInput(PROJECT_ID, wm1.id, { name: 'R2' }));
      regionRepo.create(createRegionInput(PROJECT_ID, wm2.id, { name: 'R3' }));

      const regions = regionRepo.findByWorldMapId(wm1.id, PROJECT_ID);
      expect(regions).toHaveLength(2);
    });
  });

  describe('countSpatialAreasByRegionId', () => {
    it('should count spatial areas for a Region', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const areaRepo = new SpatialAreaRepository(db as any);
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));

      expect(regionRepo.countSpatialAreasByRegionId(region.id)).toBe(2);
    });
  });
});

// ====================================================================
// SpatialArea Repository Tests
// ====================================================================

describe('SpatialAreaRepository', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;
  let areaRepo: SpatialAreaRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    areaRepo = new SpatialAreaRepository(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('create', () => {
    it('should create a SpatialArea with default values', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const result = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.regionId).toBe(region.id);
      expect(result.worldMapId).toBe(wm.id);
      expect(result.type).toBe('BUILDING');
      expect(result.position).toBeNull();
      expect(result.extent).toBeNull();
    });

    it('should create a SpatialArea with position and extent JSON', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const result = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, {
          position: { x: 10, y: 20 },
          extent: { minX: 0, minY: 0, maxX: 50, maxY: 50 },
        }),
      );
      expect(result.position).toEqual({ x: 10, y: 20 });
      expect(result.extent).toEqual({ minX: 0, minY: 0, maxX: 50, maxY: 50 });
    });
  });

  describe('findByIdAndProject', () => {
    it('should find a SpatialArea by ID within project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const found = areaRepo.findByIdAndProject(created.id, PROJECT_ID);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });
  });

  describe('findByRegionId', () => {
    it('should list SpatialAreas for a Region within a project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const r1 = regionRepo.create(createRegionInput(PROJECT_ID, wm.id, { name: 'R1' }));
      const r2 = regionRepo.create(createRegionInput(PROJECT_ID, wm.id, { name: 'R2' }));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, r1.id, wm.id, { name: 'A1' }));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, r1.id, wm.id, { name: 'A2' }));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, r2.id, wm.id, { name: 'A3' }));

      expect(areaRepo.findByRegionId(r1.id, PROJECT_ID)).toHaveLength(2);
    });
  });

  describe('findByWorldMapId', () => {
    it('should list SpatialAreas for a WorldMap within a project', () => {
      const wm1 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM1' }));
      const wm2 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM2' }));
      const r1 = regionRepo.create(createRegionInput(PROJECT_ID, wm1.id));
      const r2 = regionRepo.create(createRegionInput(PROJECT_ID, wm2.id));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, r1.id, wm1.id));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, r2.id, wm2.id));

      expect(areaRepo.findByWorldMapId(wm1.id, PROJECT_ID)).toHaveLength(1);
    });
  });

  describe('countRelationsByAreaId', () => {
    it('should count relations involving a SpatialArea', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A1' }),
      );
      const a2 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A2' }),
      );
      const relRepo = new SpatialRelationRepository(db as any);
      relRepo.create(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));
      relRepo.create(
        createSpatialRelationInput(PROJECT_ID, wm.id, a2.id, a1.id, { direction: 'SOUTH' }),
      );

      // a1 has 1 as source + 1 as target = 2
      expect(areaRepo.countRelationsByAreaId(a1.id)).toBe(2);
      // a2 has 1 as source + 1 as target = 2
      expect(areaRepo.countRelationsByAreaId(a2.id)).toBe(2);
    });
  });
});

// ====================================================================
// SpatialRelation Repository Tests
// ====================================================================

describe('SpatialRelationRepository', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;
  let areaRepo: SpatialAreaRepository;
  let relRepo: SpatialRelationRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    areaRepo = new SpatialAreaRepository(db as any);
    relRepo = new SpatialRelationRepository(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('create', () => {
    it('should create a SpatialRelation', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A1' }),
      );
      const a2 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A2' }),
      );
      const result = relRepo.create(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.worldMapId).toBe(wm.id);
      expect(result.sourceAreaId).toBe(a1.id);
      expect(result.targetAreaId).toBe(a2.id);
      expect(result.direction).toBe('NORTH');
      expect(result.distance).toBeNull();
    });

    it('should create a SpatialRelation with distance and label', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const result = relRepo.create(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id, {
          distance: 50.5,
          label: 'Nearby',
        }),
      );
      expect(result.distance).toBe(50.5);
      expect(result.label).toBe('Nearby');
    });
  });

  describe('findByWorldMapId', () => {
    it('should list relations for a WorldMap', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      relRepo.create(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));

      expect(relRepo.findByWorldMapId(wm.id, PROJECT_ID)).toHaveLength(1);
    });
  });

  describe('findBySourceAreaId / findByTargetAreaId', () => {
    it('should find relations by source and target area', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      relRepo.create(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));

      expect(relRepo.findBySourceAreaId(a1.id, PROJECT_ID)).toHaveLength(1);
      expect(relRepo.findBySourceAreaId(a2.id, PROJECT_ID)).toHaveLength(0);
      expect(relRepo.findByTargetAreaId(a2.id, PROJECT_ID)).toHaveLength(1);
      expect(relRepo.findByTargetAreaId(a1.id, PROJECT_ID)).toHaveLength(0);
    });
  });
});

// ====================================================================
// WorldMap Service Tests
// ====================================================================

describe('WorldMapService', () => {
  let db: BetterSqlite3Database;
  let service: WorldMapService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    service = new WorldMapService(db as any);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('createWorldMap', () => {
    it('should create a WorldMap with valid input', () => {
      const result = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.name).toBe('Test WorldMap');
      expect(result.coordSystem).toBe('LOGICAL_2D');
      expect(result.status).toBe('DRAFT');
    });

    it('should throw on empty name', () => {
      expect(() => service.createWorldMap(createWorldMapInput(PROJECT_ID, { name: '' }))).toThrow(
        HairuiboError,
      );
    });
  });

  describe('getWorldMap', () => {
    it('should return a WorldMap by ID and project', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      const found = service.getWorldMap(created.id, PROJECT_ID);
      expect(found.id).toBe(created.id);
    });

    it('should throw WORLD_MAP_NOT_FOUND for cross-project access', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      expect(() => service.getWorldMap(created.id, PROJECT_ID_2)).toThrow(HairuiboError);
      try {
        service.getWorldMap(created.id, PROJECT_ID_2);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND);
      }
    });
  });

  describe('updateWorldMap', () => {
    it('should update a WorldMap name', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      const updated = service.updateWorldMap(created.id, PROJECT_ID, { name: 'Updated' });
      expect(updated.name).toBe('Updated');
    });

    it('should throw WORLD_MAP_NOT_FOUND for non-existent WorldMap', () => {
      expect(() => service.updateWorldMap('nonexistent', PROJECT_ID, { name: 'X' })).toThrow(
        HairuiboError,
      );
    });
  });

  describe('deleteWorldMap', () => {
    it('should soft-delete a WorldMap without regions', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      service.deleteWorldMap(created.id, PROJECT_ID);
      expect(() => service.getWorldMap(created.id, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should throw WORLD_MAP_HAS_REGIONS when deleting WorldMap with regions', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      // Insert a region directly via repository to test hierarchy guard
      const regionRepo = new RegionRepository(db as any);
      regionRepo.create(createRegionInput(PROJECT_ID, created.id));

      expect(() => service.deleteWorldMap(created.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.deleteWorldMap(created.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_HAS_REGIONS);
      }
    });
  });

  describe('restoreWorldMap', () => {
    it('should restore a soft-deleted WorldMap', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      service.deleteWorldMap(created.id, PROJECT_ID);
      service.restoreWorldMap(created.id, PROJECT_ID);
      const restored = service.getWorldMap(created.id, PROJECT_ID);
      expect(restored.id).toBe(created.id);
    });

    it('should throw WORLD_MAP_ALREADY_DELETED when restoring a non-deleted WorldMap', () => {
      const created = service.createWorldMap(createWorldMapInput(PROJECT_ID));
      expect(() => service.restoreWorldMap(created.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.restoreWorldMap(created.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_ALREADY_DELETED);
      }
    });
  });

  describe('findByStatus', () => {
    it('should find WorldMaps by status', () => {
      service.createWorldMap(createWorldMapInput(PROJECT_ID, { status: 'DRAFT' }));
      service.createWorldMap(createWorldMapInput(PROJECT_ID, { status: 'ACTIVE' }));
      expect(service.findByStatus(PROJECT_ID, 'ACTIVE')).toHaveLength(1);
    });
  });
});

// ====================================================================
// Region Service Tests
// ====================================================================

describe('RegionService', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;
  let service: RegionService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    const deps: RegionServiceDeps = { worldMapRepo, regionRepo };
    service = new RegionService(deps);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('createRegion', () => {
    it('should create a Region with valid input', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const result = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      expect(result.id).toBeTruthy();
      expect(result.worldMapId).toBe(wm.id);
      expect(result.name).toBe('Test Region');
    });

    it('should throw REGION_WORLD_MAP_MISMATCH when WorldMap not in project', () => {
      // Create WorldMap in PROJECT_ID, but try to create Region in PROJECT_ID_2
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      expect(() => service.createRegion(createRegionInput(PROJECT_ID_2, wm.id))).toThrow(
        HairuiboError,
      );
      try {
        service.createRegion(createRegionInput(PROJECT_ID_2, wm.id));
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.REGION_WORLD_MAP_MISMATCH);
      }
    });

    it('should throw on empty name', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      expect(() =>
        service.createRegion(createRegionInput(PROJECT_ID, wm.id, { name: '' })),
      ).toThrow(HairuiboError);
    });
  });

  describe('getRegion', () => {
    it('should return a Region by ID and project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      const found = service.getRegion(created.id, PROJECT_ID);
      expect(found.id).toBe(created.id);
    });

    it('should throw REGION_NOT_FOUND for cross-project access', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      expect(() => service.getRegion(created.id, PROJECT_ID_2)).toThrow(HairuiboError);
    });
  });

  describe('updateRegion', () => {
    it('should update a Region name', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      const updated = service.updateRegion(created.id, PROJECT_ID, { name: 'Updated Region' });
      expect(updated.name).toBe('Updated Region');
    });
  });

  describe('deleteRegion', () => {
    it('should soft-delete a Region without spatial areas', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      service.deleteRegion(created.id, PROJECT_ID);
      expect(() => service.getRegion(created.id, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should throw REGION_HAS_SPATIAL_AREAS when deleting Region with areas', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      // Insert a spatial area directly via repository to test hierarchy guard
      const areaRepo = new SpatialAreaRepository(db as any);
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));

      expect(() => service.deleteRegion(region.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.deleteRegion(region.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.REGION_HAS_SPATIAL_AREAS);
      }
    });
  });

  describe('restoreRegion', () => {
    it('should restore a soft-deleted Region', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      service.deleteRegion(created.id, PROJECT_ID);
      service.restoreRegion(created.id, PROJECT_ID);
      const restored = service.getRegion(created.id, PROJECT_ID);
      expect(restored.id).toBe(created.id);
    });

    it('should throw REGION_ALREADY_DELETED when restoring a non-deleted Region', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const created = service.createRegion(createRegionInput(PROJECT_ID, wm.id));
      expect(() => service.restoreRegion(created.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.restoreRegion(created.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.REGION_ALREADY_DELETED);
      }
    });
  });
});

// ====================================================================
// SpatialArea Service Tests
// ====================================================================

describe('SpatialAreaService', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;
  let areaRepo: SpatialAreaRepository;
  let locationRepo: LocationRepository;
  let service: SpatialAreaService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    areaRepo = new SpatialAreaRepository(db as any);
    locationRepo = new LocationRepository(db as any);
    const deps: SpatialAreaServiceDeps = {
      worldMapRepo,
      regionRepo,
      spatialAreaRepo: areaRepo,
      locationRepo,
    };
    service = new SpatialAreaService(deps);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('createSpatialArea', () => {
    it('should create a SpatialArea with valid input', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const result = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      expect(result.id).toBeTruthy();
      expect(result.regionId).toBe(region.id);
      expect(result.worldMapId).toBe(wm.id);
    });

    it('should throw SPATIAL_AREA_WORLD_MAP_MISMATCH when WorldMap not in project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      expect(() =>
        service.createSpatialArea(createSpatialAreaInput(PROJECT_ID_2, region.id, wm.id)),
      ).toThrow(HairuiboError);
      try {
        service.createSpatialArea(createSpatialAreaInput(PROJECT_ID_2, region.id, wm.id));
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.SPATIAL_AREA_WORLD_MAP_MISMATCH,
        );
      }
    });

    it('should throw SPATIAL_AREA_REGION_MISMATCH when Region not in project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      // Create region in PROJECT_ID but try to create area in PROJECT_ID_2
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      // Need a WorldMap in PROJECT_ID_2 for the area's worldMapId FK
      const wm2 = worldMapRepo.create(createWorldMapInput(PROJECT_ID_2));
      expect(() =>
        service.createSpatialArea(createSpatialAreaInput(PROJECT_ID_2, region.id, wm2.id)),
      ).toThrow(HairuiboError);
    });

    it('should throw SPATIAL_AREA_REGION_MISMATCH when Region does not belong to WorldMap', () => {
      const wm1 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM1' }));
      const wm2 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM2' }));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm1.id));
      // Try to create area with wm2 but region belongs to wm1
      expect(() =>
        service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, region.id, wm2.id)),
      ).toThrow(HairuiboError);
      try {
        service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, region.id, wm2.id));
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SPATIAL_AREA_REGION_MISMATCH);
      }
    });

    it('should throw on empty name', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      expect(() =>
        service.createSpatialArea(
          createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: '' }),
        ),
      ).toThrow(HairuiboError);
    });
  });

  describe('getSpatialArea', () => {
    it('should return a SpatialArea by ID and project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      const found = service.getSpatialArea(created.id, PROJECT_ID);
      expect(found.id).toBe(created.id);
    });

    it('should throw SPATIAL_AREA_NOT_FOUND for cross-project access', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      expect(() => service.getSpatialArea(created.id, PROJECT_ID_2)).toThrow(HairuiboError);
    });
  });

  describe('updateSpatialArea', () => {
    it('should update a SpatialArea name', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      const updated = service.updateSpatialArea(created.id, PROJECT_ID, { name: 'Updated Area' });
      expect(updated.name).toBe('Updated Area');
    });
  });

  describe('deleteSpatialArea', () => {
    it('should soft-delete a SpatialArea without relations', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      service.deleteSpatialArea(created.id, PROJECT_ID);
      expect(() => service.getSpatialArea(created.id, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should throw SPATIAL_AREA_HAS_RELATIONS when deleting area with relations', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A1' }),
      );
      const a2 = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A2' }),
      );
      // Insert a relation directly via repository to test hierarchy guard
      const relRepo = new SpatialRelationRepository(db as any);
      relRepo.create(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));

      expect(() => service.deleteSpatialArea(a1.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.deleteSpatialArea(a1.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_RELATIONS);
      }
    });
  });

  describe('restoreSpatialArea', () => {
    it('should restore a soft-deleted SpatialArea', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      service.deleteSpatialArea(created.id, PROJECT_ID);
      service.restoreSpatialArea(created.id, PROJECT_ID);
      const restored = service.getSpatialArea(created.id, PROJECT_ID);
      expect(restored.id).toBe(created.id);
    });

    it('should throw SPATIAL_AREA_ALREADY_DELETED when restoring a non-deleted area', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const created = service.createSpatialArea(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id),
      );
      expect(() => service.restoreSpatialArea(created.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.restoreSpatialArea(created.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(WORLD_MAP_ERROR_CODES.SPATIAL_AREA_ALREADY_DELETED);
      }
    });
  });

  describe('listSpatialAreasByRegion', () => {
    it('should list SpatialAreas for a Region', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const r1 = regionRepo.create(createRegionInput(PROJECT_ID, wm.id, { name: 'R1' }));
      const r2 = regionRepo.create(createRegionInput(PROJECT_ID, wm.id, { name: 'R2' }));
      service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, r1.id, wm.id, { name: 'A1' }));
      service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, r1.id, wm.id, { name: 'A2' }));
      service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, r2.id, wm.id, { name: 'A3' }));

      expect(service.listSpatialAreasByRegion(r1.id, PROJECT_ID)).toHaveLength(2);
    });
  });

  describe('listSpatialAreasByWorldMap', () => {
    it('should list SpatialAreas for a WorldMap', () => {
      const wm1 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM1' }));
      const wm2 = worldMapRepo.create(createWorldMapInput(PROJECT_ID, { name: 'WM2' }));
      const r1 = regionRepo.create(createRegionInput(PROJECT_ID, wm1.id));
      const r2 = regionRepo.create(createRegionInput(PROJECT_ID, wm2.id));
      service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, r1.id, wm1.id));
      service.createSpatialArea(createSpatialAreaInput(PROJECT_ID, r2.id, wm2.id));

      expect(service.listSpatialAreasByWorldMap(wm1.id, PROJECT_ID)).toHaveLength(1);
    });
  });
});

// ====================================================================
// SpatialRelation Service Tests
// ====================================================================

describe('SpatialRelationService', () => {
  let db: BetterSqlite3Database;
  let worldMapRepo: WorldMapRepository;
  let regionRepo: RegionRepository;
  let areaRepo: SpatialAreaRepository;
  let relRepo: SpatialRelationRepository;
  let service: SpatialRelationService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    worldMapRepo = new WorldMapRepository(db as any);
    regionRepo = new RegionRepository(db as any);
    areaRepo = new SpatialAreaRepository(db as any);
    relRepo = new SpatialRelationRepository(db as any);
    const deps: SpatialRelationServiceDeps = {
      worldMapRepo,
      spatialAreaRepo: areaRepo,
      spatialRelationRepo: relRepo,
    };
    service = new SpatialRelationService(deps);
    insertProject(db, PROJECT_ID, 'Test Project 1');
    insertProject(db, PROJECT_ID_2, 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('createSpatialRelation', () => {
    it('should create a SpatialRelation with valid input', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A1' }),
      );
      const a2 = areaRepo.create(
        createSpatialAreaInput(PROJECT_ID, region.id, wm.id, { name: 'A2' }),
      );
      const result = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      expect(result.id).toBeTruthy();
      expect(result.sourceAreaId).toBe(a1.id);
      expect(result.targetAreaId).toBe(a2.id);
      expect(result.direction).toBe('NORTH');
    });

    it('should throw SPATIAL_RELATION_SELF_REFERENCE when sourceAreaId === targetAreaId', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      expect(() =>
        service.createSpatialRelation(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a1.id)),
      ).toThrow(HairuiboError);
      try {
        service.createSpatialRelation(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a1.id));
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_SELF_REFERENCE,
        );
      }
    });

    it('should throw SPATIAL_RELATION_WORLD_MAP_MISMATCH when WorldMap not in project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      expect(() =>
        service.createSpatialRelation(
          createSpatialRelationInput(PROJECT_ID_2, wm.id, a1.id, a2.id),
        ),
      ).toThrow(HairuiboError);
    });

    it('should throw SPATIAL_RELATION_SOURCE_NOT_FOUND when source area not in project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      // Use a non-existent source area ID
      expect(() =>
        service.createSpatialRelation(
          createSpatialRelationInput(PROJECT_ID, wm.id, 'nonexistent', a2.id),
        ),
      ).toThrow(HairuiboError);
      try {
        service.createSpatialRelation(
          createSpatialRelationInput(PROJECT_ID, wm.id, 'nonexistent', a2.id),
        );
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_SOURCE_NOT_FOUND,
        );
      }
    });

    it('should throw SPATIAL_RELATION_TARGET_NOT_FOUND when target area not in project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      expect(() =>
        service.createSpatialRelation(
          createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, 'nonexistent'),
        ),
      ).toThrow(HairuiboError);
      try {
        service.createSpatialRelation(
          createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, 'nonexistent'),
        );
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_TARGET_NOT_FOUND,
        );
      }
    });
  });

  describe('getSpatialRelation', () => {
    it('should return a SpatialRelation by ID and project', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      const found = service.getSpatialRelation(created.id, PROJECT_ID);
      expect(found.id).toBe(created.id);
    });

    it('should throw SPATIAL_RELATION_NOT_FOUND for cross-project access', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      expect(() => service.getSpatialRelation(created.id, PROJECT_ID_2)).toThrow(HairuiboError);
    });
  });

  describe('updateSpatialRelation', () => {
    it('should update a SpatialRelation direction', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      const updated = service.updateSpatialRelation(created.id, PROJECT_ID, {
        direction: 'SOUTH',
      });
      expect(updated.direction).toBe('SOUTH');
    });
  });

  describe('deleteSpatialRelation', () => {
    it('should soft-delete a SpatialRelation', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      service.deleteSpatialRelation(created.id, PROJECT_ID);
      expect(() => service.getSpatialRelation(created.id, PROJECT_ID)).toThrow(HairuiboError);
    });
  });

  describe('restoreSpatialRelation', () => {
    it('should restore a soft-deleted SpatialRelation', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      service.deleteSpatialRelation(created.id, PROJECT_ID);
      service.restoreSpatialRelation(created.id, PROJECT_ID);
      const restored = service.getSpatialRelation(created.id, PROJECT_ID);
      expect(restored.id).toBe(created.id);
    });

    it('should throw SPATIAL_RELATION_ALREADY_DELETED when restoring a non-deleted relation', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const created = service.createSpatialRelation(
        createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id),
      );
      expect(() => service.restoreSpatialRelation(created.id, PROJECT_ID)).toThrow(HairuiboError);
      try {
        service.restoreSpatialRelation(created.id, PROJECT_ID);
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_ALREADY_DELETED,
        );
      }
    });
  });

  describe('listSpatialRelationsByWorldMap', () => {
    it('should list relations for a WorldMap', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      service.createSpatialRelation(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));

      expect(service.listSpatialRelationsByWorldMap(wm.id, PROJECT_ID)).toHaveLength(1);
    });
  });

  describe('listRelationsBySourceArea / listRelationsByTargetArea', () => {
    it('should list relations by source and target area', () => {
      const wm = worldMapRepo.create(createWorldMapInput(PROJECT_ID));
      const region = regionRepo.create(createRegionInput(PROJECT_ID, wm.id));
      const a1 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      const a2 = areaRepo.create(createSpatialAreaInput(PROJECT_ID, region.id, wm.id));
      service.createSpatialRelation(createSpatialRelationInput(PROJECT_ID, wm.id, a1.id, a2.id));

      expect(service.listRelationsBySourceArea(a1.id, PROJECT_ID)).toHaveLength(1);
      expect(service.listRelationsBySourceArea(a2.id, PROJECT_ID)).toHaveLength(0);
      expect(service.listRelationsByTargetArea(a2.id, PROJECT_ID)).toHaveLength(1);
      expect(service.listRelationsByTargetArea(a1.id, PROJECT_ID)).toHaveLength(0);
    });
  });
});

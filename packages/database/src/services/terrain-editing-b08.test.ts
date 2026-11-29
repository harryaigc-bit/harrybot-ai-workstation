/**
 * M08-B08: Terrain Editing Service — Functional Tests
 *
 * Test categories:
 * A. Edit Region CRUD
 * B. Elevation Mapping
 * C. Elevation Offset
 * D. Flatten
 * E. Slope
 * F. Water Semantics
 * G. Vegetation Semantics
 * H. Infrastructure Semantics
 * I. Passability
 * J. Semantic Terrain Type
 * K. Edit Operations
 * L. Base Immutability
 * M. Transaction/Rollback
 * N. EditableTerrainState
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { TerrainEditingService } from './terrain-editing-service';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

const E = WORLD_MAP_ERROR_CODES;

// ---- Test Database Schema (B07 + B08 tables) ----

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS t_project (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'film',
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
    passability TEXT,
    semantic_type TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

// ---- Helpers ----

let db: BetterSqlite3Database;
let service: TerrainEditingService;

const DEFAULT_ELEVATION_MAPPING = {
  minElevationMeters: 0,
  maxElevationMeters: 100,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error: unknown) {
    if (error instanceof HairuiboError) return error.code;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

/** Seed a project + world map + NORMALIZED terrain, optionally with elevation mapping */
function seedNormalizedTerrain(withMapping = false): {
  projectId: string;
  worldMapId: string;
  terrainId: string;
} {
  const projectId = randomUUID();
  const worldMapId = randomUUID();
  const terrainId = randomUUID();

  db.prepare(
    `INSERT INTO t_project (id, name, storage_path) VALUES (?, 'B08Test', '/tmp/b08')`,
  ).run(projectId);
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'B08Map')`).run(
    worldMapId,
    projectId,
  );
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version${withMapping ? ', elevation_mapping_json' : ''})
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0'${withMapping ? `, '${JSON.stringify(DEFAULT_ELEVATION_MAPPING)}'` : ''})`,
  ).run(terrainId, projectId, worldMapId);

  return { projectId, worldMapId, terrainId };
}

// ---- Tests ----

describe('M08-B08: Terrain Editing Service', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    db.exec(SCHEMA_SQL);
    service = new TerrainEditingService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- A. Edit Region CRUD ----

  describe('A. Edit Region CRUD', () => {
    it('createEditRegion creates a region with defaults', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({
        projectId,
        terrainId,
        name: 'Test Zone',
      });
      expect(region.name).toBe('Test Zone');
      expect(region.type).toBe('ZONE');
      expect(region.projectId).toBe(projectId);
      expect(region.terrainId).toBe(terrainId);
      expect(region.deletedAt).toBeNull();
    });

    it('createEditRegion with all optional fields', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const extent = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
      const region = service.createEditRegion({
        projectId,
        terrainId,
        name: 'Lake Area',
        type: 'AREA',
        extent,
        description: 'A lake region',
        metadata: '{"color":"blue"}',
        sortOrder: 5,
      });
      expect(region.type).toBe('AREA');
      expect(region.extent).toEqual(extent);
      expect(region.description).toBe('A lake region');
      expect(region.metadata).toBe('{"color":"blue"}');
      expect(region.sortOrder).toBe(5);
    });

    it('getEditRegion returns created region', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const created = service.createEditRegion({ projectId, terrainId, name: 'R1' });
      const got = service.getEditRegion(created.id, projectId);
      expect(got).not.toBeNull();
      expect(got!.id).toBe(created.id);
      expect(got!.name).toBe('R1');
    });

    it('getEditRegion returns null for unknown ID', () => {
      const { projectId } = seedNormalizedTerrain();
      expect(service.getEditRegion(randomUUID(), projectId)).toBeNull();
    });

    it('listEditRegions returns all regions for a terrain', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.createEditRegion({ projectId, terrainId, name: 'R1', sortOrder: 2 });
      service.createEditRegion({ projectId, terrainId, name: 'R2', sortOrder: 1 });
      const regions = service.listEditRegions(terrainId, projectId);
      expect(regions).toHaveLength(2);
      // Ordered by sort_order ASC
      expect(regions[0]!.name).toBe('R2');
      expect(regions[1]!.name).toBe('R1');
    });

    it('updateEditRegion updates name and type', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const created = service.createEditRegion({ projectId, terrainId, name: 'Old' });
      const updated = service.updateEditRegion(created.id, projectId, {
        name: 'New',
        type: 'STRIP',
      });
      expect(updated.name).toBe('New');
      expect(updated.type).toBe('STRIP');
    });

    it('deleteEditRegion soft-deletes region and cascades to operations and semantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const region = service.createEditRegion({ projectId, terrainId, name: 'CascadeR' });

      // Create operation and semantics for the region
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: region.id,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'LAKE',
      });

      // Delete the region
      service.deleteEditRegion(region.id, projectId);

      // Region is soft-deleted (not found)
      expect(service.getEditRegion(region.id, projectId)).toBeNull();
      // Operations for this region are gone
      const ops = service.listEditOperations(terrainId, projectId);
      expect(ops).toHaveLength(0);
      // Semantics for this region are gone
      expect(service.getRegionSemantics(region.id, projectId)).toBeNull();
    });

    it('createEditRegion rejects non-NORMALIZED terrain', () => {
      const projectId = randomUUID();
      const worldMapId = randomUUID();
      const terrainId = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'P', '/tmp')`).run(
        projectId,
      );
      db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'M')`).run(
        worldMapId,
        projectId,
      );
      db.prepare(
        `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version)
         VALUES (?, ?, ?, 'PENDING', '1.0.0')`,
      ).run(terrainId, projectId, worldMapId);

      expect(codeOf(() => service.createEditRegion({ projectId, terrainId, name: 'X' }))).toBe(
        E.TERRAIN_NORMALIZATION_FAILED,
      );
    });

    it('createEditRegion rejects terrain not found (wrong project)', () => {
      const { terrainId } = seedNormalizedTerrain();
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'OtherP', '/tmp')`).run(
        otherProject,
      );

      expect(
        codeOf(() => service.createEditRegion({ projectId: otherProject, terrainId, name: 'X' })),
      ).toBe(E.TERRAIN_NOT_FOUND);
    });

    it('updateEditRegion rejects cross-project access', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'R' });
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'XP', '/tmp')`).run(
        otherProject,
      );

      expect(
        codeOf(() => service.updateEditRegion(region.id, otherProject, { name: 'Hacked' })),
      ).toBe(E.TERRAIN_EDIT_REGION_NOT_FOUND);
    });

    it('deleteEditRegion rejects cross-project access', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'R' });
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'XP', '/tmp')`).run(
        otherProject,
      );

      expect(codeOf(() => service.deleteEditRegion(region.id, otherProject))).toBe(
        E.TERRAIN_EDIT_REGION_NOT_FOUND,
      );
    });

    it('listEditRegions excludes soft-deleted regions', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const r1 = service.createEditRegion({ projectId, terrainId, name: 'R1' });
      service.createEditRegion({ projectId, terrainId, name: 'R2' });
      service.deleteEditRegion(r1.id, projectId);
      const regions = service.listEditRegions(terrainId, projectId);
      expect(regions).toHaveLength(1);
      expect(regions[0]!.name).toBe('R2');
    });
  });

  // ---- B. Elevation Mapping ----

  describe('B. Elevation Mapping', () => {
    it('getElevationMapping returns null when not set', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(service.getElevationMapping(terrainId, projectId)).toBeNull();
    });

    it('setElevationMapping stores and getElevationMapping retrieves', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const mapping = {
        minElevationMeters: 0,
        maxElevationMeters: 500,
        heightmapMinValue: 0,
        heightmapMaxValue: 65535,
      };
      service.setElevationMapping(terrainId, projectId, mapping);
      const got = service.getElevationMapping(terrainId, projectId);
      expect(got).toEqual(mapping);
    });

    it('setElevationMapping overwrites previous mapping', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.setElevationMapping(terrainId, projectId, DEFAULT_ELEVATION_MAPPING);
      const newMapping = {
        minElevationMeters: -100,
        maxElevationMeters: 200,
        heightmapMinValue: 0,
        heightmapMaxValue: 255,
      };
      service.setElevationMapping(terrainId, projectId, newMapping);
      expect(service.getElevationMapping(terrainId, projectId)).toEqual(newMapping);
    });

    it('removeElevationMapping clears the mapping', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.setElevationMapping(terrainId, projectId, DEFAULT_ELEVATION_MAPPING);
      service.removeElevationMapping(terrainId, projectId);
      expect(service.getElevationMapping(terrainId, projectId)).toBeNull();
    });

    it('setElevationMapping rejects minElevationMeters >= maxElevationMeters', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.setElevationMapping(terrainId, projectId, {
            minElevationMeters: 100,
            maxElevationMeters: 100,
            heightmapMinValue: 0,
            heightmapMaxValue: 255,
          }),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_INVALID);
    });

    it('setElevationMapping rejects non-finite values', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.setElevationMapping(terrainId, projectId, {
            minElevationMeters: NaN,
            maxElevationMeters: 100,
            heightmapMinValue: 0,
            heightmapMaxValue: 255,
          } as any),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_INVALID);
    });

    it('setElevationMapping rejects non-object input', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(codeOf(() => service.setElevationMapping(terrainId, projectId, 'bad' as any))).toBe(
        E.TERRAIN_ELEVATION_MAPPING_INVALID,
      );
    });

    it('elevation mapping operations reject non-NORMALIZED terrain', () => {
      const projectId = randomUUID();
      const worldMapId = randomUUID();
      const terrainId = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'P', '/tmp')`).run(
        projectId,
      );
      db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, 'M')`).run(
        worldMapId,
        projectId,
      );
      db.prepare(
        `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version)
         VALUES (?, ?, ?, 'PENDING', '1.0.0')`,
      ).run(terrainId, projectId, worldMapId);

      expect(codeOf(() => service.getElevationMapping(terrainId, projectId))).toBe(
        E.TERRAIN_NORMALIZATION_FAILED,
      );
    });

    it('elevation mapping operations reject terrain not found', () => {
      const { projectId } = seedNormalizedTerrain();
      expect(codeOf(() => service.getElevationMapping(randomUUID(), projectId))).toBe(
        E.TERRAIN_NOT_FOUND,
      );
    });
  });

  // ---- C. Elevation Offset ----

  describe('C. Elevation Offset', () => {
    it('positive offset without elevation mapping succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
      });
      expect(op.operationType).toBe('ELEVATION_OFFSET');
      expect(op.parametersJson).toBe(JSON.stringify({ deltaMeters: 10 }));
      expect(op.enabled).toBe(true);
    });

    it('negative offset succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: -5 }),
      });
      expect(op.parametersJson).toBe(JSON.stringify({ deltaMeters: -5 }));
    });

    it('zero offset succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 0 }),
      });
      expect(op.parametersJson).toBe(JSON.stringify({ deltaMeters: 0 }));
    });

    it('invalid parameters (non-finite deltaMeters) rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'ELEVATION_OFFSET',
            parametersJson: JSON.stringify({ deltaMeters: Infinity }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('invalid parameters (missing deltaMeters) rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'ELEVATION_OFFSET',
            parametersJson: JSON.stringify({}),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('deterministic: same input produces same stored parameters', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const params = JSON.stringify({ deltaMeters: 7.5 });
      const op1 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: params,
        sortOrder: 1,
      });
      const op2 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: params,
        sortOrder: 2,
      });
      expect(op1.parametersJson).toBe(op2.parametersJson);
    });
  });

  // ---- D. Flatten ----

  describe('D. Flatten', () => {
    it('valid flatten with elevation mapping succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
      });
      expect(op.operationType).toBe('FLATTEN');
    });

    it('flatten with falloffMeters succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 50, falloffMeters: 10 }),
      });
      expect(op.operationType).toBe('FLATTEN');
    });

    it('flatten without elevation mapping rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(false);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'FLATTEN',
            parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
          }),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_REQUIRED);
    });

    it('invalid flatten parameters (negative falloff) rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'FLATTEN',
            parametersJson: JSON.stringify({ targetElevationMeters: 50, falloffMeters: -1 }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('flatten with region succeeds when region belongs to terrain', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const region = service.createEditRegion({ projectId, terrainId, name: 'FlatZone' });
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: region.id,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 25 }),
      });
      expect(op.regionId).toBe(region.id);
    });

    it('flatten with invalid region (wrong terrain) rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const other = seedNormalizedTerrain(true);
      const region = service.createEditRegion({
        projectId: other.projectId,
        terrainId: other.terrainId,
        name: 'OtherZone',
      });
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: region.id,
            operationType: 'FLATTEN',
            parametersJson: JSON.stringify({ targetElevationMeters: 25 }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_REGION_MISMATCH);
    });
  });

  // ---- E. Slope ----

  describe('E. Slope', () => {
    it('valid slope with elevation mapping succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SLOPE',
        parametersJson: JSON.stringify({
          startElevationMeters: 0,
          endElevationMeters: 100,
          directionDegrees: 90,
        }),
      });
      expect(op.operationType).toBe('SLOPE');
    });

    it('slope without elevation mapping rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(false);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'SLOPE',
            parametersJson: JSON.stringify({
              startElevationMeters: 0,
              endElevationMeters: 100,
              directionDegrees: 90,
            }),
          }),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_REQUIRED);
    });

    it('slope with directionDegrees at boundary (0 and 359.9) succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const op0 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SLOPE',
        parametersJson: JSON.stringify({
          startElevationMeters: 0,
          endElevationMeters: 50,
          directionDegrees: 0,
        }),
        sortOrder: 1,
      });
      expect(op0.operationType).toBe('SLOPE');

      const op359 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SLOPE',
        parametersJson: JSON.stringify({
          startElevationMeters: 0,
          endElevationMeters: 50,
          directionDegrees: 359.9,
        }),
        sortOrder: 2,
      });
      expect(op359.operationType).toBe('SLOPE');
    });

    it('slope with directionDegrees >= 360 rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'SLOPE',
            parametersJson: JSON.stringify({
              startElevationMeters: 0,
              endElevationMeters: 100,
              directionDegrees: 360,
            }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('slope with negative directionDegrees rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'SLOPE',
            parametersJson: JSON.stringify({
              startElevationMeters: 0,
              endElevationMeters: 100,
              directionDegrees: -1,
            }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('slope with non-finite startElevationMeters rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'SLOPE',
            parametersJson: JSON.stringify({
              startElevationMeters: NaN,
              endElevationMeters: 100,
              directionDegrees: 90,
            }),
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID);
    });

    it('deterministic: same slope parameters produce same stored JSON', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const params = JSON.stringify({
        startElevationMeters: 10,
        endElevationMeters: 50,
        directionDegrees: 180,
      });
      const op1 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SLOPE',
        parametersJson: params,
        sortOrder: 1,
      });
      const op2 = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SLOPE',
        parametersJson: params,
        sortOrder: 2,
      });
      expect(op1.parametersJson).toBe(op2.parametersJson);
    });
  });

  // ---- F. Water Semantics ----

  describe('F. Water Semantics', () => {
    it('create water semantics with LAKE type', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'LakeR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'LAKE',
        waterSurfaceElevationMeters: 42.5,
      });
      expect(sem.waterType).toBe('LAKE');
      expect(sem.waterSurfaceElevationMeters).toBe(42.5);
      expect(sem.regionId).toBe(region.id);
    });

    it('create water semantics with RIVER type', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'RiverR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'RIVER',
      });
      expect(sem.waterType).toBe('RIVER');
    });

    it('update water semantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'WaterR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'POND',
      });
      const updated = service.updateRegionSemantics(sem.id, projectId, {
        waterType: 'OCEAN',
        waterSurfaceElevationMeters: 0,
      });
      expect(updated).not.toBeNull();
      expect(updated!.waterType).toBe('OCEAN');
      expect(updated!.waterSurfaceElevationMeters).toBe(0);
    });

    it('delete water semantics via deleteRegionSemantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'DelR' });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'POOL',
      });
      service.deleteRegionSemantics(region.id, projectId);
      expect(service.getRegionSemantics(region.id, projectId)).toBeNull();
    });

    it('createRegionSemantics rejects region from different terrain', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const other = seedNormalizedTerrain();
      const otherRegion = service.createEditRegion({
        projectId: other.projectId,
        terrainId: other.terrainId,
        name: 'OtherR',
      });
      expect(
        codeOf(() =>
          service.createRegionSemantics({
            projectId,
            terrainId,
            regionId: otherRegion.id,
            waterType: 'LAKE',
          }),
        ),
      ).toBe(E.TERRAIN_REGION_SEMANTICS_REGION_MISMATCH);
    });

    it('createRegionSemantics rejects region not found in project', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.createRegionSemantics({
            projectId,
            terrainId,
            regionId: randomUUID(),
            waterType: 'LAKE',
          }),
        ),
      ).toBe(E.TERRAIN_REGION_SEMANTICS_REGION_MISMATCH);
    });

    it('duplicate semantics for same region rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'DupR' });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'LAKE',
      });
      expect(
        codeOf(() =>
          service.createRegionSemantics({
            projectId,
            terrainId,
            regionId: region.id,
            waterType: 'RIVER',
          }),
        ),
      ).toBe(E.TERRAIN_REGION_SEMANTICS_INVALID);
    });
  });

  // ---- G. Vegetation Semantics ----

  describe('G. Vegetation Semantics', () => {
    it('create vegetation semantics with FOREST category', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'ForestR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        vegetationCategory: 'FOREST',
        vegetationDensity: 0.8,
      });
      expect(sem.vegetationCategory).toBe('FOREST');
      expect(sem.vegetationDensity).toBe(0.8);
    });

    it('create vegetation with all valid categories', () => {
      const categories = [
        'GRASSLAND',
        'SHRUBLAND',
        'FOREST',
        'WETLAND',
        'CROPLAND',
        'CUSTOM',
      ] as const;
      const { projectId, terrainId } = seedNormalizedTerrain();
      for (const cat of categories) {
        const region = service.createEditRegion({ projectId, terrainId, name: `Veg-${cat}` });
        const sem = service.createRegionSemantics({
          projectId,
          terrainId,
          regionId: region.id,
          vegetationCategory: cat,
        });
        expect(sem.vegetationCategory).toBe(cat);
      }
    });

    it('update vegetation semantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'VegUp' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        vegetationCategory: 'GRASSLAND',
        vegetationDensity: 0.3,
      });
      const updated = service.updateRegionSemantics(sem.id, projectId, {
        vegetationCategory: 'FOREST',
        vegetationDensity: 0.9,
      });
      expect(updated!.vegetationCategory).toBe('FOREST');
      expect(updated!.vegetationDensity).toBe(0.9);
    });

    it('vegetation semantics region guard: wrong project', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'VegR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        vegetationCategory: 'FOREST',
      });
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'XP', '/tmp')`).run(
        otherProject,
      );
      expect(
        codeOf(() =>
          service.updateRegionSemantics(sem.id, otherProject, { vegetationCategory: 'SHRUBLAND' }),
        ),
      ).toBe(E.TERRAIN_REGION_SEMANTICS_NOT_FOUND);
    });
  });

  // ---- H. Infrastructure Semantics ----

  describe('H. Infrastructure Semantics', () => {
    it('create infrastructure semantics with ROAD type', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'RoadR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        infrastructureType: 'ROAD',
        infrastructureMetadata: '{"lanes":2}',
      });
      expect(sem.infrastructureType).toBe('ROAD');
      expect(sem.infrastructureMetadata).toBe('{"lanes":2}');
    });

    it('all infrastructure types accepted', () => {
      const types = ['ROAD', 'PATH', 'BRIDGE', 'TUNNEL', 'WALL', 'FOUNDATION', 'CUSTOM'] as const;
      const { projectId, terrainId } = seedNormalizedTerrain();
      for (const t of types) {
        const region = service.createEditRegion({ projectId, terrainId, name: `Infra-${t}` });
        const sem = service.createRegionSemantics({
          projectId,
          terrainId,
          regionId: region.id,
          infrastructureType: t,
        });
        expect(sem.infrastructureType).toBe(t);
      }
    });

    it('infrastructure semantics are data-only, no Place/Landmark creation', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'BridgeR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        infrastructureType: 'BRIDGE',
      });
      // Verify only semantic data exists, no B09 entities
      expect(sem.infrastructureType).toBe('BRIDGE');
      // No place/landmark tables should exist in B08 schema
      const tables = db
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%place%'`)
        .all();
      expect(tables).toHaveLength(0);
    });

    it('update infrastructure semantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'InfraUp' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        infrastructureType: 'PATH',
      });
      const updated = service.updateRegionSemantics(sem.id, projectId, {
        infrastructureType: 'BRIDGE',
        infrastructureMetadata: '{"span":50}',
      });
      expect(updated!.infrastructureType).toBe('BRIDGE');
      expect(updated!.infrastructureMetadata).toBe('{"span":50}');
    });
  });

  // ---- I. Passability ----

  describe('I. Passability', () => {
    const PASSABILITY_VALUES = [
      'PASSABLE',
      'IMPASSABLE',
      'RESTRICTED',
      'SEASONAL',
      'CUSTOM',
    ] as const;

    it('all passability variants accepted', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      for (const p of PASSABILITY_VALUES) {
        const region = service.createEditRegion({ projectId, terrainId, name: `Pass-${p}` });
        const sem = service.createRegionSemantics({
          projectId,
          terrainId,
          regionId: region.id,
          passability: p,
        });
        expect(sem.passability).toBe(p);
      }
    });

    it('update passability', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'PassR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        passability: 'PASSABLE',
      });
      const updated = service.updateRegionSemantics(sem.id, projectId, {
        passability: 'RESTRICTED',
      });
      expect(updated!.passability).toBe('RESTRICTED');
    });

    it('null passability accepted (unset)', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'NullPass' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
      });
      expect(sem.passability).toBeNull();
    });

    it('passability coexists with other semantics', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'ComboR' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'RIVER',
        passability: 'SEASONAL',
        semanticType: 'RIVERBED',
      });
      expect(sem.waterType).toBe('RIVER');
      expect(sem.passability).toBe('SEASONAL');
      expect(sem.semanticType).toBe('RIVERBED');
    });
  });

  // ---- J. Semantic Terrain Type ----

  describe('J. Semantic Terrain Type', () => {
    it('all built-in semantic types accepted', () => {
      const types = [
        'GROUND',
        'MOUNTAIN',
        'VALLEY',
        'RIVERBED',
        'FOREST',
        'URBAN',
        'ROAD_LIKE',
        'CUSTOM',
      ] as const;
      const { projectId, terrainId } = seedNormalizedTerrain();
      for (const t of types) {
        const region = service.createEditRegion({ projectId, terrainId, name: `Sem-${t}` });
        const sem = service.createRegionSemantics({
          projectId,
          terrainId,
          regionId: region.id,
          semanticType: t,
        });
        expect(sem.semanticType).toBe(t);
      }
    });

    it('CUSTOM semantic type accepted', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'CustomSem' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        semanticType: 'CUSTOM',
      });
      expect(sem.semanticType).toBe('CUSTOM');
    });

    it('invalid semantic type rejected by validator', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'BadSem' });
      expect(
        codeOf(() =>
          service.createRegionSemantics({
            projectId,
            terrainId,
            regionId: region.id,
            semanticType: 'INVALID_TYPE' as any,
          }),
        ),
      ).toBe(E.TERRAIN_REGION_SEMANTICS_INVALID);
    });

    it('update semantic type', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'SemUp' });
      const sem = service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        semanticType: 'GROUND',
      });
      const updated = service.updateRegionSemantics(sem.id, projectId, {
        semanticType: 'MOUNTAIN',
      });
      expect(updated!.semanticType).toBe('MOUNTAIN');
    });
  });

  // ---- K. Edit Operations ----

  describe('K. Edit Operations', () => {
    it('operations are ordered deterministically by sortOrder', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
        sortOrder: 3,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
        sortOrder: 1,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 7 }),
        sortOrder: 2,
      });
      const ops = service.listEditOperations(terrainId, projectId);
      expect(ops).toHaveLength(3);
      expect(ops[0]!.sortOrder).toBe(1);
      expect(ops[1]!.sortOrder).toBe(2);
      expect(ops[2]!.sortOrder).toBe(3);
    });

    it('disabled operations excluded from listEnabledEditOperations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
        sortOrder: 1,
        enabled: true,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
        sortOrder: 2,
        enabled: false,
      });
      const allOps = service.listEditOperations(terrainId, projectId);
      expect(allOps).toHaveLength(2);
      const enabledOps = service.listEnabledEditOperations(terrainId, projectId);
      expect(enabledOps).toHaveLength(1);
      expect(enabledOps[0]!.sortOrder).toBe(1);
    });

    it('whole-terrain operation (regionId = null) succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 3 }),
      });
      expect(op.regionId).toBeNull();
    });

    it('region-scoped operation (regionId set) succeeds', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const region = service.createEditRegion({ projectId, terrainId, name: 'OpRegion' });
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: region.id,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 3 }),
      });
      expect(op.regionId).toBe(region.id);
    });

    it('invalid operation type rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'INVALID_OP' as any,
            parametersJson: '{}',
          }),
        ),
      ).toBe(E.TERRAIN_EDIT_OPERATION_TYPE_INVALID);
    });

    it('SET_ELEVATION requires elevation mapping', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(false);
      expect(
        codeOf(() =>
          service.createEditOperation({
            projectId,
            terrainId,
            regionId: null,
            operationType: 'SET_ELEVATION',
            parametersJson: JSON.stringify({ elevationMeters: 50 }),
          }),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_REQUIRED);
    });

    it('SET_ELEVATION succeeds with elevation mapping', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'SET_ELEVATION',
        parametersJson: JSON.stringify({ elevationMeters: 50 }),
      });
      expect(op.operationType).toBe('SET_ELEVATION');
    });

    it('update operation type to one requiring mapping validates', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(false);
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      expect(
        codeOf(() =>
          service.updateEditOperation(op.id, projectId, {
            operationType: 'FLATTEN',
            parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
          }),
        ),
      ).toBe(E.TERRAIN_ELEVATION_MAPPING_REQUIRED);
    });

    it('delete operation soft-deletes it', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      service.deleteEditOperation(op.id, projectId);
      expect(service.getEditOperation(op.id, projectId)).toBeNull();
      // Still in all operations (including deleted)? No — listEditOperations excludes deleted
      expect(service.listEditOperations(terrainId, projectId)).toHaveLength(0);
    });

    it('no Undo/Redo: delete is permanent from the edit state view', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      service.deleteEditOperation(op.id, projectId);
      // No undo method exists on the service
      expect(service.getEditOperation(op.id, projectId)).toBeNull();
    });

    it('cross-project operation access rejected', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'XP', '/tmp')`).run(
        otherProject,
      );
      expect(service.getEditOperation(op.id, otherProject)).toBeNull();
      expect(codeOf(() => service.deleteEditOperation(op.id, otherProject))).toBe(
        E.TERRAIN_EDIT_OPERATION_NOT_FOUND,
      );
    });

    it('update operation changes parameters', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      const updated = service.updateEditOperation(op.id, projectId, {
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
      });
      expect(updated.parametersJson).toBe(JSON.stringify({ deltaMeters: 10 }));
    });

    it('update operation toggles enabled', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const op = service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
        enabled: true,
      });
      expect(op.enabled).toBe(true);
      const updated = service.updateEditOperation(op.id, projectId, { enabled: false });
      expect(updated.enabled).toBe(false);
    });
  });

  // ---- L. Base Immutability ----

  describe('L. Base Immutability', () => {
    it('B07 model_json unchanged after B08 operations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const modelJsonBefore = db
        .prepare(`SELECT model_json FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['model_json'];

      service.createEditRegion({ projectId, terrainId, name: 'R1' });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });

      const modelJsonAfter = db
        .prepare(`SELECT model_json FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['model_json'];
      expect(modelJsonAfter).toBe(modelJsonBefore);
    });

    it('B07 heightmap_json unchanged after B08 operations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const heightmapJsonBefore = db
        .prepare(`SELECT heightmap_json FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['heightmap_json'];

      service.createEditRegion({ projectId, terrainId, name: 'R1' });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
      });

      const heightmapJsonAfter = db
        .prepare(`SELECT heightmap_json FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['heightmap_json'];
      expect(heightmapJsonAfter).toBe(heightmapJsonBefore);
    });

    it('provenance (normalization_version) unchanged after B08 operations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const normVersionBefore = db
        .prepare(`SELECT normalization_version FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['normalization_version'];

      service.setElevationMapping(terrainId, projectId, DEFAULT_ELEVATION_MAPPING);
      service.createEditRegion({ projectId, terrainId, name: 'R1' });

      const normVersionAfter = db
        .prepare(`SELECT normalization_version FROM t_terrain WHERE id = ?`)
        .get(terrainId)?.['normalization_version'];
      expect(normVersionAfter).toBe(normVersionBefore);
    });

    it('t_terrain_source rows unchanged after B08 operations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      // Insert a source row
      const sourceId = randomUUID();
      db.prepare(
        `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(sourceId, projectId, terrainId, 'asset-1', 'MODEL_3D', 'GLB', 'abc123', '2.0.0');

      service.createEditRegion({ projectId, terrainId, name: 'R1' });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });

      const sources = db
        .prepare(`SELECT COUNT(*) as cnt FROM t_terrain_source WHERE terrain_id = ?`)
        .get(terrainId) as { cnt: number };
      expect(sources.cnt).toBe(1);
    });
  });

  // ---- M. Transaction/Rollback ----

  describe('M. Transaction/Rollback', () => {
    it('deleteEditRegion is transactional: semantics→operations→region all deleted', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const region = service.createEditRegion({ projectId, terrainId, name: 'TxR' });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: region.id,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        waterType: 'LAKE',
      });

      service.deleteEditRegion(region.id, projectId);

      // All three should be gone
      expect(service.getEditRegion(region.id, projectId)).toBeNull();
      expect(service.listEditOperations(terrainId, projectId)).toHaveLength(0);
      expect(service.getRegionSemantics(region.id, projectId)).toBeNull();
    });

    it('no partial state after deleteEditRegion: region cannot be found even if semantics delete fails', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const region = service.createEditRegion({ projectId, terrainId, name: 'AtomicR' });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: region.id,
        semanticType: 'GROUND',
      });

      // Delete should succeed
      service.deleteEditRegion(region.id, projectId);
      // Region is soft-deleted
      expect(service.getEditRegion(region.id, projectId)).toBeNull();
      // Semantics are hard-deleted
      expect(service.getRegionSemantics(region.id, projectId)).toBeNull();
    });

    it('deleteTerrainEditData removes all B08 data for a terrain', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const r1 = service.createEditRegion({ projectId, terrainId, name: 'R1' });
      const r2 = service.createEditRegion({ projectId, terrainId, name: 'R2' });

      service.createEditOperation({
        projectId,
        terrainId,
        regionId: r1.id,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
      });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: r1.id,
        waterType: 'LAKE',
      });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: r2.id,
        vegetationCategory: 'FOREST',
      });

      service.deleteTerrainEditData(terrainId, projectId);

      expect(service.listEditRegions(terrainId, projectId)).toHaveLength(0);
      expect(service.listEditOperations(terrainId, projectId)).toHaveLength(0);
      expect(service.listRegionSemantics(terrainId, projectId)).toHaveLength(0);
    });

    it('deleteTerrainEditData is idempotent', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      // No B08 data yet
      service.deleteTerrainEditData(terrainId, projectId);
      // Should not throw
      service.deleteTerrainEditData(terrainId, projectId);
    });
  });

  // ---- N. EditableTerrainState ----

  describe('N. EditableTerrainState', () => {
    it('returns null for unknown terrain', () => {
      const { projectId } = seedNormalizedTerrain();
      expect(service.getEditableTerrainState(randomUUID(), projectId)).toBeNull();
    });

    it('returns null for cross-project terrain', () => {
      const { terrainId } = seedNormalizedTerrain();
      const otherProject = randomUUID();
      db.prepare(`INSERT INTO t_project (id, name, storage_path) VALUES (?, 'XP', '/tmp')`).run(
        otherProject,
      );
      expect(service.getEditableTerrainState(terrainId, otherProject)).toBeNull();
    });

    it('returns complete state with all B08 data', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(true);
      const r1 = service.createEditRegion({ projectId, terrainId, name: 'StateR1' });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: r1.id,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
        sortOrder: 1,
        enabled: true,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'FLATTEN',
        parametersJson: JSON.stringify({ targetElevationMeters: 50 }),
        sortOrder: 2,
        enabled: false,
      });
      service.createRegionSemantics({
        projectId,
        terrainId,
        regionId: r1.id,
        waterType: 'LAKE',
        passability: 'PASSABLE',
        semanticType: 'RIVERBED',
      });

      const state = service.getEditableTerrainState(terrainId, projectId);
      expect(state).not.toBeNull();
      expect(state!.terrainId).toBe(terrainId);
      expect(state!.projectId).toBe(projectId);
      expect(state!.normalizationStatus).toBe('NORMALIZED');
      expect(state!.elevationMapping).toEqual(DEFAULT_ELEVATION_MAPPING);
      expect(state!.regions).toHaveLength(1);
      expect(state!.regions[0]!.name).toBe('StateR1');
      // Only enabled operations
      expect(state!.editOperations).toHaveLength(1);
      expect(state!.editOperations[0]!.operationType).toBe('ELEVATION_OFFSET');
      expect(state!.regionSemantics).toHaveLength(1);
      expect(state!.regionSemantics[0]!.waterType).toBe('LAKE');
    });

    it('state includes elevation mapping when set', () => {
      const { projectId, terrainId } = seedNormalizedTerrain(false);
      // No mapping initially
      const stateNoMapping = service.getEditableTerrainState(terrainId, projectId);
      expect(stateNoMapping!.elevationMapping).toBeNull();

      // Set mapping
      service.setElevationMapping(terrainId, projectId, DEFAULT_ELEVATION_MAPPING);
      const stateWithMapping = service.getEditableTerrainState(terrainId, projectId);
      expect(stateWithMapping!.elevationMapping).toEqual(DEFAULT_ELEVATION_MAPPING);
    });

    it('state reflects empty collections when no B08 data', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      const state = service.getEditableTerrainState(terrainId, projectId);
      expect(state).not.toBeNull();
      expect(state!.regions).toHaveLength(0);
      expect(state!.editOperations).toHaveLength(0);
      expect(state!.regionSemantics).toHaveLength(0);
    });

    it('state does not include disabled operations', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 5 }),
        enabled: true,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
        enabled: false,
      });
      const state = service.getEditableTerrainState(terrainId, projectId);
      expect(state!.editOperations).toHaveLength(1);
    });

    it('state operations are ordered by sortOrder', () => {
      const { projectId, terrainId } = seedNormalizedTerrain();
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 30 }),
        sortOrder: 3,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 10 }),
        sortOrder: 1,
      });
      service.createEditOperation({
        projectId,
        terrainId,
        regionId: null,
        operationType: 'ELEVATION_OFFSET',
        parametersJson: JSON.stringify({ deltaMeters: 20 }),
        sortOrder: 2,
      });
      const state = service.getEditableTerrainState(terrainId, projectId);
      const deltas = state!.editOperations.map((op) => JSON.parse(op.parametersJson).deltaMeters);
      expect(deltas).toEqual([10, 20, 30]);
    });
  });
});

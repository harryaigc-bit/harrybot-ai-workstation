/**
 * SpatialAnchor Repository & Service Tests
 *
 * M08-A22 SpatialAnchor
 * Tests cover: CRUD, project-scoped queries, structured column mapping,
 * legacy fallback (type ?? anchor_type, position_x/y/z ?? position_json),
 * soft delete/restore, cross-project guard, A22 validation
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { SpatialAnchorRepository } from '../repositories/spatial-anchor-repository';
import { SpatialAnchorService } from '../services/spatial-anchor-service';
import { LocationRepository } from '../repositories/location-repository';
import { type CreateSpatialAnchorInput } from '@hairuibo/shared-types';
import { HairuiboError } from '@hairuibo/error-codes';
import type { AssetExistenceChecker } from '../services/spatial-anchor-service';

/** Create an in-memory database with A22 schema tables */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_location (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'UNDEFINED',
      indoor_outdoor TEXT NOT NULL DEFAULT 'UNDEFINED',
      description TEXT,
      architecture_summary TEXT,
      dimensions_json TEXT,
      scale_metadata_json TEXT,
      visual_traits_json TEXT,
      cover_asset_ref_json TEXT,
      base_environment_json TEXT,
      archive_status TEXT NOT NULL DEFAULT 'ACTIVE',
      archived_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      spatial_area_id TEXT
    );

    CREATE TABLE IF NOT EXISTS t_spatial_anchor (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      name TEXT NOT NULL,
      -- Faithful to production migration M08-A19: anchor_type is NOT NULL with NO default
      -- (A22 later adds a nullable canonical type column and cannot relax this constraint).
      anchor_type TEXT NOT NULL,
      position_json TEXT,
      description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
    );

    -- A22: Add structured columns
    ALTER TABLE t_spatial_anchor ADD COLUMN type TEXT;
    ALTER TABLE t_spatial_anchor ADD COLUMN position_x REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN position_y REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN position_z REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN orientation_yaw REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN orientation_pitch REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN orientation_roll REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_width REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_height REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN dimensions_depth REAL;
    ALTER TABLE t_spatial_anchor ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE t_spatial_anchor ADD COLUMN asset_ref TEXT;
    ALTER TABLE t_spatial_anchor ADD COLUMN deleted_at TEXT;

    CREATE INDEX IF NOT EXISTS idx_anchor_project ON t_spatial_anchor(project_id);
    CREATE INDEX IF NOT EXISTS idx_anchor_location ON t_spatial_anchor(location_id);
    CREATE INDEX IF NOT EXISTS idx_anchor_type_new ON t_spatial_anchor(type);
    CREATE INDEX IF NOT EXISTS idx_anchor_sort ON t_spatial_anchor(location_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_anchor_deleted ON t_spatial_anchor(deleted_at);
  `);
  return db;
}

/** Helper: insert a test project */
function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

/** Helper: insert a test location */
function insertLocation(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name: string,
): void {
  db.prepare('INSERT INTO t_location (id, project_id, name) VALUES (?, ?, ?)').run(
    id,
    projectId,
    name,
  );
}

/** Helper: create a minimal valid CreateSpatialAnchorInput */
function createAnchorInput(
  projectId: string,
  locationId: string,
  overrides: Record<string, unknown> = {},
): CreateSpatialAnchorInput {
  return {
    projectId,
    locationId,
    type: 'DOOR',
    name: 'Test Anchor',
    ...overrides,
  };
}

// ---- Repository Tests ----

describe('SpatialAnchorRepository', () => {
  let db: BetterSqlite3Database;
  let repo: SpatialAnchorRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new SpatialAnchorRepository(db as any);
    insertProject(db, 'proj-1', 'Test Project 1');
    insertProject(db, 'proj-2', 'Test Project 2');
    insertLocation(db, 'loc-1', 'proj-1', 'Location 1');
    insertLocation(db, 'loc-2', 'proj-1', 'Location 2');
    insertLocation(db, 'loc-3', 'proj-2', 'Location 3');
  });

  afterEach(() => {
    db.close();
  });

  describe('create', () => {
    it('should create a SpatialAnchor with A22 structured columns', () => {
      const input = createAnchorInput('proj-1', 'loc-1', {
        position: { x: 1.5, y: 2.0, z: 0.5 },
        orientation: { yaw: 90, pitch: 0 },
        dimensions: { width: 1.0, height: 2.1, depth: 0.8 },
        fixed: true,
        assetRef: 'asset-door-001',
      });
      const result = repo.create(input);

      expect(result.id).toBeTruthy();
      expect(result.projectId).toBe('proj-1');
      expect(result.locationId).toBe('loc-1');
      expect(result.type).toBe('DOOR');
      expect(result.name).toBe('Test Anchor');
      expect(result.position).toEqual({ x: 1.5, y: 2.0, z: 0.5 });
      expect(result.orientation).toEqual({ yaw: 90, pitch: 0 });
      expect(result.dimensions).toEqual({ width: 1.0, height: 2.1, depth: 0.8 });
      expect(result.fixed).toBe(true);
      expect(result.assetRef).toBe('asset-door-001');
      expect(result.deletedAt).toBeNull();
    });

    it('should create anchor with minimal required fields', () => {
      const input = createAnchorInput('proj-1', 'loc-1');
      const result = repo.create(input);

      expect(result.position).toBeNull();
      expect(result.orientation).toBeNull();
      expect(result.dimensions).toBeNull();
      expect(result.fixed).toBe(false);
      expect(result.assetRef).toBeNull();
    });
  });

  describe('findByIdAndProject', () => {
    it('should find anchor by ID within project', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1'));
      const found = repo.findByIdAndProject(created.id, 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should return null for cross-project access', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1'));
      const found = repo.findByIdAndProject(created.id, 'proj-2');
      expect(found).toBeNull();
    });
  });

  describe('findByLocationId', () => {
    it('should find all anchors for a location', () => {
      repo.create(createAnchorInput('proj-1', 'loc-1', { name: 'Anchor 1' }));
      repo.create(createAnchorInput('proj-1', 'loc-1', { name: 'Anchor 2' }));
      repo.create(createAnchorInput('proj-1', 'loc-2', { name: 'Anchor 3' }));

      const loc1Anchors = repo.findByLocationId('loc-1', 'proj-1');
      expect(loc1Anchors).toHaveLength(2);
    });

    it('should not return anchors from other projects', () => {
      repo.create(createAnchorInput('proj-1', 'loc-1', { name: 'P1 Anchor' }));
      repo.create(createAnchorInput('proj-2', 'loc-3', { name: 'P2 Anchor' }));

      const p1Anchors = repo.findByLocationId('loc-1', 'proj-1');
      expect(p1Anchors).toHaveLength(1);
      expect(p1Anchors[0]!.name).toBe('P1 Anchor');
    });
  });

  describe('findByProjectId', () => {
    it('should find all anchors for a project', () => {
      repo.create(createAnchorInput('proj-1', 'loc-1'));
      repo.create(createAnchorInput('proj-1', 'loc-2'));
      repo.create(createAnchorInput('proj-2', 'loc-3'));

      expect(repo.findByProjectId('proj-1')).toHaveLength(2);
      expect(repo.findByProjectId('proj-2')).toHaveLength(1);
    });
  });

  describe('findByType', () => {
    it('should find anchors by type within a project', () => {
      repo.create(createAnchorInput('proj-1', 'loc-1', { type: 'DOOR' }));
      repo.create(createAnchorInput('proj-1', 'loc-1', { type: 'WINDOW' }));
      repo.create(createAnchorInput('proj-1', 'loc-1', { type: 'DOOR', name: 'Door 2' }));

      const doors = repo.findByType('proj-1', 'DOOR');
      expect(doors).toHaveLength(2);
    });
  });

  describe('mapRow legacy fallback', () => {
    it('should fall back to anchor_type when type is NULL', () => {
      // Insert a pre-A22 row with only anchor_type
      db.prepare(
        `
        INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type, position_json, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))
      `,
      ).run('legacy-1', 'proj-1', 'loc-1', 'Legacy Anchor', 'WINDOW', '{"x":1,"y":2}');

      const found = repo.findByIdAndProject('legacy-1', 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.type).toBe('WINDOW');
      expect(found!.position).toEqual({ x: 1, y: 2 });
    });

    it('should prefer type over anchor_type when both exist', () => {
      db.prepare(
        `
        INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type, type, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))
      `,
      ).run('dual-1', 'proj-1', 'loc-1', 'Dual Anchor', 'OLD_TYPE', 'NEW_TYPE');

      const found = repo.findByIdAndProject('dual-1', 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.type).toBe('NEW_TYPE');
    });
  });

  describe('A22/M08-F03: canonical authority with required legacy compatibility write', () => {
    it('writes BOTH canonical type and the NOT NULL legacy anchor_type on create', () => {
      const input = createAnchorInput('proj-1', 'loc-1', {
        type: 'WINDOW',
        position: { x: 1, y: 2, z: 3 },
      });
      const result = repo.create(input);

      // Canonical column carries the value and round-trips through the repository.
      expect(result.type).toBe('WINDOW');
      expect(result.position).toEqual({ x: 1, y: 2, z: 3 });

      // The legacy anchor_type column is still NOT NULL on real migrated databases, so it
      // MUST be populated (matching type); canonical `type` stays the read authority.
      const row = db
        .prepare('SELECT anchor_type, type FROM t_spatial_anchor WHERE id = ?')
        .get(result.id) as any;
      expect(row.type).toBe('WINDOW');
      expect(row.anchor_type).toBe('WINDOW');
    });

    it('should NOT write position_json on create (canonical only)', () => {
      const input = createAnchorInput('proj-1', 'loc-1', {
        position: { x: 5, y: 10, z: 15 },
      });
      const result = repo.create(input);

      // Verify position from canonical columns
      expect(result.position).toEqual({ x: 5, y: 10, z: 15 });

      // Verify position_json legacy column is NOT written
      const row = db
        .prepare(
          'SELECT position_json, position_x, position_y, position_z FROM t_spatial_anchor WHERE id = ?',
        )
        .get(result.id) as any;
      expect(row.position_x).toBe(5);
      expect(row.position_y).toBe(10);
      expect(row.position_z).toBe(15);
      // position_json should be NULL — no dual-write
      expect(row.position_json).toBeNull();
    });

    it('updates canonical type only (legacy anchor_type keeps its create-time value)', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1', { type: 'DOOR' }));
      repo.update(created.id, { type: 'WINDOW' });

      // Canonical column updated; mapRow reads `type`, so the stale legacy value is unused.
      const row = db
        .prepare('SELECT anchor_type, type FROM t_spatial_anchor WHERE id = ?')
        .get(created.id) as any;
      expect(row.type).toBe('WINDOW');
      // anchor_type keeps the create-time value ('DOOR'); it is not synced on update.
      expect(row.anchor_type).toBe('DOOR');
    });

    it('should NOT sync position_json on update (canonical only)', () => {
      const created = repo.create(
        createAnchorInput('proj-1', 'loc-1', {
          position: { x: 1, y: 2 },
        }),
      );
      repo.update(created.id, { position: { x: 100, y: 200 } });

      // Verify canonical columns updated
      const row = db
        .prepare('SELECT position_json, position_x, position_y FROM t_spatial_anchor WHERE id = ?')
        .get(created.id) as any;
      expect(row.position_x).toBe(100);
      expect(row.position_y).toBe(200);
      // position_json should still be NULL — NOT synced
      expect(row.position_json).toBeNull();
    });

    it('should read historical legacy rows via fallback (anchor_type + position_json)', () => {
      // Simulate a pre-A22 row with only legacy columns
      db.prepare(
        `
        INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type, position_json, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))
      `,
      ).run(
        'hist-1',
        'proj-1',
        'loc-1',
        'Historical Anchor',
        'FURNITURE',
        '{"x":10,"y":20,"z":30}',
      );

      const found = repo.findByIdAndProject('hist-1', 'proj-1');
      expect(found).not.toBeNull();
      // type should fall back to anchor_type since canonical 'type' is NULL
      expect(found!.type).toBe('FURNITURE');
      // position should fall back to position_json since position_x/y/z are NULL
      expect(found!.position).toEqual({ x: 10, y: 20, z: 30 });
    });

    it('canonical source of truth wins over stale legacy', () => {
      // Insert a row where canonical and legacy disagree
      db.prepare(
        `
        INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type, type, position_json, position_x, position_y, position_z, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))
      `,
      ).run(
        'stale-1',
        'proj-1',
        'loc-1',
        'Stale Legacy',
        'OLD_TYPE',
        'NEW_TYPE',
        '{"x":999}',
        1,
        2,
        3,
      );

      const found = repo.findByIdAndProject('stale-1', 'proj-1');
      expect(found).not.toBeNull();
      // Canonical type wins over legacy anchor_type
      expect(found!.type).toBe('NEW_TYPE');
      // Canonical position wins over legacy position_json
      expect(found!.position).toEqual({ x: 1, y: 2, z: 3 });
    });
  });

  describe('soft delete', () => {
    it('should soft delete and exclude from queries', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1'));
      repo.softDelete(created.id);

      const found = repo.findByIdAndProject(created.id, 'proj-1');
      expect(found).toBeNull();

      // Can still find with includeDeleted
      const foundDeleted = repo.findById(created.id, true);
      expect(foundDeleted).not.toBeNull();
      expect(foundDeleted!.deletedAt).not.toBeNull();
    });

    it('should restore a soft-deleted anchor', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1'));
      repo.softDelete(created.id);
      repo.restore(created.id);

      const found = repo.findByIdAndProject(created.id, 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.deletedAt).toBeNull();
    });
  });

  describe('update', () => {
    it('should update structured position columns', () => {
      const created = repo.create(createAnchorInput('proj-1', 'loc-1'));
      const updated = repo.update(created.id, {
        position: { x: 10, y: 20, z: 5 },
        type: 'WINDOW',
      });

      expect(updated.position).toEqual({ x: 10, y: 20, z: 5 });
      expect(updated.type).toBe('WINDOW');
    });

    it('should clear position by setting to null', () => {
      const created = repo.create(
        createAnchorInput('proj-1', 'loc-1', {
          position: { x: 1, y: 2 },
        }),
      );
      const updated = repo.update(created.id, { position: null });

      expect(updated.position).toBeNull();
    });
  });
});

// ---- Service Tests ----

describe('SpatialAnchorService', () => {
  let db: BetterSqlite3Database;
  let service: SpatialAnchorService;
  let anchorRepo: SpatialAnchorRepository;
  let locationRepo: LocationRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    anchorRepo = new SpatialAnchorRepository(db as any);
    locationRepo = new LocationRepository(db as any);
    service = new SpatialAnchorService({
      repo: anchorRepo,
      locationRepo,
    });
    insertProject(db, 'proj-1', 'Test Project 1');
    insertProject(db, 'proj-2', 'Test Project 2');
    insertLocation(db, 'loc-1', 'proj-1', 'Location 1');
    insertLocation(db, 'loc-2', 'proj-2', 'Location 2');
  });

  afterEach(() => {
    db.close();
  });

  describe('createAnchor', () => {
    it('should create anchor with valid input and existing location', () => {
      const result = service.createAnchor(
        createAnchorInput('proj-1', 'loc-1', {
          position: { x: 5, y: 3 },
          fixed: true,
        }),
      );
      expect(result.id).toBeTruthy();
      expect(result.type).toBe('DOOR');
      expect(result.position).toEqual({ x: 5, y: 3 });
      expect(result.fixed).toBe(true);
    });

    it('should reject when location does not belong to project', () => {
      expect(() => {
        service.createAnchor(createAnchorInput('proj-1', 'loc-2'));
      }).toThrow(HairuiboError);
    });

    it('should reject invalid input (empty name)', () => {
      expect(() => {
        service.createAnchor(createAnchorInput('proj-1', 'loc-1', { name: '' }));
      }).toThrow(HairuiboError);
    });
  });

  describe('getAnchor', () => {
    it('should get anchor by ID within project', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      const found = service.getAnchor(created.id, 'proj-1');
      expect(found.id).toBe(created.id);
    });

    it('should throw NOT_FOUND for missing anchor', () => {
      expect(() => {
        service.getAnchor('nonexistent', 'proj-1');
      }).toThrow(HairuiboError);
    });
  });

  describe('listByLocation', () => {
    it('should list anchors for a location', () => {
      service.createAnchor(createAnchorInput('proj-1', 'loc-1', { name: 'A1' }));
      service.createAnchor(createAnchorInput('proj-1', 'loc-1', { name: 'A2' }));

      const anchors = service.listByLocation('loc-1', 'proj-1');
      expect(anchors).toHaveLength(2);
    });

    it('should reject when location does not belong to project', () => {
      expect(() => {
        service.listByLocation('loc-2', 'proj-1');
      }).toThrow(HairuiboError);
    });
  });

  describe('updateAnchor', () => {
    it('should update anchor fields', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      const updated = service.updateAnchor(created.id, 'proj-1', {
        name: 'Updated Name',
        position: { x: 10, y: 20 },
        fixed: true,
      });

      expect(updated.name).toBe('Updated Name');
      expect(updated.position).toEqual({ x: 10, y: 20 });
      expect(updated.fixed).toBe(true);
    });

    it('should throw NOT_FOUND for cross-project update', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      expect(() => {
        service.updateAnchor(created.id, 'proj-2', { name: 'Hack' });
      }).toThrow(HairuiboError);
    });
  });

  describe('deleteAnchor', () => {
    it('should soft delete anchor', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      service.deleteAnchor(created.id, 'proj-1');

      expect(() => {
        service.getAnchor(created.id, 'proj-1');
      }).toThrow(HairuiboError);
    });

    it('should reject deleting already-deleted anchor', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      service.deleteAnchor(created.id, 'proj-1');

      expect(() => {
        service.deleteAnchor(created.id, 'proj-1');
      }).toThrow(HairuiboError);
    });
  });

  describe('restoreAnchor', () => {
    it('should restore a soft-deleted anchor', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      service.deleteAnchor(created.id, 'proj-1');
      service.restoreAnchor(created.id, 'proj-1');

      const found = service.getAnchor(created.id, 'proj-1');
      expect(found.id).toBe(created.id);
    });

    it('should reject cross-project restore', () => {
      const created = service.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      service.deleteAnchor(created.id, 'proj-1');

      expect(() => {
        service.restoreAnchor(created.id, 'proj-2');
      }).toThrow(HairuiboError);
    });
  });

  describe('A22 ABSOLUTE FINAL: AssetExistenceChecker MANDATORY', () => {
    /** Mock AssetExistenceChecker for port-level testing */
    function createMockAssetChecker(responses: Map<string, string | null>): AssetExistenceChecker {
      return {
        verifyAssetRef(assetRef: string, projectId: string): string | null {
          const key = `${assetRef}:${projectId}`;
          return responses.get(key) ?? responses.get(assetRef) ?? null;
        },
      };
    }

    // A22-ASSET-01: existing real M04 Asset → PASS
    it('A22-ASSET-01: should allow create when assetChecker returns null (valid asset)', () => {
      const checker = createMockAssetChecker(new Map([['asset-001', null]]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      const result = svcWithChecker.createAnchor(
        createAnchorInput('proj-1', 'loc-1', { assetRef: 'asset-001' }),
      );
      expect(result.assetRef).toBe('asset-001');
    });

    // A22-ASSET-02: valid-looking nonexistent Asset → REJECT
    it('A22-ASSET-02: should reject create when assetChecker returns NOT_FOUND', () => {
      const checker = createMockAssetChecker(new Map([['ghost-asset', 'NOT_FOUND']]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      expect(() => {
        svcWithChecker.createAnchor(
          createAnchorInput('proj-1', 'loc-1', { assetRef: 'ghost-asset' }),
        );
      }).toThrow(HairuiboError);
    });

    // A22-ASSET-03: deleted Asset → REJECT
    it('A22-ASSET-03: should reject create when assetChecker returns DELETED', () => {
      const checker = createMockAssetChecker(new Map([['deleted-asset', 'DELETED']]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      expect(() => {
        svcWithChecker.createAnchor(
          createAnchorInput('proj-1', 'loc-1', { assetRef: 'deleted-asset' }),
        );
      }).toThrow(HairuiboError);
    });

    // A22-ASSET-04: unresolvable Asset → REJECT
    it('A22-ASSET-04: should reject create when assetChecker returns UNRESOLVABLE', () => {
      const checker = createMockAssetChecker(new Map([['recycled-asset', 'UNRESOLVABLE']]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      expect(() => {
        svcWithChecker.createAnchor(
          createAnchorInput('proj-1', 'loc-1', { assetRef: 'recycled-asset' }),
        );
      }).toThrow(HairuiboError);
    });

    // A22-ASSET-05: assetRef supplied + checker unavailable → REJECT (MANDATORY, no bypass)
    it('A22-ASSET-05: should REJECT when assetRef supplied but checker not configured', () => {
      // Service WITHOUT assetChecker — assetRef MUST trigger REJECT
      const svcNoChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        // No assetChecker — this is a production misconfiguration
      });

      expect(() => {
        svcNoChecker.createAnchor(
          createAnchorInput('proj-1', 'loc-1', { assetRef: 'any-asset-ref' }),
        );
      }).toThrow(HairuiboError);
    });

    // A22-ASSET-06: no assetRef + checker unavailable → PASS
    it('A22-ASSET-06: should PASS when no assetRef and checker unavailable', () => {
      const svcNoChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        // No assetChecker — but no assetRef either, so no validation needed
      });

      const result = svcNoChecker.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      expect(result.assetRef).toBeNull();
    });

    // A22-ASSET-07: update with nonexistent asset → REJECT
    it('A22-ASSET-07: should reject update with nonexistent assetRef', () => {
      const checker = createMockAssetChecker(new Map([['bad-asset', 'NOT_FOUND']]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      const created = svcWithChecker.createAnchor(createAnchorInput('proj-1', 'loc-1'));

      expect(() => {
        svcWithChecker.updateAnchor(created.id, 'proj-1', { assetRef: 'bad-asset' });
      }).toThrow(HairuiboError);
    });

    it('should allow update with valid assetRef when assetChecker returns null', () => {
      const checker = createMockAssetChecker(new Map([['good-asset', null]]));
      const svcWithChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
        assetChecker: checker,
      });

      const created = svcWithChecker.createAnchor(createAnchorInput('proj-1', 'loc-1'));
      const updated = svcWithChecker.updateAnchor(created.id, 'proj-1', {
        assetRef: 'good-asset',
      });
      expect(updated.assetRef).toBe('good-asset');
    });

    it('should REJECT update with assetRef when checker not configured', () => {
      const svcNoChecker = new SpatialAnchorService({
        repo: anchorRepo,
        locationRepo,
      });

      const created = svcNoChecker.createAnchor(createAnchorInput('proj-1', 'loc-1'));

      expect(() => {
        svcNoChecker.updateAnchor(created.id, 'proj-1', { assetRef: 'some-asset' });
      }).toThrow(HairuiboError);
    });
  });
});

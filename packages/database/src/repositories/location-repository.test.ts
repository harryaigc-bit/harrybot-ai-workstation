/**
 * Location Repository Tests
 *
 * M08-A20 Location Repository & Service
 * Tests cover: CRUD, project-scoped queries, archive/restore lifecycle,
 * JSON column serialization, reorder, soft delete
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { LocationRepository } from '../repositories/location-repository';
import { LocationService } from '../services/location-service';
import { type CreateLocationInput } from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';

/** Create an in-memory database with the t_location table (full A19 schema) */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_location (
      id                      TEXT PRIMARY KEY NOT NULL,
      project_id              TEXT NOT NULL,
      name                    TEXT NOT NULL,
      type                    TEXT NOT NULL DEFAULT 'UNDEFINED',
      indoor_outdoor          TEXT NOT NULL DEFAULT 'UNDEFINED',
      description             TEXT,
      architecture_summary    TEXT,
      dimensions_json         TEXT,
      scale_metadata_json     TEXT,
      visual_traits_json      TEXT,
      cover_asset_ref_json    TEXT,
      base_environment_json   TEXT,
      archive_status          TEXT NOT NULL DEFAULT 'ACTIVE',
      archived_at             TEXT,
      sort_order              INTEGER NOT NULL DEFAULT 0,
      metadata                TEXT,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at              TEXT,
      spatial_area_id         TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_location_project ON t_location(project_id);
    CREATE INDEX IF NOT EXISTS idx_location_archive_status ON t_location(archive_status);
    CREATE INDEX IF NOT EXISTS idx_location_project_archive ON t_location(project_id, archive_status);
    CREATE INDEX IF NOT EXISTS idx_location_spatial_area ON t_location(spatial_area_id);
    CREATE INDEX IF NOT EXISTS idx_location_project_spatial_area ON t_location(project_id, spatial_area_id);
  `);
  return db;
}

/** Helper: create a minimal valid location input */
function createLocationInput(
  projectId: string,
  name: string,
  overrides: Record<string, unknown> = {},
): CreateLocationInput {
  return {
    projectId,
    name,
    ...overrides,
  };
}

describe('LocationRepository', () => {
  let db: BetterSqlite3Database;
  let repo: LocationRepository;
  let service: LocationService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new LocationRepository(db as any);
    service = new LocationService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- CRUD ----

  it('should create and retrieve a location', () => {
    const created = repo.create(createLocationInput('proj-1', 'Forest Clearing'));
    expect(created.id).toBeTruthy();
    expect(created.projectId).toBe('proj-1');
    expect(created.name).toBe('Forest Clearing');
    expect(created.type).toBe('UNDEFINED');
    expect(created.indoorOutdoor).toBe('UNDEFINED');
    expect(created.archiveStatus).toBe('ACTIVE');
    expect(created.archivedAt).toBeNull();
    expect(created.sortOrder).toBe(0);
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();
    expect(created.deletedAt).toBeNull();

    const found = repo.findById(created.id);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Forest Clearing');
  });

  it('should create with all optional fields', () => {
    const created = repo.create(
      createLocationInput('proj-1', 'Castle Hall', {
        type: 'INTERIOR',
        indoorOutdoor: 'INDOOR',
        description: 'A grand castle hall',
        architectureSummary: 'Gothic arches',
        dimensions: { width: 50, height: 20, depth: 100 },
        scaleMetadata: { approximateArea: 5000, capacity: 200, floors: 3 },
        visualTraits: [{ category: 'TEXTURE', value: 'Dark Stone', priority: 1 }],
        baseEnvironment: {
          architecturalStyle: 'Gothic',
          permanentFixtures: ['chandelier', 'throne'],
        },
        coverAssetRef: { assetId: 'asset-1' },
        sortOrder: 5,
      }),
    );

    expect(created.type).toBe('INTERIOR');
    expect(created.indoorOutdoor).toBe('INDOOR');
    expect(created.description).toBe('A grand castle hall');
    expect(created.architectureSummary).toBe('Gothic arches');
    expect(created.dimensions).toEqual({ width: 50, height: 20, depth: 100 });
    expect(created.scaleMetadata).toEqual({ approximateArea: 5000, capacity: 200, floors: 3 });
    expect(created.visualTraits).toHaveLength(1);
    expect(created.visualTraits[0]!.category).toBe('TEXTURE');
    expect(created.baseEnvironment).toEqual({
      architecturalStyle: 'Gothic',
      permanentFixtures: ['chandelier', 'throne'],
    });
    expect(created.coverAssetRef).toEqual({ assetId: 'asset-1' });
    expect(created.sortOrder).toBe(5);
  });

  it('should update location fields', () => {
    const created = repo.create(createLocationInput('proj-1', 'Old Name'));
    const updated = repo.update(created.id, {
      name: 'New Name',
      description: 'Updated description',
    });
    expect(updated.name).toBe('New Name');
    expect(updated.description).toBe('Updated description');
  });

  it('should soft-delete and restore a location', () => {
    const created = repo.create(createLocationInput('proj-1', 'To Delete'));
    repo.softDelete(created.id);
    const deleted = repo.findById(created.id);
    expect(deleted).toBeNull();

    repo.restore(created.id);
    const restored = repo.findById(created.id);
    expect(restored).not.toBeNull();
    expect(restored!.name).toBe('To Delete');
  });

  // ---- Project-scoped queries ----

  it('should find locations by project ID', () => {
    repo.create(createLocationInput('proj-1', 'Location A'));
    repo.create(createLocationInput('proj-1', 'Location B'));
    repo.create(createLocationInput('proj-2', 'Location C'));

    const result = repo.findByProjectId('proj-1');
    expect(result.records).toHaveLength(2);
    expect(result.total).toBe(2);
  });

  it('should filter archived locations from project listing', () => {
    repo.create(createLocationInput('proj-1', 'Active Loc'));
    const toArchive = repo.create(createLocationInput('proj-1', 'Archived Loc'));
    repo.archive(toArchive.id);

    const activeOnly = repo.findByProjectId('proj-1', { includeArchived: false });
    expect(activeOnly.records).toHaveLength(1);
    expect(activeOnly.records[0]!.name).toBe('Active Loc');

    const withArchived = repo.findByProjectId('proj-1', { includeArchived: true });
    expect(withArchived.records).toHaveLength(2);
    expect(withArchived.total).toBe(2);
  });

  it('should find by ID and project (FK safety)', () => {
    const created = repo.create(createLocationInput('proj-1', 'Owned'));
    const found = repo.findByIdAndProject(created.id, 'proj-1');
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Owned');

    const notFound = repo.findByIdAndProject(created.id, 'proj-2');
    expect(notFound).toBeNull();
  });

  it('should find by archive status', () => {
    repo.create(createLocationInput('proj-1', 'Active 1'));
    const toArchive = repo.create(createLocationInput('proj-1', 'To Archive'));
    repo.archive(toArchive.id);

    const active = repo.findByArchiveStatus('proj-1', 'ACTIVE');
    expect(active).toHaveLength(1);
    expect(active[0]!.name).toBe('Active 1');

    const archived = repo.findByArchiveStatus('proj-1', 'ARCHIVED');
    expect(archived).toHaveLength(1);
    expect(archived[0]!.name).toBe('To Archive');
  });

  // ---- Archive/Restore lifecycle ----

  it('should archive a location (set ARCHIVED + archivedAt)', () => {
    const created = repo.create(createLocationInput('proj-1', 'To Archive'));
    expect(created.archiveStatus).toBe('ACTIVE');
    expect(created.archivedAt).toBeNull();

    const archived = repo.archive(created.id);
    expect(archived.archiveStatus).toBe('ARCHIVED');
    expect(archived.archivedAt).toBeTruthy();
  });

  it('should restore a location from archive (set ACTIVE + archivedAt=null)', () => {
    const created = repo.create(createLocationInput('proj-1', 'To Restore'));
    repo.archive(created.id);

    const restored = repo.restoreFromArchive(created.id);
    expect(restored.archiveStatus).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('should throw LOCATION_NOT_FOUND when archiving non-existent location', () => {
    expect(() => repo.archive('non-existent-id')).toThrow();
    try {
      repo.archive('non-existent-id');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
    }
  });

  // ---- Reorder ----

  it('should reorder locations within a project', () => {
    const loc1 = repo.create(createLocationInput('proj-1', 'First', { sortOrder: 0 }));
    const loc2 = repo.create(createLocationInput('proj-1', 'Second', { sortOrder: 1 }));
    const loc3 = repo.create(createLocationInput('proj-1', 'Third', { sortOrder: 2 }));

    // Reverse the order
    repo.reorder('proj-1', [loc3.id, loc2.id, loc1.id]);

    const reordered = repo.findByProjectId('proj-1', { orderBy: 'sort_order ASC' });
    expect(reordered.records[0]!.name).toBe('Third');
    expect(reordered.records[1]!.name).toBe('Second');
    expect(reordered.records[2]!.name).toBe('First');
  });

  // ---- JSON column serialization ----

  it('should serialize and deserialize JSON columns correctly', () => {
    const dimensions = { width: 100, height: 50, depth: 200 };
    const visualTraits = [
      { category: 'TEXTURE', value: 'Stone', priority: 1 },
      { category: 'TEXTURE', value: 'Moss', priority: 2 },
    ];
    const baseEnv = { architecturalStyle: 'Modern', permanentFixtures: ['glass-wall'] };

    const created = repo.create(
      createLocationInput('proj-1', 'JSON Test', {
        dimensions,
        visualTraits,
        baseEnvironment: baseEnv,
      }),
    );

    // Verify round-trip through database
    const found = repo.findById(created.id)!;
    expect(found.dimensions).toEqual(dimensions);
    expect(found.visualTraits).toHaveLength(2);
    expect(found.visualTraits[0]!.category).toBe('TEXTURE');
    expect(found.baseEnvironment).toEqual(baseEnv);
  });

  it('should handle null JSON columns gracefully', () => {
    const created = repo.create(createLocationInput('proj-1', 'Null JSON'));
    expect(created.dimensions).toBeNull();
    expect(created.scaleMetadata).toBeNull();
    expect(created.visualTraits).toEqual([]);
    expect(created.baseEnvironment).toBeNull();
    expect(created.coverAssetRef).toBeNull();
  });

  // ---- Pagination ----

  it('should support pagination in findByProjectId', () => {
    for (let i = 0; i < 5; i++) {
      repo.create(createLocationInput('proj-1', `Location ${i}`));
    }

    const page1 = repo.findByProjectId('proj-1', { limit: 2, offset: 0 });
    expect(page1.records).toHaveLength(2);
    expect(page1.total).toBe(5);

    const page2 = repo.findByProjectId('proj-1', { limit: 2, offset: 2 });
    expect(page2.records).toHaveLength(2);

    const page3 = repo.findByProjectId('proj-1', { limit: 2, offset: 4 });
    expect(page3.records).toHaveLength(1);
  });

  // ---- Archive status validation ----

  it('should reject invalid archive status in update', () => {
    const created = repo.create(createLocationInput('proj-1', 'Status Test'));
    expect(() => {
      repo.update(created.id, { archiveStatus: 'INVALID' as any });
    }).toThrow();
  });

  // ---- Cross-project negative tests for reorder ----

  it('should reject reorder when an ID belongs to a different project', () => {
    repo.create(createLocationInput('proj-1', 'P1 Location'));
    const locP2 = repo.create(createLocationInput('proj-2', 'P2 Location'));

    expect(() => repo.reorder('proj-1', [locP2.id])).toThrow();
    try {
      repo.reorder('proj-1', [locP2.id]);
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_PROJECT_MISMATCH);
    }
  });

  it('should reject reorder with mixed project IDs', () => {
    const loc1 = repo.create(createLocationInput('proj-1', 'P1-A'));
    const loc2 = repo.create(createLocationInput('proj-1', 'P1-B'));
    const locP2 = repo.create(createLocationInput('proj-2', 'P2-A'));

    expect(() => repo.reorder('proj-1', [loc1.id, locP2.id, loc2.id])).toThrow();
    try {
      repo.reorder('proj-1', [loc1.id, locP2.id, loc2.id]);
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_PROJECT_MISMATCH);
    }
  });

  it('should reject reorder with non-existent ID', () => {
    const loc1 = repo.create(createLocationInput('proj-1', 'Exists'));

    expect(() => repo.reorder('proj-1', [loc1.id, 'non-existent-id'])).toThrow();
    try {
      repo.reorder('proj-1', [loc1.id, 'non-existent-id']);
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
    }
  });

  // ---- Reorder rollback tests ----

  it('should roll back all sort_order changes when reorder fails (project mismatch)', () => {
    const loc1 = repo.create(createLocationInput('proj-1', 'First', { sortOrder: 0 }));
    const loc2 = repo.create(createLocationInput('proj-1', 'Second', { sortOrder: 1 }));
    const locP2 = repo.create(createLocationInput('proj-2', 'Other Project'));

    const origSort1 = repo.findById(loc1.id)!.sortOrder;
    const origSort2 = repo.findById(loc2.id)!.sortOrder;

    expect(() => repo.reorder('proj-1', [loc2.id, locP2.id, loc1.id])).toThrow();

    expect(repo.findById(loc1.id)!.sortOrder).toBe(origSort1);
    expect(repo.findById(loc2.id)!.sortOrder).toBe(origSort2);
  });

  it('should roll back all sort_order changes when reorder fails (missing ID)', () => {
    const loc1 = repo.create(createLocationInput('proj-1', 'First', { sortOrder: 0 }));
    const loc2 = repo.create(createLocationInput('proj-1', 'Second', { sortOrder: 1 }));

    const origSort1 = repo.findById(loc1.id)!.sortOrder;
    const origSort2 = repo.findById(loc2.id)!.sortOrder;

    expect(() => repo.reorder('proj-1', [loc2.id, 'ghost-id', loc1.id])).toThrow();

    expect(repo.findById(loc1.id)!.sortOrder).toBe(origSort1);
    expect(repo.findById(loc2.id)!.sortOrder).toBe(origSort2);
  });

  // ---- CRUD stable identity tests ----

  it('should preserve ID and createdAt across create-read cycle', () => {
    const created = repo.create(createLocationInput('proj-1', 'Stable ID'));
    const found = repo.findById(created.id)!;

    expect(found.id).toBe(created.id);
    expect(found.projectId).toBe(created.projectId);
    expect(found.createdAt).toBe(created.createdAt);
    expect(found.name).toBe(created.name);
  });

  it('should preserve ID and createdAt across update', async () => {
    const created = repo.create(createLocationInput('proj-1', 'Before Update'));
    const originalId = created.id;
    const originalCreatedAt = created.createdAt;

    // Ensure updatedAt differs from createdAt (different millisecond)
    await new Promise((r) => setTimeout(r, 2));

    const updated = repo.update(created.id, { name: 'After Update' });

    expect(updated.id).toBe(originalId);
    expect(updated.createdAt).toBe(originalCreatedAt);
    expect(updated.name).toBe('After Update');
    expect(updated.updatedAt).not.toBe(created.updatedAt);
  });

  it('should return identical results on repeated reads', () => {
    const created = repo.create(createLocationInput('proj-1', 'Repeatable'));

    const read1 = repo.findById(created.id)!;
    const read2 = repo.findById(created.id)!;

    expect(read1.id).toBe(read2.id);
    expect(read1.name).toBe(read2.name);
    expect(read1.createdAt).toBe(read2.createdAt);
    expect(read1.updatedAt).toBe(read2.updatedAt);
    expect(read1.sortOrder).toBe(read2.sortOrder);
  });

  // ---- A18 contract round-trip tests ----

  it('should round-trip all A18 fields through create-read cycle', () => {
    const input = createLocationInput('proj-1', 'Full A18', {
      type: 'INTERIOR',
      indoorOutdoor: 'INDOOR',
      description: 'A detailed location',
      architectureSummary: 'Baroque cathedral',
      dimensions: { width: 30, height: 15, depth: 60 },
      scaleMetadata: { approximateArea: 1800, capacity: 100, floors: 2 },
      visualTraits: [
        { category: 'COLOR', value: 'Gold', priority: 1 },
        { category: 'TEXTURE', value: 'Marble', priority: 2 },
      ],
      baseEnvironment: {
        architecturalStyle: 'Baroque',
        permanentFixtures: ['altar', 'organ'],
      },
      coverAssetRef: { assetId: 'cover-asset-42' },
      sortOrder: 10,
    });

    const created = repo.create(input);
    const found = repo.findById(created.id)!;

    expect(found.projectId).toBe('proj-1');
    expect(found.name).toBe('Full A18');
    expect(found.type).toBe('INTERIOR');
    expect(found.indoorOutdoor).toBe('INDOOR');
    expect(found.description).toBe('A detailed location');
    expect(found.architectureSummary).toBe('Baroque cathedral');
    expect(found.dimensions).toEqual({ width: 30, height: 15, depth: 60 });
    expect(found.scaleMetadata).toEqual({ approximateArea: 1800, capacity: 100, floors: 2 });
    expect(found.visualTraits).toHaveLength(2);
    expect(found.visualTraits[0]!.category).toBe('COLOR');
    expect(found.visualTraits[1]!.value).toBe('Marble');
    expect(found.baseEnvironment).toEqual({
      architecturalStyle: 'Baroque',
      permanentFixtures: ['altar', 'organ'],
    });
    expect(found.coverAssetRef).toEqual({ assetId: 'cover-asset-42' });
    expect(found.sortOrder).toBe(10);
    expect(found.archiveStatus).toBe('ACTIVE');
    expect(found.archivedAt).toBeNull();
  });

  it('should round-trip partial A18 updates', () => {
    const created = repo.create(createLocationInput('proj-1', 'Partial Update'));

    repo.update(created.id, {
      name: 'Updated Name',
      dimensions: { width: 99, height: 99, depth: 99 },
    });

    const found = repo.findById(created.id)!;
    expect(found.name).toBe('Updated Name');
    expect(found.dimensions).toEqual({ width: 99, height: 99, depth: 99 });
    expect(found.type).toBe('UNDEFINED');
    expect(found.indoorOutdoor).toBe('UNDEFINED');
    expect(found.description).toBeNull();
  });

  it('should apply A18 defaults for minimal create input', () => {
    const created = repo.create(createLocationInput('proj-1', 'Minimal'));

    expect(created.type).toBe('UNDEFINED');
    expect(created.indoorOutdoor).toBe('UNDEFINED');
    expect(created.description).toBeNull();
    expect(created.architectureSummary).toBeNull();
    expect(created.dimensions).toBeNull();
    expect(created.scaleMetadata).toBeNull();
    expect(created.visualTraits).toEqual([]);
    expect(created.baseEnvironment).toBeNull();
    expect(created.coverAssetRef).toBeNull();
    expect(created.archiveStatus).toBe('ACTIVE');
    expect(created.archivedAt).toBeNull();
    expect(created.sortOrder).toBe(0);
  });

  // ---- Archive semantics tests ----

  it('should set archivedAt to valid ISO timestamp on archive', () => {
    const created = repo.create(createLocationInput('proj-1', 'Timestamp Test'));
    const archived = repo.archive(created.id);

    expect(archived.archiveStatus).toBe('ARCHIVED');
    expect(archived.archivedAt).not.toBeNull();
    const parsed = Date.parse(archived.archivedAt!);
    expect(isNaN(parsed)).toBe(false);
  });

  it('should clear archivedAt on restore from archive', () => {
    const created = repo.create(createLocationInput('proj-1', 'Restore Test'));
    repo.archive(created.id);

    const restored = repo.restoreFromArchive(created.id);
    expect(restored.archiveStatus).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('should exclude archived locations from findByProjectId by default', () => {
    repo.create(createLocationInput('proj-1', 'Active A'));
    const toArchive = repo.create(createLocationInput('proj-1', 'To Archive'));
    repo.archive(toArchive.id);

    const result = repo.findByProjectId('proj-1');
    expect(result.records).toHaveLength(1);
    expect(result.records[0]!.name).toBe('Active A');
    expect(result.total).toBe(1);
  });

  it('should include archived locations when includeArchived is true', () => {
    repo.create(createLocationInput('proj-1', 'Active B'));
    const toArchive = repo.create(createLocationInput('proj-1', 'Archived B'));
    repo.archive(toArchive.id);

    const result = repo.findByProjectId('proj-1', { includeArchived: true });
    expect(result.records).toHaveLength(2);
    expect(result.total).toBe(2);
  });

  it('should handle double archive (idempotent archive)', () => {
    const created = repo.create(createLocationInput('proj-1', 'Double Archive'));

    const first = repo.archive(created.id);
    expect(first.archiveStatus).toBe('ARCHIVED');

    const second = repo.archive(created.id);
    expect(second.archiveStatus).toBe('ARCHIVED');
    expect(second.archivedAt).toBeTruthy();
  });

  it('should handle restore on already ACTIVE location', () => {
    const created = repo.create(createLocationInput('proj-1', 'Already Active'));
    expect(created.archiveStatus).toBe('ACTIVE');

    const restored = repo.restoreFromArchive(created.id);
    expect(restored.archiveStatus).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('should throw LOCATION_NOT_FOUND when restoring non-existent location', () => {
    expect(() => repo.restoreFromArchive('non-existent-id')).toThrow();
    try {
      repo.restoreFromArchive('non-existent-id');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
    }
  });

  it('should maintain archive status isolation between projects', () => {
    const locP1 = repo.create(createLocationInput('proj-1', 'P1 Loc'));
    repo.create(createLocationInput('proj-2', 'P2 Loc'));

    repo.archive(locP1.id);

    const p2Result = repo.findByProjectId('proj-2');
    expect(p2Result.records).toHaveLength(1);
    expect(p2Result.records[0]!.archiveStatus).toBe('ACTIVE');

    const p1Result = repo.findByProjectId('proj-1');
    expect(p1Result.records).toHaveLength(0);
  });

  // ---- Service-level cross-project negative tests ----

  it('should REJECT cross-project update via Service', () => {
    const locP1 = repo.create(createLocationInput('proj-1', 'P1 Loc'));
    expect(() => service.updateLocation(locP1.id, 'proj-2', { name: 'Hacked' })).toThrow();
  });

  it('should REJECT cross-project delete via Service', () => {
    const locP1 = repo.create(createLocationInput('proj-1', 'P1 Loc'));
    expect(() => service.deleteLocation(locP1.id, 'proj-2')).toThrow();
  });

  it('should REJECT cross-project archive via Service', () => {
    const locP1 = repo.create(createLocationInput('proj-1', 'P1 Loc'));
    expect(() => service.archiveLocation(locP1.id, 'proj-2')).toThrow();
  });

  it('should REJECT cross-project restore via Service', () => {
    const locP1 = repo.create(createLocationInput('proj-1', 'P1 Loc'));
    repo.archive(locP1.id);
    expect(() => service.restoreLocation(locP1.id, 'proj-2')).toThrow();
  });

  it('should REJECT double archive via Service', () => {
    const loc = repo.create(createLocationInput('proj-1', 'Loc'));
    repo.archive(loc.id);
    expect(() => service.archiveLocation(loc.id, 'proj-1')).toThrow();
  });

  it('should REJECT restore ACTIVE location via Service', () => {
    const loc = repo.create(createLocationInput('proj-1', 'Loc'));
    expect(() => service.restoreLocation(loc.id, 'proj-1')).toThrow();
  });

  it('should clarify hard delete boundary: deleteLocation is soft delete', () => {
    const loc = repo.create(createLocationInput('proj-1', 'Doomed'));
    repo.softDelete(loc.id);
    // findById with includeDeleted=true to verify soft-deleted record still exists
    const found = repo.findById(loc.id, true);
    expect(found).not.toBeNull();
    expect(found!.deletedAt).toBeTruthy();
  });
});

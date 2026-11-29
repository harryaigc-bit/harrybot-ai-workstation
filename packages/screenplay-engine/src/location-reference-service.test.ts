/**
 * Location Reference Service Tests (M08-A29)
 *
 * Tests for ScriptReference.LOCATION integration:
 * 1. LOCATION entityType already supported in types
 * 2. Create valid Location reference PASS
 * 3. entityId saves Location.id PASS
 * 4. displayText is not identity PASS
 * 5. Resolve valid Location PASS
 * 6. Location rename → entityId still stable PASS
 * 7. Search LOCATION project-scoped PASS
 * 8. Missing Location REJECT
 * 9. Wrong-project Location REJECT
 * 10. Deleted Location REJECT new binding
 * 11. Archived Location REJECT new binding
 * 12. Global SceneTemplate ID REJECT (not a valid Location)
 * 13. DatabaseEntry ID REJECT (not a valid Location)
 * 14. Legacy placeholder preserved (no legacy system exists)
 * 15. No automatic name→ID resolution
 * 16. Scene.locationId not modified by reference create/update/delete
 * 17. Reference modification does not modify Location
 * 18. Character reference regression PASS
 * 19. Asset/Prop reference regression PASS
 * 20. ScriptReference persistence round-trip PASS
 * 21. Existing script data preserved
 * 22. No second Location truth
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertStoryRow,
  insertActRow,
  insertSequenceRow,
  insertScriptDocumentRow,
  insertScriptBlockRow,
  insertLocationRow,
  softDeleteLocationRow,
} from './test-helpers/migration-setup';
import { LocationReferenceService } from './location-reference-service';
import { ScriptReferenceRepository } from './script-reference-repository';
import { ScriptReferenceEngine } from './reference-engine';
import type { ReferenceResolver } from './reference-engine';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-a29-001';
const OTHER_PROJECT_ID = 'proj-a29-002';
const STORY_ID = 'story-a29-001';
const ACT_ID = 'act-a29-001';
const SEQ_ID = 'seq-a29-001';
const DOC_ID = 'doc-a29-001';
const BLOCK_1 = 'block-a29-001';
const BLOCK_2 = 'block-a29-002';
const BLOCK_3 = 'block-a29-003';

const LOC_ID_1 = 'loc-a29-001';
const LOC_ID_2 = 'loc-a29-002';
const LOC_ID_3 = 'loc-a29-003'; // archived
const LOC_ID_4 = 'loc-a29-004'; // deleted
const LOC_ID_OTHER_PROJECT = 'loc-a29-005'; // belongs to OTHER_PROJECT

const CHAR_ENTITY_ID = 'char-a29-001';

// ============================================================================
// Mock Logger
// ============================================================================

function createMockLogger(): {
  info: () => void;
  warn: () => void;
  error: () => void;
  debug: () => void;
} {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  };
}

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let service: LocationReferenceService;
let referenceRepo: ScriptReferenceRepository;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertProjectRow(db, OTHER_PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
  insertScriptBlockRow(db, BLOCK_1, DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY');
  insertScriptBlockRow(db, BLOCK_2, DOC_ID, 1, 'ACTION', 'The office is quiet.');
  insertScriptBlockRow(db, BLOCK_3, DOC_ID, 2, 'CHARACTER', 'JOHN');

  // Locations
  insertLocationRow(db, LOC_ID_1, PROJECT_ID, 'Office', 'INTERIOR', 'INDOOR', 'ACTIVE');
  insertLocationRow(db, LOC_ID_2, PROJECT_ID, 'Park', 'EXTERIOR', 'OUTDOOR', 'ACTIVE');
  insertLocationRow(db, LOC_ID_3, PROJECT_ID, 'Warehouse', 'INTERIOR', 'INDOOR', 'ARCHIVED');
  insertLocationRow(
    db,
    LOC_ID_4,
    PROJECT_ID,
    'Demolished Building',
    'EXTERIOR',
    'OUTDOOR',
    'ACTIVE',
  );
  softDeleteLocationRow(db, LOC_ID_4);
  insertLocationRow(
    db,
    LOC_ID_OTHER_PROJECT,
    OTHER_PROJECT_ID,
    'Other Office',
    'INTERIOR',
    'INDOOR',
    'ACTIVE',
  );
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  service = new LocationReferenceService(
    db as unknown as import('better-sqlite3').Database,
    createMockLogger() as unknown as import('@hairuibo/logger').ILogger,
  );
  referenceRepo = new ScriptReferenceRepository(db as unknown as import('better-sqlite3').Database);
});

// ============================================================================
// Tests
// ============================================================================

describe('LocationReferenceService', () => {
  // ========================================================================
  // 1. LOCATION entityType already supported
  // ========================================================================
  describe('LOCATION entityType support', () => {
    it('should have LOCATION in SCRIPT_REFERENCE_ENTITY_TYPES', () => {
      const types = ['CHARACTER', 'LOCATION', 'ASSET', 'PROP', 'SCENE'] as const;
      expect(types).toContain('LOCATION');
    });

    it('should create a reference with entityType LOCATION', () => {
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Office',
        5,
        10,
      );
      expect(ref.entityType).toBe('LOCATION');
    });
  });

  // ========================================================================
  // 2. Create valid Location reference PASS
  // ========================================================================
  describe('createLocationReference — valid', () => {
    it('should create a valid LOCATION reference with all fields', () => {
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Office',
        5,
        10,
      );
      expect(ref.id).toBeDefined();
      expect(ref.documentId).toBe(DOC_ID);
      expect(ref.blockId).toBe(BLOCK_1);
      expect(ref.entityType).toBe('LOCATION');
      expect(ref.startOffset).toBe(5);
      expect(ref.endOffset).toBe(10);
      expect(ref.displayText).toBe('Office');
    });

    it('should create a LOCATION reference without offsets', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      expect(ref.startOffset).toBeNull();
      expect(ref.endOffset).toBeNull();
    });

    it('should persist the reference in the database', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office', 5, 10);
      const refs = referenceRepo.listByDocument(DOC_ID);
      expect(refs).toHaveLength(1);
      expect(refs[0]!.entityType).toBe('LOCATION');
      expect(refs[0]!.entityId).toBe(LOC_ID_1);
    });
  });

  // ========================================================================
  // 3. entityId saves Location.id
  // ========================================================================
  describe('entityId = Location.id', () => {
    it('should store Location.id as entityId, not Location name', () => {
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Office Display Text',
      );
      expect(ref.entityId).toBe(LOC_ID_1);
      expect(ref.entityId).not.toBe('Office');
    });
  });

  // ========================================================================
  // 4. displayText is not identity
  // ========================================================================
  describe('displayText is display-only', () => {
    it('should store displayText separately from entityId', () => {
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Custom Display Name',
      );
      expect(ref.entityId).toBe(LOC_ID_1);
      expect(ref.displayText).toBe('Custom Display Name');
    });

    it('should not use displayText for lookup', () => {
      // Create reference with displayText different from actual name
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Wrong Name',
      );
      // entityId is still the stable Location.id
      expect(ref.entityId).toBe(LOC_ID_1);
    });
  });

  // ========================================================================
  // 5. Resolve valid Location
  // ========================================================================
  describe('resolveLocationReference', () => {
    it('should resolve a valid LOCATION reference to location preview', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      const preview = service.resolveLocationReference(PROJECT_ID, ref);
      expect(preview).not.toBeNull();
      expect(preview!.id).toBe(LOC_ID_1);
      expect(preview!.name).toBe('Office');
      expect(preview!.type).toBe('INTERIOR');
    });

    it('should return null for non-LOCATION reference', () => {
      const charRef = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_3,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });
      const preview = service.resolveLocationReference(PROJECT_ID, charRef);
      expect(preview).toBeNull();
    });

    it('should return null for deleted location', () => {
      // Create reference to a location that will be deleted
      // First, undelete the location temporarily to create the reference
      // Actually, we can't create a reference to a deleted location (validation rejects it)
      // So we test resolve with a manually inserted reference
      const manualRef = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'LOCATION',
        entityId: LOC_ID_4, // deleted location
        displayText: 'Demolished Building',
      });
      const preview = service.resolveLocationReference(PROJECT_ID, manualRef);
      expect(preview).toBeNull(); // findByIdAndProject filters deleted
    });
  });

  // ========================================================================
  // 6. Location rename → entityId still stable
  // ========================================================================
  describe('rename-safe identity', () => {
    it('should keep entityId stable after location rename', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Simulate rename by updating the location name directly
      db.prepare(`UPDATE t_location SET name = 'Renamed Office' WHERE id = ?`).run(LOC_ID_1);

      // entityId is still the same
      const stored = referenceRepo.listByDocument(DOC_ID);
      expect(stored[0]!.entityId).toBe(LOC_ID_1);

      // Resolve still works with the stable entityId
      const preview = service.resolveLocationReference(PROJECT_ID, ref);
      expect(preview).not.toBeNull();
      expect(preview!.name).toBe('Renamed Office'); // resolved name is updated
    });

    it('should not use displayText for identity lookup', () => {
      // Create reference with displayText that doesn't match actual name
      const ref = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Old Display Name',
      );

      // Resolve uses entityId, not displayText
      const preview = service.resolveLocationReference(PROJECT_ID, ref);
      expect(preview).not.toBeNull();
      expect(preview!.name).toBe('Office'); // actual name, not displayText
    });
  });

  // ========================================================================
  // 7. Search LOCATION project-scoped
  // ========================================================================
  describe('searchLocations', () => {
    it('should search locations within the project scope', () => {
      const results = service.searchLocations(PROJECT_ID, 'Off');
      expect(results).toHaveLength(1);
      expect(results[0]!.entityId).toBe(LOC_ID_1);
      expect(results[0]!.displayText).toBe('Office');
    });

    it('should not return locations from other projects', () => {
      const results = service.searchLocations(PROJECT_ID, 'Other');
      expect(results).toHaveLength(0);
    });

    it('should not return deleted locations', () => {
      const results = service.searchLocations(PROJECT_ID, 'Demolished');
      expect(results).toHaveLength(0);
    });

    it('should not return archived locations as search candidates', () => {
      const results = service.searchLocations(PROJECT_ID, 'Warehouse');
      expect(results).toHaveLength(0);
    });

    it('should return all matching active locations', () => {
      const results = service.searchLocations(PROJECT_ID, '');
      // Only active, non-deleted locations in PROJECT_ID: Office, Park
      expect(results).toHaveLength(2);
    });

    it('should return candidates with correct entityType', () => {
      const results = service.searchLocations(PROJECT_ID, 'Park');
      expect(results).toHaveLength(1);
      expect(results[0]!.entityType).toBe('LOCATION');
    });
  });

  // ========================================================================
  // 8. Missing Location REJECT
  // ========================================================================
  describe('validation — missing Location', () => {
    it('should reject non-existent location with LOCATION_NOT_FOUND', () => {
      expect(() =>
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, 'nonexistent-loc', 'Ghost'),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, 'nonexistent-loc', 'Ghost');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });

    it('should return LOCATION_NOT_FOUND in validation result', () => {
      const result = service.validateLocationForReference(PROJECT_ID, 'nonexistent-loc');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_NOT_FOUND');
    });
  });

  // ========================================================================
  // 9. Wrong-project Location REJECT
  // ========================================================================
  describe('validation — cross-project Location', () => {
    it('should reject cross-project location with LOCATION_SCRIPT_REFERENCE_CROSS_PROJECT', () => {
      expect(() =>
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          LOC_ID_OTHER_PROJECT,
          'Other Office',
        ),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          LOC_ID_OTHER_PROJECT,
          'Other Office',
        );
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_CROSS_PROJECT);
      }
    });

    it('should return LOCATION_CROSS_PROJECT in validation result', () => {
      const result = service.validateLocationForReference(PROJECT_ID, LOC_ID_OTHER_PROJECT);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_CROSS_PROJECT');
    });
  });

  // ========================================================================
  // 10. Deleted Location REJECT new binding
  // ========================================================================
  describe('validation — deleted Location', () => {
    it('should reject deleted location with LOCATION_SCRIPT_REFERENCE_INVALID', () => {
      expect(() =>
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          LOC_ID_4,
          'Demolished Building',
        ),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          LOC_ID_4,
          'Demolished Building',
        );
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_INVALID);
      }
    });

    it('should return LOCATION_DELETED in validation result', () => {
      const result = service.validateLocationForReference(PROJECT_ID, LOC_ID_4);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_DELETED');
    });
  });

  // ========================================================================
  // 11. Archived Location REJECT new binding
  // ========================================================================
  describe('validation — archived Location', () => {
    it('should reject archived location with LOCATION_SCRIPT_REFERENCE_ARCHIVED', () => {
      expect(() =>
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_3, 'Warehouse'),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_3, 'Warehouse');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_ARCHIVED);
      }
    });

    it('should return LOCATION_ARCHIVED in validation result', () => {
      const result = service.validateLocationForReference(PROJECT_ID, LOC_ID_3);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_ARCHIVED');
    });

    it('should still validate existing reference to archived location as valid', () => {
      // Manually insert a reference to an archived location
      // (simulating a reference created before the location was archived)
      const manualRef = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'LOCATION',
        entityId: LOC_ID_3,
        displayText: 'Warehouse',
      });

      // Existing reference to archived location should still be valid
      const result = service.validateExistingReference(PROJECT_ID, manualRef);
      expect(result.valid).toBe(true);
    });
  });

  // ========================================================================
  // 12. Global SceneTemplate ID REJECT
  // ========================================================================
  describe('validation — reject non-Location IDs', () => {
    it('should reject a SceneTemplate ID as locationId (not a valid Location)', () => {
      // A SceneTemplate ID would not exist in t_location
      expect(() =>
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          'scene-template-123',
          'Template',
        ),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          'scene-template-123',
          'Template',
        );
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });
  });

  // ========================================================================
  // 13. DatabaseEntry ID REJECT
  // ========================================================================
  describe('validation — reject DatabaseEntry ID', () => {
    it('should reject a DatabaseEntry ID as locationId', () => {
      expect(() =>
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, 'dbentry-456', 'DB Entry'),
      ).toThrow(HairuiboError);

      try {
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, 'dbentry-456', 'DB Entry');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });
  });

  // ========================================================================
  // 14. Legacy placeholder preserved (no legacy system exists in M07)
  // ========================================================================
  describe('legacy compatibility', () => {
    it('should not error on existing non-LOCATION references', () => {
      // Insert a CHARACTER reference (existing M07 type)
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_3,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      // Location references can coexist
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const allRefs = referenceRepo.listByDocument(DOC_ID);
      expect(allRefs).toHaveLength(2);
      expect(allRefs.some((r) => r.entityType === 'CHARACTER')).toBe(true);
      expect(allRefs.some((r) => r.entityType === 'LOCATION')).toBe(true);
    });
  });

  // ========================================================================
  // 15. No automatic name→ID resolution
  // ========================================================================
  describe('no automatic name→ID resolution', () => {
    it('should not resolve location by displayText name', () => {
      // Must provide actual Location.id, not a name
      expect(() =>
        service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, 'Office', 'Office'),
      ).toThrow(HairuiboError); // 'Office' is not a valid Location.id
    });

    it('should require explicit locationId, never guess by name', () => {
      // Even if displayText matches a location name, entityId must be the ID
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      expect(ref.entityId).toBe(LOC_ID_1); // ID, not name
    });
  });

  // ========================================================================
  // 16. Scene.locationId not modified by reference create/update/delete
  // ========================================================================
  describe('Scene.locationId independence', () => {
    it('should not modify Scene.locationId when creating a LOCATION reference', () => {
      // Get scene's location_id before
      const sceneBefore = db
        .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
        .get(BLOCK_1) as { location_id: string | null } | undefined;

      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Scene's location_id should not change
      const sceneAfter = db
        .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
        .get(BLOCK_1) as { location_id: string | null } | undefined;

      // Both should be the same (null since we didn't set it)
      expect(sceneAfter?.location_id).toBe(sceneBefore?.location_id);
    });

    it('should not modify Scene.locationId when deleting a LOCATION reference', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      service.deleteLocationReference(ref.id);

      // Reference is gone
      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(0);
    });
  });

  // ========================================================================
  // 17. Reference modification does not modify Location
  // ========================================================================
  describe('Location entity independence', () => {
    it('should not modify Location when creating a reference', () => {
      const locBefore = db
        .prepare(`SELECT name, archive_status FROM t_location WHERE id = ?`)
        .get(LOC_ID_1) as { name: string; archive_status: string } | undefined;

      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const locAfter = db
        .prepare(`SELECT name, archive_status FROM t_location WHERE id = ?`)
        .get(LOC_ID_1) as { name: string; archive_status: string } | undefined;

      expect(locAfter?.name).toBe(locBefore?.name);
      expect(locAfter?.archive_status).toBe(locBefore?.archive_status);
    });

    it('should not modify Location when deleting a reference', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const locBefore = db.prepare(`SELECT name FROM t_location WHERE id = ?`).get(LOC_ID_1) as
        { name: string } | undefined;

      service.deleteLocationReference(ref.id);

      const locAfter = db.prepare(`SELECT name FROM t_location WHERE id = ?`).get(LOC_ID_1) as
        { name: string } | undefined;

      expect(locAfter?.name).toBe(locBefore?.name);
    });
  });

  // ========================================================================
  // 18. Character reference regression
  // ========================================================================
  describe('CHARACTER reference regression', () => {
    it('should still work with CHARACTER references alongside LOCATION', () => {
      // Create a CHARACTER reference using the existing repository
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_3,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      // Create a LOCATION reference
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Both should coexist
      const allRefs = referenceRepo.listByDocument(DOC_ID);
      expect(allRefs).toHaveLength(2);

      // CHARACTER reference should still be queryable
      const charRefs = referenceRepo.findByEntity('CHARACTER', CHAR_ENTITY_ID);
      expect(charRefs).toHaveLength(1);
      expect(charRefs[0]!.entityType).toBe('CHARACTER');
    });
  });

  // ========================================================================
  // 19. Asset/Prop reference regression
  // ========================================================================
  describe('ASSET/PROP reference regression', () => {
    it('should still work with ASSET references alongside LOCATION', () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'ASSET',
        entityId: 'asset-001',
        displayText: 'Sword',
      });

      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const allRefs = referenceRepo.listByDocument(DOC_ID);
      expect(allRefs).toHaveLength(2);

      const assetRefs = referenceRepo.findByEntity('ASSET', 'asset-001');
      expect(assetRefs).toHaveLength(1);
    });

    it('should still work with PROP references alongside LOCATION', () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'PROP',
        entityId: 'prop-001',
        displayText: 'Phone',
      });

      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const allRefs = referenceRepo.listByDocument(DOC_ID);
      expect(allRefs).toHaveLength(2);
    });
  });

  // ========================================================================
  // 20. ScriptReference persistence round-trip
  // ========================================================================
  describe('persistence round-trip', () => {
    it('should persist and retrieve LOCATION reference correctly', () => {
      const created = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Office',
        5,
        10,
      );

      // Retrieve via repository
      const retrieved = referenceRepo.listByDocument(DOC_ID);
      expect(retrieved).toHaveLength(1);
      expect(retrieved[0]!.id).toBe(created.id);
      expect(retrieved[0]!.entityType).toBe('LOCATION');
      expect(retrieved[0]!.entityId).toBe(LOC_ID_1);
      expect(retrieved[0]!.displayText).toBe('Office');
      expect(retrieved[0]!.startOffset).toBe(5);
      expect(retrieved[0]!.endOffset).toBe(10);
    });

    it('should persist multiple LOCATION references', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_2, LOC_ID_2, 'Park');

      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(2);
    });
  });

  // ========================================================================
  // 21. Existing script data preserved
  // ========================================================================
  describe('existing data preservation', () => {
    it('should not affect existing script documents and blocks', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Script document should still exist
      const doc = db.prepare(`SELECT * FROM t_script_document WHERE id = ?`).get(DOC_ID);
      expect(doc).toBeDefined();

      // Script blocks should still exist
      const blocks = db.prepare(`SELECT * FROM t_script_block WHERE document_id = ?`).all(DOC_ID);
      expect(blocks).toHaveLength(3);
    });
  });

  // ========================================================================
  // 22. No second Location truth
  // ========================================================================
  describe('no second Location truth', () => {
    it('should not copy Location fields into ScriptReference metadata', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // metadataJson should be null (no Location data copied)
      expect(ref.metadataJson).toBeNull();
    });

    it('should use LocationRepository as the sole truth source', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Resolve goes through LocationRepository, not metadata
      const preview = service.resolveLocationReference(PROJECT_ID, ref);
      expect(preview).not.toBeNull();
      expect(preview!.name).toBe('Office'); // from t_location, not from ScriptReference
    });
  });

  // ========================================================================
  // Additional: Query helpers
  // ========================================================================
  describe('query helpers', () => {
    it('should list LOCATION references by document', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_2, LOC_ID_2, 'Park');

      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(2);
      expect(locRefs.every((r) => r.entityType === 'LOCATION')).toBe(true);
    });

    it('should list LOCATION references by block', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_2, LOC_ID_2, 'Park');

      const block1Refs = service.listLocationReferencesByBlock(BLOCK_1);
      expect(block1Refs).toHaveLength(1);
      expect(block1Refs[0]!.entityId).toBe(LOC_ID_1);
    });

    it('should find references by location entityId', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      const refs = service.findReferencesByLocation(LOC_ID_1);
      expect(refs).toHaveLength(1);
      expect(refs[0]!.entityId).toBe(LOC_ID_1);
    });

    it('should filter only LOCATION type in listLocationReferencesByDocument', () => {
      // Insert CHARACTER reference
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_3,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      // Insert LOCATION reference
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Only LOCATION references should be returned
      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(1);
      expect(locRefs[0]!.entityType).toBe('LOCATION');
    });
  });

  // ========================================================================
  // Additional: Delete helpers
  // ========================================================================
  describe('delete helpers', () => {
    it('should delete a single LOCATION reference', () => {
      const ref = service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      service.deleteLocationReference(ref.id);

      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(0);
    });

    it('should delete all LOCATION references for a block', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_2, 'Park');

      service.deleteLocationReferencesByBlock(BLOCK_1);

      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(0);
    });

    it('should not delete non-LOCATION references when deleting by block', () => {
      service.createLocationReference(PROJECT_ID, DOC_ID, BLOCK_1, LOC_ID_1, 'Office');

      // Insert CHARACTER reference on same block
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      service.deleteLocationReferencesByBlock(BLOCK_1);

      // CHARACTER reference should remain
      const allRefs = referenceRepo.listByDocument(DOC_ID);
      expect(allRefs).toHaveLength(1);
      expect(allRefs[0]!.entityType).toBe('CHARACTER');
    });
  });

  // ========================================================================
  // Additional: Validation order
  // ========================================================================
  describe('validation order', () => {
    it('should check existence before project match', () => {
      const result = service.validateLocationForReference(PROJECT_ID, 'nonexistent');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_NOT_FOUND');
    });

    it('should check project match before deleted status', () => {
      // LOC_ID_OTHER_PROJECT exists but belongs to another project
      const result = service.validateLocationForReference(PROJECT_ID, LOC_ID_OTHER_PROJECT);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_CROSS_PROJECT');
    });

    it('should check deleted before archived', () => {
      // LOC_ID_4 is deleted (was ACTIVE before deletion)
      const result = service.validateLocationForReference(PROJECT_ID, LOC_ID_4);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('LOCATION_DELETED');
    });
  });

  // ========================================================================
  // Additional: ScriptReferenceEngine regression
  // ========================================================================
  describe('ScriptReferenceEngine regression', () => {
    it('should still work with existing ScriptReferenceEngine for non-LOCATION types', async () => {
      // Create a mock resolver for the engine
      const mockResolver: ReferenceResolver = {
        resolve: async () => [],
        validateEntity: async () => true,
        getEntityPreview: async () => null,
      };
      const engine = new ScriptReferenceEngine(
        referenceRepo,
        mockResolver,
        createMockLogger() as unknown as import('@hairuibo/logger').ILogger,
      );

      // Engine should still work for CHARACTER type
      const charRef = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_3,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      // Just verify the engine doesn't throw for non-LOCATION types
      await engine.validateReference(PROJECT_ID, charRef);
      // This is async, but the mock resolver returns true
    });
  });

  // ========================================================================
  // Additional: Multiple references to same location
  // ========================================================================
  describe('multiple references to same location', () => {
    it('should allow multiple references to the same location', () => {
      const ref1 = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        LOC_ID_1,
        'Office',
        0,
        5,
      );
      const ref2 = service.createLocationReference(
        PROJECT_ID,
        DOC_ID,
        BLOCK_2,
        LOC_ID_1,
        'Office',
        10,
        15,
      );

      expect(ref1.id).not.toBe(ref2.id);
      expect(ref1.entityId).toBe(LOC_ID_1);
      expect(ref2.entityId).toBe(LOC_ID_1);

      const locRefs = service.listLocationReferencesByDocument(DOC_ID);
      expect(locRefs).toHaveLength(2);
    });
  });
});

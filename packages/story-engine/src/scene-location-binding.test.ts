/**
 * Scene Location Binding Tests (M08-A28)
 *
 * Tests SceneService locationId integration:
 * - Create scene with locationId: valid, null, missing, non-existent, cross-project, archived
 * - Update scene locationId: set, change, clear, invalid values
 * - Persistence: locationId round-trip, coexistence with legacy location text
 * - Multi-scene: multiple scenes referencing same location
 *
 * Uses real MigrationRunner for full schema validation.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertLocationRow,
} from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';

const PROJECT_ID = 'proj-a28-001';
const PROJECT_ID_2 = 'proj-a28-002';
const LOCATION_ID_ACTIVE = 'loc-active-001';
const LOCATION_ID_ACTIVE_2 = 'loc-active-002';
const LOCATION_ID_ARCHIVED = 'loc-archived-001';
const LOCATION_ID_OTHER_PROJECT = 'loc-other-001';

describe('Scene Location Binding (M08-A28)', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let sequenceId: string;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'A28 Test Project');
    insertProjectRow(db, PROJECT_ID_2, 'A28 Other Project');

    // Create locations
    insertLocationRow(
      db,
      LOCATION_ID_ACTIVE,
      PROJECT_ID,
      'Active Location',
      'INTERIOR',
      'INDOOR',
      'ACTIVE',
    );
    insertLocationRow(
      db,
      LOCATION_ID_ACTIVE_2,
      PROJECT_ID,
      'Active Location 2',
      'EXTERIOR',
      'OUTDOOR',
      'ACTIVE',
    );
    insertLocationRow(
      db,
      LOCATION_ID_ARCHIVED,
      PROJECT_ID,
      'Archived Location',
      'INTERIOR',
      'INDOOR',
      'ARCHIVED',
    );
    insertLocationRow(
      db,
      LOCATION_ID_OTHER_PROJECT,
      PROJECT_ID_2,
      'Other Project Location',
      'INTERIOR',
      'INDOOR',
      'ACTIVE',
    );

    storyService = new StoryService(db as any);

    // Create hierarchy: story → act → sequence
    const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Test Story' });
    const act = storyService.createAct({
      projectId: PROJECT_ID,
      storyId: story.id,
      title: 'Test Act',
    });
    const seq = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act.id,
      title: 'Test Sequence',
    });
    sequenceId = seq.id;
  });

  // ========================================================================
  // Create Scene with locationId
  // ========================================================================

  describe('Create Scene with locationId', () => {
    it('should create scene with valid locationId', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene with Location',
        locationId: LOCATION_ID_ACTIVE,
      });

      expect(scene.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(scene.title).toBe('Scene with Location');
    });

    it('should create scene with null locationId (explicit null)', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene No Location',
        locationId: null,
      });

      expect(scene.locationId).toBeNull();
    });

    it('should create scene without locationId (defaults to null)', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene Default Location',
      });

      expect(scene.locationId).toBeNull();
    });

    it('should reject create with non-existent locationId', () => {
      const sceneService = storyService.getSceneService();

      expect(() => {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Bad Location',
          locationId: 'loc-nonexistent',
        });
      }).toThrow();

      try {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Bad Location',
          locationId: 'loc-nonexistent',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });

    it('should reject create with locationId from different project', () => {
      const sceneService = storyService.getSceneService();

      expect(() => {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Cross Project Location',
          locationId: LOCATION_ID_OTHER_PROJECT,
        });
      }).toThrow();

      try {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Cross Project Location',
          locationId: LOCATION_ID_OTHER_PROJECT,
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.SCENE_LOCATION_CROSS_PROJECT);
      }
    });

    it('should reject create with archived locationId', () => {
      const sceneService = storyService.getSceneService();

      expect(() => {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Archived Location',
          locationId: LOCATION_ID_ARCHIVED,
        });
      }).toThrow();

      try {
        sceneService.createScene({
          projectId: PROJECT_ID,
          sequenceId,
          title: 'Archived Location',
          locationId: LOCATION_ID_ARCHIVED,
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.SCENE_LOCATION_ARCHIVED);
      }
    });
  });

  // ========================================================================
  // Update Scene locationId
  // ========================================================================

  describe('Update Scene locationId', () => {
    it('should update scene: set locationId from null to valid', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Bind Location',
      });

      expect(scene.locationId).toBeNull();

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: LOCATION_ID_ACTIVE,
      });

      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE);
    });

    it('should update scene: change locationId to another valid', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Change Location',
        locationId: LOCATION_ID_ACTIVE,
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: LOCATION_ID_ACTIVE_2,
      });

      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE_2);
    });

    it('should update scene: clear locationId to null (unbind)', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Unbind Location',
        locationId: LOCATION_ID_ACTIVE,
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: null,
      });

      expect(updated.locationId).toBeNull();
    });

    it('should reject update with non-existent locationId', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Update Bad Location',
      });

      expect(() => {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: 'loc-nonexistent',
        });
      }).toThrow();

      try {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: 'loc-nonexistent',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND);
      }
    });

    it('should reject update with locationId from different project', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Update Cross Project',
      });

      expect(() => {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: LOCATION_ID_OTHER_PROJECT,
        });
      }).toThrow();

      try {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: LOCATION_ID_OTHER_PROJECT,
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.SCENE_LOCATION_CROSS_PROJECT);
      }
    });

    it('should reject update with archived locationId', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Update Archived',
      });

      expect(() => {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: LOCATION_ID_ARCHIVED,
        });
      }).toThrow();

      try {
        sceneService.updateScene(scene.id, PROJECT_ID, {
          locationId: LOCATION_ID_ARCHIVED,
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.SCENE_LOCATION_ARCHIVED);
      }
    });
  });

  // ========================================================================
  // Persistence & Coexistence
  // ========================================================================

  describe('Persistence & Coexistence', () => {
    it('should persist locationId across read (round-trip)', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Persist Test',
        locationId: LOCATION_ID_ACTIVE,
      });

      // Re-read from repository
      const reRead = sceneService.getScene(scene.id, PROJECT_ID);
      expect(reRead.locationId).toBe(LOCATION_ID_ACTIVE);
    });

    it('should coexist locationId with legacy location text', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Coexist Test',
        location: 'Legacy Location Text',
        locationId: LOCATION_ID_ACTIVE,
      });

      // Both fields should be stored
      expect(scene.location).toBe('Legacy Location Text');
      expect(scene.locationId).toBe(LOCATION_ID_ACTIVE);

      // Re-read to verify persistence
      const reRead = sceneService.getScene(scene.id, PROJECT_ID);
      expect(reRead.location).toBe('Legacy Location Text');
      expect(reRead.locationId).toBe(LOCATION_ID_ACTIVE);
    });

    it('should include locationId in list results', () => {
      const sceneService = storyService.getSceneService();
      sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'List Test 1',
        locationId: LOCATION_ID_ACTIVE,
      });
      sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'List Test 2',
      });

      const result = sceneService.listScenes(sequenceId);
      expect(result.records).toHaveLength(2);

      const withLocation = result.records.find((s) => s.title === 'List Test 1');
      const withoutLocation = result.records.find((s) => s.title === 'List Test 2');

      expect(withLocation!.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(withoutLocation!.locationId).toBeNull();
    });

    it('should allow update with only locationId change', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Only LocationId',
        location: 'Keep This',
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: LOCATION_ID_ACTIVE,
      });

      // locationId updated, other fields preserved
      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(updated.location).toBe('Keep This');
      expect(updated.title).toBe('Only LocationId');
    });
  });

  // ========================================================================
  // Update Semantics: undefined vs null vs non-null
  // ========================================================================

  describe('Update Semantics (undefined vs null vs non-null)', () => {
    it('should preserve locationId when update input omits locationId (undefined)', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Undefined Semantics',
        locationId: LOCATION_ID_ACTIVE,
      });

      // Update with title only — locationId is undefined (not in input)
      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        title: 'Updated Title',
      });

      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(updated.title).toBe('Updated Title');
    });

    it('should clear locationId when update input has locationId: null', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Null Semantics',
        locationId: LOCATION_ID_ACTIVE,
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: null,
      });

      expect(updated.locationId).toBeNull();
    });

    it('should set locationId when update input has locationId: string', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'String Semantics',
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        locationId: LOCATION_ID_ACTIVE,
      });

      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE);
    });
  });

  // ========================================================================
  // Multi-Scene & Edge Cases
  // ========================================================================

  describe('Multi-Scene & Edge Cases', () => {
    it('should allow multiple scenes to reference the same location', () => {
      const sceneService = storyService.getSceneService();

      const scene1 = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene 1 Same Location',
        locationId: LOCATION_ID_ACTIVE,
      });
      const scene2 = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene 2 Same Location',
        locationId: LOCATION_ID_ACTIVE,
      });

      expect(scene1.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(scene2.locationId).toBe(LOCATION_ID_ACTIVE);
    });

    it('should delete scene with locationId without FK violation', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Delete With Location',
        locationId: LOCATION_ID_ACTIVE,
      });

      // Should not throw (no DB FK constraint on location_id)
      expect(() => {
        sceneService.deleteScene(scene.id, PROJECT_ID);
      }).not.toThrow();

      // Verify scene is deleted
      expect(() => {
        sceneService.getScene(scene.id, PROJECT_ID);
      }).toThrow();
    });

    it('should not validate locationId on delete operation', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Delete No Validation',
      });

      // Delete should work regardless of locationId state
      expect(() => {
        sceneService.deleteScene(scene.id, PROJECT_ID);
      }).not.toThrow();
    });

    it('should preserve locationId when updating other fields', () => {
      const sceneService = storyService.getSceneService();
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Preserve LocationId',
        locationId: LOCATION_ID_ACTIVE,
      });

      const updated = sceneService.updateScene(scene.id, PROJECT_ID, {
        title: 'Updated Title',
        summary: 'New summary',
      });

      expect(updated.locationId).toBe(LOCATION_ID_ACTIVE);
      expect(updated.title).toBe('Updated Title');
      expect(updated.summary).toBe('New summary');
    });

    it('should handle createSceneWithValidation with locationId', () => {
      const sceneService = storyService.getSceneService();

      // Valid sequence + valid locationId → PASS
      const scene = sceneService.createSceneWithValidation(
        {
          projectId: PROJECT_ID,
          sequenceId,
          title: 'With Validation',
          locationId: LOCATION_ID_ACTIVE,
        },
        true,
      );

      expect(scene.locationId).toBe(LOCATION_ID_ACTIVE);
    });

    it('should reject createSceneWithValidation with invalid locationId even if sequence exists', () => {
      const sceneService = storyService.getSceneService();

      // Valid sequence + invalid locationId → REJECT (location validation runs first)
      expect(() => {
        sceneService.createSceneWithValidation(
          {
            projectId: PROJECT_ID,
            sequenceId,
            title: 'Invalid Location',
            locationId: LOCATION_ID_ARCHIVED,
          },
          true,
        );
      }).toThrow();
    });
  });
});

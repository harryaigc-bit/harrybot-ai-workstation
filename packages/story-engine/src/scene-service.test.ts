/**
 * Scene Service CRUD Tests (M06-21)
 *
 * Tests Scene, Beat, and SceneCharacterReference CRUD operations.
 * SceneService is an independent business boundary extracted from StoryService.
 *
 * Uses sql.js in-memory database with M06 migration DDL.
 * Cross-domain dependencies (CharacterService, AssetReferenceService) are not tested here
 * — they require integration tests with real character/asset data.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  createStoryTables,
  createProjectTable,
  insertTestProject,
} from './test-helpers/story-schema';
import { SceneService } from './scene-service';
import { StoryService } from './story-service';

const PROJECT_ID = 'proj-scene-test-001';

/**
 * Helper: create a full story hierarchy (story → act → sequence)
 * so we have a valid sequenceId for scene creation.
 */
function createTestHierarchy(service: StoryService) {
  const story = service.createStory({ projectId: PROJECT_ID, title: 'Test Story' });
  const act = service.createAct({ projectId: PROJECT_ID, storyId: story.id, title: 'Test Act' });
  const sequence = service.createSequence({
    projectId: PROJECT_ID,
    actId: act.id,
    title: 'Test Sequence',
  });
  return { storyId: story.id, actId: act.id, sequenceId: sequence.id };
}

describe('Scene Service', () => {
  let db: BetterSqlite3Database;
  let sceneService: SceneService;
  let storyService: StoryService;
  let sequenceId: string;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createStoryTables(db);
    insertTestProject(db, PROJECT_ID, 'Scene Test Project');
    storyService = new StoryService(db as any);
    sceneService = storyService.getSceneService();
    const hierarchy = createTestHierarchy(storyService);
    sequenceId = hierarchy.sequenceId;
  });

  // ========================================================================
  // Scene CRUD
  // ========================================================================

  describe('Scene CRUD', () => {
    it('should create a scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Opening Scene',
        location: 'Castle',
        timeOfDay: 'DAWN',
        summary: 'The hero arrives',
      });

      expect(scene.id).toBeDefined();
      expect(scene.projectId).toBe(PROJECT_ID);
      expect(scene.sequenceId).toBe(sequenceId);
      expect(scene.title).toBe('Opening Scene');
      expect(scene.location).toBe('Castle');
      expect(scene.timeOfDay).toBe('DAWN');
      expect(scene.summary).toBe('The hero arrives');
      expect(scene.sortOrder).toBe(0);
    });

    it('should create a scene with default sort order', () => {
      sceneService.createScene({ projectId: PROJECT_ID, sequenceId, title: 'Scene 1' });
      const scene2 = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Scene 2',
      });

      expect(scene2.sortOrder).toBe(1);
    });

    it('should list scenes by sequence', () => {
      sceneService.createScene({ projectId: PROJECT_ID, sequenceId, title: 'Scene A' });
      sceneService.createScene({ projectId: PROJECT_ID, sequenceId, title: 'Scene B' });

      const result = sceneService.listScenes(sequenceId);
      expect(result.records).toHaveLength(2);
    });

    it('should get a scene by ID and project', () => {
      const created = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Find Scene',
      });
      const found = sceneService.getScene(created.id, PROJECT_ID);

      expect(found.id).toBe(created.id);
      expect(found.title).toBe('Find Scene');
    });

    it('should throw when getting non-existent scene', () => {
      expect(() => sceneService.getScene('non-existent', PROJECT_ID)).toThrow();
    });

    it('should update a scene', () => {
      const created = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Original',
      });
      const updated = sceneService.updateScene(created.id, PROJECT_ID, {
        title: 'Updated',
        location: 'Forest',
        timeOfDay: 'NIGHT',
      });

      expect(updated.title).toBe('Updated');
      expect(updated.location).toBe('Forest');
      expect(updated.timeOfDay).toBe('NIGHT');
    });

    it('should update scene with null values (clear optional fields)', () => {
      const created = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'With Location',
        location: 'Castle',
      });

      const updated = sceneService.updateScene(created.id, PROJECT_ID, {
        location: null,
      });

      expect(updated.location).toBeNull();
    });

    it('should delete a scene', () => {
      const created = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Delete Scene',
      });
      sceneService.deleteScene(created.id, PROJECT_ID);

      expect(() => sceneService.getScene(created.id, PROJECT_ID)).toThrow();
    });

    it('should cascade delete beats when deleting a scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Cascade Scene',
      });
      const beat = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'ACTION',
        content: 'Hero fights',
      });

      sceneService.deleteScene(scene.id, PROJECT_ID);

      // Beat should be deleted too
      expect(() => sceneService.getBeat(beat.id, PROJECT_ID)).toThrow();
    });

    it('should cascade delete scene character references when deleting a scene', () => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Ref Scene',
      });

      // Insert a character reference directly (bypassing CharacterService validation)
      const db2 = db as any;
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${scene.id}', 'char-001', 'PROTAGONIST', 'Main character', datetime('now'), datetime('now'))`,
      );

      sceneService.deleteScene(scene.id, PROJECT_ID);

      // Character reference should be deleted
      const refs = sceneService.listSceneCharacterReferences({
        projectId: PROJECT_ID,
        sceneId: scene.id,
      });
      expect(refs.records).toHaveLength(0);
    });
  });

  // ========================================================================
  // Beat CRUD
  // ========================================================================

  describe('Beat CRUD', () => {
    let sceneId: string;

    beforeEach(() => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Beat Parent Scene',
      });
      sceneId = scene.id;
    });

    it('should create a beat', () => {
      const beat = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Hero enters the room',
      });

      expect(beat.id).toBeDefined();
      expect(beat.projectId).toBe(PROJECT_ID);
      expect(beat.sceneId).toBe(sceneId);
      expect(beat.beatType).toBe('ACTION');
      expect(beat.content).toBe('Hero enters the room');
      expect(beat.sortOrder).toBe(0);
    });

    it('should create a beat with custom sort order', () => {
      const beat = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'DIALOGUE',
        content: 'Hello',
        sortOrder: 3,
      });

      expect(beat.sortOrder).toBe(3);
    });

    it('should auto-increment sort order for beats', () => {
      sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Beat 1',
      });
      const beat2 = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'DIALOGUE',
        content: 'Beat 2',
      });

      expect(beat2.sortOrder).toBe(1);
    });

    it('should list beats by scene', () => {
      sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Beat A',
      });
      sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'DIALOGUE',
        content: 'Beat B',
      });

      const result = sceneService.listBeats(sceneId);
      expect(result.records).toHaveLength(2);
    });

    it('should get a beat by ID and project', () => {
      const created = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Find Beat',
      });
      const found = sceneService.getBeat(created.id, PROJECT_ID);

      expect(found.id).toBe(created.id);
      expect(found.content).toBe('Find Beat');
    });

    it('should throw when getting non-existent beat', () => {
      expect(() => sceneService.getBeat('non-existent', PROJECT_ID)).toThrow();
    });

    it('should update a beat', () => {
      const created = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Original',
      });
      const updated = sceneService.updateBeat(created.id, PROJECT_ID, {
        beatType: 'DIALOGUE',
        content: 'Updated content',
      });

      expect(updated.beatType).toBe('DIALOGUE');
      expect(updated.content).toBe('Updated content');
    });

    it('should update beat with null content', () => {
      const created = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Has content',
      });
      const updated = sceneService.updateBeat(created.id, PROJECT_ID, {
        content: null,
      });

      expect(updated.content).toBeNull();
    });

    it('should delete a beat', () => {
      const created = sceneService.createBeat({
        projectId: PROJECT_ID,
        sceneId,
        beatType: 'ACTION',
        content: 'Delete Beat',
      });
      sceneService.deleteBeat(created.id, PROJECT_ID);

      expect(() => sceneService.getBeat(created.id, PROJECT_ID)).toThrow();
    });
  });

  // ========================================================================
  // Scene Character Reference (direct DB operations)
  // ========================================================================

  describe('Scene Character Reference', () => {
    let sceneId: string;

    beforeEach(() => {
      const scene = sceneService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Char Ref Scene',
      });
      sceneId = scene.id;
    });

    it('should list scene character references by project', () => {
      // Insert directly to bypass CharacterService validation
      const db2 = db as any;
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', 'PROTAGONIST', 'Main hero', datetime('now'), datetime('now'))`,
      );

      const result = sceneService.listSceneCharacterReferences({ projectId: PROJECT_ID });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.characterId).toBe('char-001');
    });

    it('should list scene character references by scene', () => {
      const db2 = db as any;
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', 'PROTAGONIST', 'Hero', datetime('now'), datetime('now'))`,
      );

      const result = sceneService.listSceneCharacterReferences({ projectId: PROJECT_ID, sceneId });
      expect(result.records).toHaveLength(1);
    });

    it('should get a scene character reference by ID', () => {
      const db2 = db as any;
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-002', '${PROJECT_ID}', '${sceneId}', 'char-002', 'ANTAGONIST', 'Villain', datetime('now'), datetime('now'))`,
      );

      const ref = sceneService.getSceneCharacterReference('ref-002', PROJECT_ID);
      expect(ref.id).toBe('ref-002');
      expect(ref.characterId).toBe('char-002');
      expect(ref.role).toBe('ANTAGONIST');
    });

    it('should throw when getting non-existent scene character reference', () => {
      expect(() => sceneService.getSceneCharacterReference('non-existent', PROJECT_ID)).toThrow();
    });

    it('should filter by characterId', () => {
      const db2 = db as any;
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-010', '${PROJECT_ID}', '${sceneId}', 'char-010', 'SUPPORTING', 'Friend', datetime('now'), datetime('now'))`,
      );
      db2.exec(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, note, created_at, updated_at)
         VALUES ('ref-011', '${PROJECT_ID}', '${sceneId}', 'char-011', 'EXTRA', 'Background', datetime('now'), datetime('now'))`,
      );

      const result = sceneService.listSceneCharacterReferences({
        projectId: PROJECT_ID,
        characterId: 'char-010',
      });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.characterId).toBe('char-010');
    });
  });

  // ========================================================================
  // StoryService delegation to SceneService
  // ========================================================================

  describe('StoryService Scene/Beat delegation', () => {
    it('should create scene via StoryService delegation', () => {
      const scene = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Delegated Scene',
      });

      expect(scene.id).toBeDefined();
      expect(scene.title).toBe('Delegated Scene');
    });

    it('should create beat via StoryService delegation', () => {
      const scene = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId,
        title: 'Beat Parent',
      });

      const beat = storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'ACTION',
        content: 'Delegated beat',
      });

      expect(beat.id).toBeDefined();
      expect(beat.content).toBe('Delegated beat');
    });

    it('should validate sequence exists when creating scene via StoryService', () => {
      expect(() =>
        storyService.createScene({
          projectId: PROJECT_ID,
          sequenceId: 'non-existent',
          title: 'Orphan Scene',
        }),
      ).toThrow();
    });

    it('should validate scene exists when creating beat via StoryService', () => {
      expect(() =>
        storyService.createBeat({
          projectId: PROJECT_ID,
          sceneId: 'non-existent',
          beatType: 'ACTION',
          content: 'Orphan beat',
        }),
      ).toThrow();
    });
  });
});

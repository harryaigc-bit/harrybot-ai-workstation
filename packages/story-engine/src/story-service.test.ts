/**
 * Story Service CRUD Tests (M06-21)
 *
 * Tests Story, Act, Sequence CRUD operations.
 * Scene, Beat, and Scene-Character operations are tested in scene-service.test.ts
 * because they are delegated to SceneService.
 *
 * Uses sql.js in-memory database with M06 migration DDL.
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
import { StoryService } from './story-service';

const PROJECT_ID = 'proj-test-001';
const PROJECT_ID_2 = 'proj-test-002';

describe('Story Service', () => {
  let db: BetterSqlite3Database;
  let service: StoryService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createStoryTables(db);
    insertTestProject(db, PROJECT_ID, 'Test Project 1');
    insertTestProject(db, PROJECT_ID_2, 'Test Project 2');
    service = new StoryService(db as any);
  });

  // ========================================================================
  // Story CRUD
  // ========================================================================

  describe('Story CRUD', () => {
    it('should create a story', () => {
      const story = service.createStory({
        projectId: PROJECT_ID,
        title: 'My First Story',
        logline: 'A hero saves the world',
        genre: 'ACTION',
        tone: 'SERIOUS',
      });

      expect(story.id).toBeDefined();
      expect(story.projectId).toBe(PROJECT_ID);
      expect(story.title).toBe('My First Story');
      expect(story.logline).toBe('A hero saves the world');
      expect(story.genre).toBe('ACTION');
      expect(story.tone).toBe('SERIOUS');
      expect(story.sortOrder).toBe(0);
      expect(story.createdAt).toBeDefined();
      expect(story.updatedAt).toBeDefined();
    });

    it('should create a story with custom sort order', () => {
      const story = service.createStory({
        projectId: PROJECT_ID,
        title: 'Story with Order',
        sortOrder: 5,
      });

      expect(story.sortOrder).toBe(5);
    });

    it('should list stories by project', () => {
      service.createStory({ projectId: PROJECT_ID, title: 'Story 1' });
      service.createStory({ projectId: PROJECT_ID, title: 'Story 2' });
      service.createStory({ projectId: PROJECT_ID_2, title: 'Other Project Story' });

      const result = service.listStories(PROJECT_ID);
      expect(result.records).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('should list stories with genre filter', () => {
      service.createStory({ projectId: PROJECT_ID, title: 'Action', genre: 'ACTION' });
      service.createStory({ projectId: PROJECT_ID, title: 'Comedy', genre: 'COMEDY' });

      const result = service.listStories(PROJECT_ID, { genre: 'ACTION' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.title).toBe('Action');
    });

    it('should list stories with tone filter', () => {
      service.createStory({ projectId: PROJECT_ID, title: 'Serious', tone: 'SERIOUS' });
      service.createStory({ projectId: PROJECT_ID, title: 'Light', tone: 'LIGHT' });

      const result = service.listStories(PROJECT_ID, { tone: 'LIGHT' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.title).toBe('Light');
    });

    it('should get a story by ID and project', () => {
      const created = service.createStory({ projectId: PROJECT_ID, title: 'Find Me' });
      const found = service.getStory(created.id, PROJECT_ID);

      expect(found.id).toBe(created.id);
      expect(found.title).toBe('Find Me');
    });

    it('should throw when getting non-existent story', () => {
      expect(() => service.getStory('non-existent', PROJECT_ID)).toThrow();
    });

    it('should throw when getting story from wrong project', () => {
      const created = service.createStory({ projectId: PROJECT_ID, title: 'Wrong Project' });
      expect(() => service.getStory(created.id, PROJECT_ID_2)).toThrow();
    });

    it('should update a story', () => {
      const created = service.createStory({ projectId: PROJECT_ID, title: 'Original' });
      const updated = service.updateStory(created.id, PROJECT_ID, {
        title: 'Updated',
        logline: 'New logline',
      });

      expect(updated.title).toBe('Updated');
      expect(updated.logline).toBe('New logline');
    });

    it('should update story with null values (clear optional fields)', () => {
      const created = service.createStory({
        projectId: PROJECT_ID,
        title: 'With Logline',
        logline: 'Original logline',
      });

      const updated = service.updateStory(created.id, PROJECT_ID, {
        logline: null,
      });

      expect(updated.logline).toBeNull();
    });

    it('should delete a story', () => {
      const created = service.createStory({ projectId: PROJECT_ID, title: 'Delete Me' });
      service.deleteStory(created.id, PROJECT_ID);

      expect(() => service.getStory(created.id, PROJECT_ID)).toThrow();
    });

    it('should cascade delete acts when deleting a story', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Cascade Story' });
      const act = service.createAct({ projectId: PROJECT_ID, storyId: story.id, title: 'Act 1' });

      service.deleteStory(story.id, PROJECT_ID);

      // Act should be deleted too
      expect(() => service.getAct(act.id, PROJECT_ID)).toThrow();
    });

    it('should return delete guard result for story', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Guard Story' });
      service.createAct({ projectId: PROJECT_ID, storyId: story.id, title: 'Act 1' });

      const guard = service.storyDeleteGuard(story.id, PROJECT_ID);
      expect(guard.canDelete).toBe(true);
      expect(guard.references).toHaveLength(1);
      expect(guard.references[0]!.sourceType).toBe('STORY_ACT');
    });

    it('should return empty references for story with no acts', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });

      const guard = service.storyDeleteGuard(story.id, PROJECT_ID);
      expect(guard.canDelete).toBe(true);
      expect(guard.references).toHaveLength(0);
    });

    it('should auto-increment sort order for stories', () => {
      service.createStory({ projectId: PROJECT_ID, title: 'Story 1' });
      const story2 = service.createStory({ projectId: PROJECT_ID, title: 'Story 2' });

      expect(story2.sortOrder).toBe(1);
    });
  });

  // ========================================================================
  // Act CRUD
  // ========================================================================

  describe('Act CRUD', () => {
    let storyId: string;

    beforeEach(() => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Parent Story' });
      storyId = story.id;
    });

    it('should create an act', () => {
      const act = service.createAct({
        projectId: PROJECT_ID,
        storyId,
        title: 'Act I: Setup',
        summary: 'The beginning',
      });

      expect(act.id).toBeDefined();
      expect(act.projectId).toBe(PROJECT_ID);
      expect(act.storyId).toBe(storyId);
      expect(act.title).toBe('Act I: Setup');
      expect(act.summary).toBe('The beginning');
      expect(act.sortOrder).toBe(0);
    });

    it('should throw when creating act for non-existent story', () => {
      expect(() =>
        service.createAct({
          projectId: PROJECT_ID,
          storyId: 'non-existent',
          title: 'Orphan Act',
        }),
      ).toThrow();
    });

    it('should list acts by story', () => {
      service.createAct({ projectId: PROJECT_ID, storyId, title: 'Act I' });
      service.createAct({ projectId: PROJECT_ID, storyId, title: 'Act II' });

      const result = service.listActs(storyId);
      expect(result.records).toHaveLength(2);
    });

    it('should get an act by ID and project', () => {
      const created = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Find Act' });
      const found = service.getAct(created.id, PROJECT_ID);

      expect(found.id).toBe(created.id);
      expect(found.title).toBe('Find Act');
    });

    it('should throw when getting non-existent act', () => {
      expect(() => service.getAct('non-existent', PROJECT_ID)).toThrow();
    });

    it('should update an act', () => {
      const created = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Original Act' });
      const updated = service.updateAct(created.id, PROJECT_ID, {
        title: 'Updated Act',
        summary: 'New summary',
      });

      expect(updated.title).toBe('Updated Act');
      expect(updated.summary).toBe('New summary');
    });

    it('should delete an act', () => {
      const created = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Delete Act' });
      service.deleteAct(created.id, PROJECT_ID);

      expect(() => service.getAct(created.id, PROJECT_ID)).toThrow();
    });

    it('should cascade delete sequences when deleting an act', () => {
      const act = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Act' });
      const sequence = service.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Sequence',
      });

      service.deleteAct(act.id, PROJECT_ID);

      // Sequence should be deleted too
      expect(() => service.getSequence(sequence.id, PROJECT_ID)).toThrow();
    });

    it('should auto-increment sort order for acts', () => {
      service.createAct({ projectId: PROJECT_ID, storyId, title: 'Act 1' });
      const act2 = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Act 2' });

      expect(act2.sortOrder).toBe(1);
    });
  });

  // ========================================================================
  // Sequence CRUD
  // ========================================================================

  describe('Sequence CRUD', () => {
    let storyId: string;
    let actId: string;

    beforeEach(() => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Parent Story' });
      storyId = story.id;
      const act = service.createAct({ projectId: PROJECT_ID, storyId, title: 'Parent Act' });
      actId = act.id;
    });

    it('should create a sequence', () => {
      const sequence = service.createSequence({
        projectId: PROJECT_ID,
        actId,
        title: 'Opening Sequence',
        summary: 'The opening scenes',
      });

      expect(sequence.id).toBeDefined();
      expect(sequence.projectId).toBe(PROJECT_ID);
      expect(sequence.actId).toBe(actId);
      expect(sequence.title).toBe('Opening Sequence');
      expect(sequence.summary).toBe('The opening scenes');
      expect(sequence.sortOrder).toBe(0);
    });

    it('should throw when creating sequence for non-existent act', () => {
      expect(() =>
        service.createSequence({
          projectId: PROJECT_ID,
          actId: 'non-existent',
          title: 'Orphan Sequence',
        }),
      ).toThrow();
    });

    it('should list sequences by act', () => {
      service.createSequence({ projectId: PROJECT_ID, actId, title: 'Seq 1' });
      service.createSequence({ projectId: PROJECT_ID, actId, title: 'Seq 2' });

      const result = service.listSequences(actId);
      expect(result.records).toHaveLength(2);
    });

    it('should get a sequence by ID and project', () => {
      const created = service.createSequence({ projectId: PROJECT_ID, actId, title: 'Find Seq' });
      const found = service.getSequence(created.id, PROJECT_ID);

      expect(found.id).toBe(created.id);
      expect(found.title).toBe('Find Seq');
    });

    it('should throw when getting non-existent sequence', () => {
      expect(() => service.getSequence('non-existent', PROJECT_ID)).toThrow();
    });

    it('should update a sequence', () => {
      const created = service.createSequence({ projectId: PROJECT_ID, actId, title: 'Original' });
      const updated = service.updateSequence(created.id, PROJECT_ID, {
        title: 'Updated',
        summary: 'New summary',
      });

      expect(updated.title).toBe('Updated');
      expect(updated.summary).toBe('New summary');
    });

    it('should delete a sequence', () => {
      const created = service.createSequence({ projectId: PROJECT_ID, actId, title: 'Delete Seq' });
      service.deleteSequence(created.id, PROJECT_ID);

      expect(() => service.getSequence(created.id, PROJECT_ID)).toThrow();
    });

    it('should cascade delete scenes when deleting a sequence', () => {
      const sequence = service.createSequence({ projectId: PROJECT_ID, actId, title: 'Seq' });
      const scene = service.createScene({
        projectId: PROJECT_ID,
        sequenceId: sequence.id,
        title: 'Scene',
      });

      service.deleteSequence(sequence.id, PROJECT_ID);

      // Scene should be deleted too
      expect(() => service.getScene(scene.id, PROJECT_ID)).toThrow();
    });

    it('should auto-increment sort order for sequences', () => {
      service.createSequence({ projectId: PROJECT_ID, actId, title: 'Seq 1' });
      const seq2 = service.createSequence({ projectId: PROJECT_ID, actId, title: 'Seq 2' });

      expect(seq2.sortOrder).toBe(1);
    });
  });

  // ========================================================================
  // Story Snapshot
  // ========================================================================

  describe('Story Snapshot', () => {
    it('should return complete story snapshot with all children', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Snapshot Story' });
      const act = service.createAct({ projectId: PROJECT_ID, storyId: story.id, title: 'Act I' });
      const sequence = service.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Sequence 1',
      });
      const scene = service.createScene({
        projectId: PROJECT_ID,
        sequenceId: sequence.id,
        title: 'Scene 1',
      });
      service.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'ACTION',
        content: 'Hero enters',
      });

      const snapshot = service.getStorySnapshot(story.id, PROJECT_ID);

      expect(snapshot.story.id).toBe(story.id);
      expect(snapshot.acts).toHaveLength(1);
      expect(snapshot.acts[0]!.act.id).toBe(act.id);
      expect(snapshot.acts[0]!.sequences).toHaveLength(1);
      expect(snapshot.acts[0]!.sequences[0]!.sequence.id).toBe(sequence.id);
      expect(snapshot.acts[0]!.sequences[0]!.scenes).toHaveLength(1);
      expect(snapshot.acts[0]!.sequences[0]!.scenes[0]!.scene.id).toBe(scene.id);
      expect(snapshot.acts[0]!.sequences[0]!.scenes[0]!.beats).toHaveLength(1);
    });

    it('should return empty snapshot for story with no children', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const snapshot = service.getStorySnapshot(story.id, PROJECT_ID);

      expect(snapshot.story.id).toBe(story.id);
      expect(snapshot.acts).toHaveLength(0);
    });
  });

  // ========================================================================
  // Inventory
  // ========================================================================

  describe('Inventory', () => {
    it('should return complete inventory for a project', () => {
      const story = service.createStory({ projectId: PROJECT_ID, title: 'Inv Story' });
      const act = service.createAct({ projectId: PROJECT_ID, storyId: story.id, title: 'Act' });
      const sequence = service.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Seq',
      });
      const scene = service.createScene({
        projectId: PROJECT_ID,
        sequenceId: sequence.id,
        title: 'Scene',
      });
      service.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'DIALOGUE',
        content: 'Hello',
      });

      const inventory = service.getInventory(PROJECT_ID);

      expect(inventory.stories).toHaveLength(1);
      expect(inventory.acts).toHaveLength(1);
      expect(inventory.sequences).toHaveLength(1);
      expect(inventory.scenes).toHaveLength(1);
      expect(inventory.beats).toHaveLength(1);
      expect(inventory.sceneCharacterReferences).toHaveLength(0);
    });

    it('should return empty inventory for project with no stories', () => {
      const inventory = service.getInventory(PROJECT_ID);

      expect(inventory.stories).toHaveLength(0);
      expect(inventory.acts).toHaveLength(0);
      expect(inventory.sequences).toHaveLength(0);
      expect(inventory.scenes).toHaveLength(0);
      expect(inventory.beats).toHaveLength(0);
    });
  });
});

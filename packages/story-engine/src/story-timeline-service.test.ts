/**
 * Story Timeline Service Tests (M06-12)
 *
 * Tests deterministic timeline generation:
 * - Narrative order (Act→Sequence→Scene traversal)
 * - Character event markers
 * - Empty timeline (story with no acts)
 * - Single act, single scene
 * - Multiple acts with interleaved characters
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { StoryTimelineService } from './story-timeline-service';

const PROJECT_ID = 'proj-timeline-test-001';

describe('Story Timeline Service', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let timelineService: StoryTimelineService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Timeline Test Project');
    storyService = new StoryService(db as any);
    timelineService = new StoryTimelineService(db as any);
  });

  // ========================================================================
  // Empty timeline
  // ========================================================================

  describe('empty timeline', () => {
    it('should return empty narrative order for story with no acts', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.storyId).toBe(story.id);
      expect(result.narrativeOrder).toHaveLength(0);
      expect(result.characterEventMarkers).toHaveLength(0);
    });
  });

  // ========================================================================
  // Single act, single scene
  // ========================================================================

  describe('single act with single scene', () => {
    it('should return one timeline entry', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Simple Story' });
      const act = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 1',
      });
      const seq = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Sequence 1',
      });
      const scene = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Opening Scene',
        location: 'Castle',
        timeOfDay: 'DAWN',
      });

      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.narrativeOrder).toHaveLength(1);
      expect(result.narrativeOrder[0]!.sceneId).toBe(scene.id);
      expect(result.narrativeOrder[0]!.title).toBe('Opening Scene');
      expect(result.narrativeOrder[0]!.location).toBe('Castle');
      expect(result.narrativeOrder[0]!.timeOfDay).toBe('DAWN');
      expect(result.narrativeOrder[0]!.actTitle).toBe('Act 1');
      expect(result.narrativeOrder[0]!.sequenceTitle).toBe('Sequence 1');
    });
  });

  // ========================================================================
  // Multiple acts with scenes
  // ========================================================================

  describe('multiple acts with scenes', () => {
    it('should return scenes in narrative order across acts', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Multi-Act Story' });
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act I',
      });
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act II',
      });

      const seq1 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Seq 1-1',
      });
      const seq2 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act2.id,
        title: 'Seq 2-1',
      });

      const scene1 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq1.id,
        title: 'Scene 1',
      });
      const scene2 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq1.id,
        title: 'Scene 2',
      });
      const scene3 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq2.id,
        title: 'Scene 3',
      });

      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.narrativeOrder).toHaveLength(3);
      expect(result.narrativeOrder[0]!.sceneId).toBe(scene1.id);
      expect(result.narrativeOrder[0]!.actTitle).toBe('Act I');
      expect(result.narrativeOrder[1]!.sceneId).toBe(scene2.id);
      expect(result.narrativeOrder[1]!.actTitle).toBe('Act I');
      expect(result.narrativeOrder[2]!.sceneId).toBe(scene3.id);
      expect(result.narrativeOrder[2]!.actTitle).toBe('Act II');
    });
  });

  // ========================================================================
  // Character event markers
  // ========================================================================

  describe('character event markers', () => {
    it('should include character markers when characters are attached to scenes', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Character Story' });
      const act = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 1',
      });
      const seq = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Seq 1',
      });
      const scene = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene with Characters',
      });

      // Insert character reference directly (bypassing CharacterService validation)
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-1', ?, ?, 'char-hero', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-2', ?, ?, 'char-villain', 'ANTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);

      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.characterEventMarkers).toHaveLength(2);
      expect(result.characterEventMarkers[0]!.characterId).toBe('char-hero');
      expect(result.characterEventMarkers[0]!.role).toBe('PROTAGONIST');
      expect(result.characterEventMarkers[0]!.sceneId).toBe(scene.id);
      expect(result.characterEventMarkers[1]!.characterId).toBe('char-villain');
      expect(result.characterEventMarkers[1]!.role).toBe('ANTAGONIST');
    });

    it('should return empty markers when no characters are attached', () => {
      const story = storyService.createStory({
        projectId: PROJECT_ID,
        title: 'No Characters Story',
      });
      const act = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 1',
      });
      const seq = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Seq 1',
      });
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq.id, title: 'Empty Scene' });

      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.characterEventMarkers).toHaveLength(0);
    });
  });

  // ========================================================================
  // Scene metadata
  // ========================================================================

  describe('scene metadata in timeline', () => {
    it('should include scene metadata in timeline entries', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Metadata Story' });
      const act = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 1',
      });
      const seq = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Seq 1',
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene with Meta',
        metadata: JSON.stringify({ target_duration_sec: 120 }),
      });

      const result = timelineService.getTimeline(story.id, PROJECT_ID);

      expect(result.narrativeOrder).toHaveLength(1);
      expect(result.narrativeOrder[0]!.metadata).toBe(JSON.stringify({ target_duration_sec: 120 }));
    });
  });

  // ========================================================================
  // Error handling
  // ========================================================================

  describe('error handling', () => {
    it('should throw when story does not exist', () => {
      expect(() => timelineService.getTimeline('non-existent-story', PROJECT_ID)).toThrow();
    });

    it('should throw when story belongs to different project', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'My Story' });
      expect(() => timelineService.getTimeline(story.id, 'other-project')).toThrow();
    });
  });
});

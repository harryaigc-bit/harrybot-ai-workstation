/**
 * Story Statistics Service Tests (M06-13)
 *
 * Tests deterministic statistics generation:
 * - Counts (acts, sequences, scenes, beats, characters)
 * - Durations (from metadata.target_duration_sec)
 * - Distributions (beatType, characterAppearance, roleInScene, location)
 * - Empty project (story with no children)
 * - Act duration ratios
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { StoryStatisticsService } from './story-statistics-service';

const PROJECT_ID = 'proj-stats-test-001';

describe('Story Statistics Service', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let statsService: StoryStatisticsService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Stats Test Project');
    storyService = new StoryService(db as any);
    statsService = new StoryStatisticsService(db as any);
  });

  // ========================================================================
  // Empty story
  // ========================================================================

  describe('empty story statistics', () => {
    it('should return zero counts for story with no children', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.counts.acts).toBe(0);
      expect(result.counts.sequences).toBe(0);
      expect(result.counts.scenes).toBe(0);
      expect(result.counts.beats).toBe(0);
      expect(result.counts.characters).toBe(0);
    });

    it('should return zero durations for story with no scenes', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.durations.totalTargetDurationSec).toBe(0);
      expect(result.durations.sceneAverageDurationSec).toBe(0);
      expect(result.durations.actDurationRatios).toHaveLength(0);
    });

    it('should return empty distributions for story with no children', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.distributions.beatTypeDistribution).toHaveLength(0);
      expect(result.distributions.characterAppearanceCount).toHaveLength(0);
      expect(result.distributions.roleInSceneDistribution).toHaveLength(0);
      expect(result.distributions.locationUsage).toHaveLength(0);
    });
  });

  // ========================================================================
  // Counts
  // ========================================================================

  describe('entity counts', () => {
    it('should count acts, sequences, scenes, and beats correctly', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Count Story' });
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 1',
      });
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act 2',
      });

      const seq1 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Seq 1',
      });
      const seq2 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act2.id,
        title: 'Seq 2',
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
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq2.id, title: 'Scene 3' });

      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene1.id,
        beatType: 'ACTION',
        content: 'Beat 1',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene1.id,
        beatType: 'DIALOGUE',
        content: 'Beat 2',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene2.id,
        beatType: 'ACTION',
        content: 'Beat 3',
      });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.counts.acts).toBe(2);
      expect(result.counts.sequences).toBe(2);
      expect(result.counts.scenes).toBe(3);
      expect(result.counts.beats).toBe(3);
    });

    it('should count unique characters from scene character references', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Char Count Story' });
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
        title: 'Scene 1',
      });

      // Insert character references directly
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-1', ?, ?, 'char-a', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-2', ?, ?, 'char-b', 'SUPPORTING', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);
      // Same character in another scene — should count as 1 unique
      const scene2 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene 2',
      });
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-3', ?, ?, 'char-a', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene2.id);

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.counts.characters).toBe(2); // char-a and char-b (unique)
    });
  });

  // ========================================================================
  // Durations
  // ========================================================================

  describe('durations from metadata', () => {
    it('should extract total target duration from scene metadata', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Duration Story' });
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
        title: 'Scene 120s',
        metadata: JSON.stringify({ target_duration_sec: 120 }),
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene 60s',
        metadata: JSON.stringify({ target_duration_sec: 60 }),
      });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.durations.totalTargetDurationSec).toBe(180);
      expect(result.durations.sceneAverageDurationSec).toBe(90);
    });

    it('should handle scenes without duration metadata', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'No Duration Story' });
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
        title: 'No Meta Scene',
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'With Meta Scene',
        metadata: JSON.stringify({ target_duration_sec: 100 }),
      });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.durations.totalTargetDurationSec).toBe(100);
      expect(result.durations.sceneAverageDurationSec).toBe(50);
    });

    it('should calculate act duration ratios based on scene count', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Ratio Story' });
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
        title: 'Seq 1',
      });
      const seq2 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act2.id,
        title: 'Seq 2',
      });

      // Act I: 3 scenes, Act II: 1 scene → ratios 0.75 and 0.25
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq1.id, title: 'S1' });
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq1.id, title: 'S2' });
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq1.id, title: 'S3' });
      storyService.createScene({ projectId: PROJECT_ID, sequenceId: seq2.id, title: 'S4' });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      expect(result.durations.actDurationRatios).toHaveLength(2);
      expect(result.durations.actDurationRatios[0]!.ratio).toBeCloseTo(0.75);
      expect(result.durations.actDurationRatios[1]!.ratio).toBeCloseTo(0.25);
    });
  });

  // ========================================================================
  // Distributions
  // ========================================================================

  describe('distributions', () => {
    it('should count beat type distribution', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Beat Dist Story' });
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
        title: 'Scene 1',
      });

      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'ACTION',
        content: 'A1',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'ACTION',
        content: 'A2',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene.id,
        beatType: 'DIALOGUE',
        content: 'D1',
      });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      const actionItem = result.distributions.beatTypeDistribution.find((d) => d.key === 'ACTION');
      const dialogueItem = result.distributions.beatTypeDistribution.find(
        (d) => d.key === 'DIALOGUE',
      );
      expect(actionItem?.count).toBe(2);
      expect(dialogueItem?.count).toBe(1);
    });

    it('should count location usage', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Location Story' });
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
        title: 'S1',
        location: 'Castle',
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'S2',
        location: 'Castle',
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'S3',
        location: 'Forest',
      });

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      const castleItem = result.distributions.locationUsage.find((d) => d.key === 'Castle');
      const forestItem = result.distributions.locationUsage.find((d) => d.key === 'Forest');
      expect(castleItem?.count).toBe(2);
      expect(forestItem?.count).toBe(1);
    });

    it('should count character appearances across scenes', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Appearances Story' });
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
      const scene1 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene 1',
      });
      const scene2 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Scene 2',
      });

      const db2 = db as any;
      // char-a appears in both scenes, char-b in one
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-1', ?, ?, 'char-a', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene1.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-2', ?, ?, 'char-b', 'SUPPORTING', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene1.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-3', ?, ?, 'char-a', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene2.id);

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      const charAItem = result.distributions.characterAppearanceCount.find(
        (d) => d.characterId === 'char-a',
      );
      const charBItem = result.distributions.characterAppearanceCount.find(
        (d) => d.characterId === 'char-b',
      );
      expect(charAItem?.count).toBe(2);
      expect(charBItem?.count).toBe(1);
    });

    it('should count role in scene distribution', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Role Story' });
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
        title: 'Scene 1',
      });

      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-1', ?, ?, 'char-a', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-2', ?, ?, 'char-b', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-3', ?, ?, 'char-c', 'ANTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene.id);

      const result = statsService.getStatistics(story.id, PROJECT_ID);

      const protagonistItem = result.distributions.roleInSceneDistribution.find(
        (d) => d.key === 'PROTAGONIST',
      );
      const antagonistItem = result.distributions.roleInSceneDistribution.find(
        (d) => d.key === 'ANTAGONIST',
      );
      expect(protagonistItem?.count).toBe(2);
      expect(antagonistItem?.count).toBe(1);
    });
  });

  // ========================================================================
  // Error handling
  // ========================================================================

  describe('error handling', () => {
    it('should throw when story does not exist', () => {
      expect(() => statsService.getStatistics('non-existent', PROJECT_ID)).toThrow();
    });
  });
});

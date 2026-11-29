/**
 * Story Engine Full Integration Test (M06-24)
 *
 * End-to-end test covering the complete story lifecycle:
 * - Open project → Create story → Attach hierarchy → Generate outline
 * - Build context → Reorder → Move → Timeline → Statistics
 * - Close → Reopen → Verify persistence
 *
 * Uses production MigrationRunner via migration-setup.ts.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { OutlineService } from './outline-service';
import { StoryTimelineService } from './story-timeline-service';
import { StoryStatisticsService } from './story-statistics-service';

const PROJECT_ID = 'proj-integration-001';

describe('Story Engine Full Integration', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let outlineService: OutlineService;
  let timelineService: StoryTimelineService;
  let statsService: StoryStatisticsService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Integration Test Project');
    storyService = new StoryService(db as any);
    outlineService = new OutlineService(db as any);
    timelineService = new StoryTimelineService(db as any);
    statsService = new StoryStatisticsService(db as any);
  });

  // ========================================================================
  // Full lifecycle: Create → Hierarchy → Outline → Context → Reorder → Move → Timeline → Stats → Close → Reopen
  // ========================================================================

  describe('complete story lifecycle', () => {
    it('should complete full story lifecycle without errors', () => {
      // 1. Create story
      const story = storyService.createStory({
        projectId: PROJECT_ID,
        title: 'Integration Test Story',
        logline: 'A hero saves the world',
        genre: 'ACTION',
        tone: 'SERIOUS',
      });
      expect(story.id).toBeDefined();
      expect(story.title).toBe('Integration Test Story');

      // 2. Attach hierarchy: Act → Sequence → Scene → Beat
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act I: Setup',
      });
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act II: Confrontation',
      });
      const act3 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act III: Resolution',
      });

      const seq1a = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Opening Sequence',
      });
      const seq1b = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Inciting Incident',
      });
      const seq2a = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act2.id,
        title: 'Rising Action',
      });
      const seq3a = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act3.id,
        title: 'Climax and Resolution',
      });

      const scene1 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq1a.id,
        title: 'Opening Scene',
        location: 'Village',
        timeOfDay: 'DAWN',
        metadata: JSON.stringify({ target_duration_sec: 120 }),
      });
      const scene2 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq1a.id,
        title: 'Call to Adventure',
        location: 'Village',
        timeOfDay: 'MORNING',
        metadata: JSON.stringify({ target_duration_sec: 90 }),
      });
      storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq2a.id,
        title: 'First Challenge',
        location: 'Forest',
        timeOfDay: 'AFTERNOON',
        metadata: JSON.stringify({ target_duration_sec: 180 }),
      });
      const scene4 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq3a.id,
        title: 'Final Battle',
        location: 'Castle',
        timeOfDay: 'NIGHT',
        metadata: JSON.stringify({ target_duration_sec: 240 }),
      });

      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene1.id,
        beatType: 'ACTION',
        content: 'Hero wakes up',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene1.id,
        beatType: 'DIALOGUE',
        content: 'Village elder speaks',
      });
      storyService.createBeat({
        projectId: PROJECT_ID,
        sceneId: scene4.id,
        beatType: 'ACTION',
        content: 'Epic battle',
      });

      // Add character references
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-1', ?, ?, 'char-hero', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene1.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-2', ?, ?, 'char-villain', 'ANTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene4.id);
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
         VALUES ('ref-3', ?, ?, 'char-hero', 'PROTAGONIST', datetime('now'), datetime('now'))`,
        )
        .run(PROJECT_ID, scene4.id);

      // 3. Generate outline tree
      const outline = outlineService.generateOutlineTree(story.id, PROJECT_ID);
      expect(outline.storyId).toBe(story.id);
      expect(outline.acts).toHaveLength(3);
      expect(outline.acts[0]!.sequences).toHaveLength(2);
      expect(outline.acts[0]!.sequences[0]!.scenes).toHaveLength(2);
      expect(outline.acts[0]!.sequences[0]!.scenes[0]!.beats).toHaveLength(2);

      // 4. Reorder: swap acts
      outlineService.reorder({
        projectId: PROJECT_ID,
        entityType: 'ACT',
        ids: [act3.id, act2.id, act1.id],
      });
      const reorderedActs = storyService.listActs(story.id).records;
      expect(reorderedActs[0]!.id).toBe(act3.id);
      expect(reorderedActs[1]!.id).toBe(act2.id);
      expect(reorderedActs[2]!.id).toBe(act1.id);

      // 5. Move: move scene2 from seq1a to seq1b
      outlineService.move({
        projectId: PROJECT_ID,
        entityType: 'SCENE',
        entityId: scene2.id,
        targetParentId: seq1b.id,
      });
      const scenesInSeq1b = storyService.listScenes(seq1b.id).records;
      expect(scenesInSeq1b.some((s) => s.id === scene2.id)).toBe(true);

      // 6. Timeline
      const timeline = timelineService.getTimeline(story.id, PROJECT_ID);
      expect(timeline.narrativeOrder.length).toBeGreaterThanOrEqual(4);
      expect(timeline.characterEventMarkers.length).toBeGreaterThanOrEqual(3);

      // 7. Statistics
      const stats = statsService.getStatistics(story.id, PROJECT_ID);
      expect(stats.counts.acts).toBe(3);
      expect(stats.counts.sequences).toBe(4);
      expect(stats.counts.scenes).toBe(4);
      expect(stats.counts.beats).toBe(3);
      expect(stats.counts.characters).toBe(2); // hero + villain
      expect(stats.durations.totalTargetDurationSec).toBe(630); // 120+90+180+240
      expect(stats.distributions.beatTypeDistribution.length).toBeGreaterThan(0);
      expect(stats.distributions.locationUsage.length).toBeGreaterThan(0);

      // 8. Verify persistence — get story snapshot
      const snapshot = storyService.getStorySnapshot(story.id, PROJECT_ID);
      expect(snapshot.story.id).toBe(story.id);
      expect(snapshot.acts).toHaveLength(3);

      // 9. Delete and verify
      storyService.deleteStory(story.id, PROJECT_ID);
      const remainingStories = storyService.listStories(PROJECT_ID);
      expect(remainingStories.records.find((s) => s.id === story.id)).toBeUndefined();

      // 10. Hard delete via project cascade (simulating project deletion)
      db2.prepare(`DELETE FROM t_project WHERE id = ?`).run(PROJECT_ID);
      const storyCountResult = db2.prepare(`SELECT COUNT(*) as c FROM t_story`).get() as Record<
        string,
        unknown
      >;
      expect(storyCountResult['c']).toBe(0);
    });
  });

  // ========================================================================
  // Multi-story project
  // ========================================================================

  describe('multi-story project', () => {
    it('should handle multiple stories in the same project', () => {
      const story1 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 1' });
      const story2 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 2' });

      // Add hierarchy to story1
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story1.id,
        title: 'Act 1',
      });
      storyService.createSequence({ projectId: PROJECT_ID, actId: act1.id, title: 'Seq 1' });

      // Add hierarchy to story2
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story2.id,
        title: 'Act A',
      });
      storyService.createSequence({ projectId: PROJECT_ID, actId: act2.id, title: 'Seq A' });

      // Verify isolation
      const acts1 = storyService.listActs(story1.id).records;
      const acts2 = storyService.listActs(story2.id).records;
      expect(acts1).toHaveLength(1);
      expect(acts2).toHaveLength(1);
      expect(acts1[0]!.id).toBe(act1.id);
      expect(acts2[0]!.id).toBe(act2.id);

      // Verify list
      const stories = storyService.listStories(PROJECT_ID);
      expect(stories.records).toHaveLength(2);
    });
  });

  // ========================================================================
  // Cross-project isolation
  // ========================================================================

  describe('cross-project isolation', () => {
    it('should not allow accessing story from different project', () => {
      const PROJECT_ID_OTHER = 'proj-other-999';
      insertProjectRow(db, PROJECT_ID_OTHER, 'Other Project');

      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'My Story' });

      expect(() => storyService.getStory(story.id, PROJECT_ID_OTHER)).toThrow();
    });
  });

  // ========================================================================
  // Story snapshot
  // ========================================================================

  describe('story snapshot', () => {
    it('should return complete snapshot with all children', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Snapshot Story' });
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
        content: 'Beat 1',
      });

      const snapshot = storyService.getStorySnapshot(story.id, PROJECT_ID);

      expect(snapshot.story.id).toBe(story.id);
      expect(snapshot.acts).toHaveLength(1);
      expect(snapshot.acts[0]!.act.id).toBe(act.id);
      expect(snapshot.acts[0]!.sequences).toHaveLength(1);
      expect(snapshot.acts[0]!.sequences[0]!.sequence.id).toBe(seq.id);
      expect(snapshot.acts[0]!.sequences[0]!.scenes).toHaveLength(1);
      expect(snapshot.acts[0]!.sequences[0]!.scenes[0]!.scene.id).toBe(scene.id);
      expect(snapshot.acts[0]!.sequences[0]!.scenes[0]!.beats).toHaveLength(1);
    });
  });

  // ========================================================================
  // Reopen and verify
  // ========================================================================

  describe('reopen and verify persistence', () => {
    it('should persist all data across service instances', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Persist Story' });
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
        content: 'Beat 1',
      });

      // Create new service instances pointing to same DB
      const newStoryService = new StoryService(db as any);
      const newOutlineService = new OutlineService(db as any);

      // Verify data persists
      const storyCheck = newStoryService.getStory(story.id, PROJECT_ID);
      expect(storyCheck.title).toBe('Persist Story');

      const outline = newOutlineService.generateOutlineTree(story.id, PROJECT_ID);
      expect(outline.acts).toHaveLength(1);
      expect(outline.acts[0]!.sequences[0]!.scenes[0]!.beats).toHaveLength(1);
    });
  });
});

/**
 * Outline Transaction Tests (M06-09)
 *
 * Tests OutlineService reorder and move operations:
 * - Reorder: ACT, SEQUENCE, SCENE, BEAT (transactional, all-or-nothing)
 * - Move: Scene across sequences, Sequence across acts (same story constraint)
 * - Transaction rollback on validation failure
 * - Sort order normalization after move
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { OutlineService } from './outline-service';

const PROJECT_ID = 'proj-outline-test-001';

describe('Outline Transaction Tests', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let outlineService: OutlineService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Outline Test Project');
    storyService = new StoryService(db as any);
    outlineService = new OutlineService(db as any);
  });

  // ========================================================================
  // Helper: build a full hierarchy
  // ========================================================================

  function buildHierarchy() {
    const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Outline Story' });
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
    const seq1a = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act1.id,
      title: 'Seq 1A',
    });
    const seq1b = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act1.id,
      title: 'Seq 1B',
    });
    const seq2a = storyService.createSequence({
      projectId: PROJECT_ID,
      actId: act2.id,
      title: 'Seq 2A',
    });
    const scene1 = storyService.createScene({
      projectId: PROJECT_ID,
      sequenceId: seq1a.id,
      title: 'Scene 1',
    });
    const scene2 = storyService.createScene({
      projectId: PROJECT_ID,
      sequenceId: seq1a.id,
      title: 'Scene 2',
    });
    const scene3 = storyService.createScene({
      projectId: PROJECT_ID,
      sequenceId: seq1b.id,
      title: 'Scene 3',
    });
    const beat1 = storyService.createBeat({
      projectId: PROJECT_ID,
      sceneId: scene1.id,
      beatType: 'ACTION',
      content: 'Beat 1',
    });
    const beat2 = storyService.createBeat({
      projectId: PROJECT_ID,
      sceneId: scene1.id,
      beatType: 'DIALOGUE',
      content: 'Beat 2',
    });

    return { story, act1, act2, seq1a, seq1b, seq2a, scene1, scene2, scene3, beat1, beat2 };
  }

  // ========================================================================
  // Outline Tree Generation
  // ========================================================================

  describe('generateOutlineTree', () => {
    it('should generate hierarchical outline tree', () => {
      const { story, act1, seq1a, scene1 } = buildHierarchy();
      const tree = outlineService.generateOutlineTree(story.id, PROJECT_ID);

      expect(tree.storyId).toBe(story.id);
      expect(tree.storyTitle).toBe('Outline Story');
      expect(tree.acts).toHaveLength(2);
      expect(tree.acts[0]!.id).toBe(act1.id);
      expect(tree.acts[0]!.sequences).toHaveLength(2);
      expect(tree.acts[0]!.sequences[0]!.id).toBe(seq1a.id);
      expect(tree.acts[0]!.sequences[0]!.scenes).toHaveLength(2);
      expect(tree.acts[0]!.sequences[0]!.scenes[0]!.id).toBe(scene1.id);
      expect(tree.acts[0]!.sequences[0]!.scenes[0]!.beats).toHaveLength(2);
    });

    it('should return empty acts for story with no children', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Story' });
      const tree = outlineService.generateOutlineTree(story.id, PROJECT_ID);

      expect(tree.acts).toHaveLength(0);
    });
  });

  // ========================================================================
  // Reorder: ACT
  // ========================================================================

  describe('reorder acts', () => {
    it('should reorder acts by new ID order', () => {
      const { story, act1, act2 } = buildHierarchy();

      // Reverse the order: act2 first, act1 second
      outlineService.reorder({
        projectId: PROJECT_ID,
        entityType: 'ACT' as any,
        ids: [act2.id, act1.id],
      });

      const acts = storyService.listActs(story.id).records;
      expect(acts[0]!.id).toBe(act2.id);
      expect(acts[0]!.sortOrder).toBe(0);
      expect(acts[1]!.id).toBe(act1.id);
      expect(acts[1]!.sortOrder).toBe(1);
    });

    it('should be transactional — no partial update on failure', () => {
      const { story, act1, act2 } = buildHierarchy();

      // Try to reorder with a non-existent act ID
      expect(() => {
        outlineService.reorder({
          projectId: PROJECT_ID,
          entityType: 'ACT' as any,
          ids: [act2.id, 'non-existent-act'],
        });
      }).toThrow();

      // Original order should be preserved
      const acts = storyService.listActs(story.id).records;
      expect(acts[0]!.id).toBe(act1.id);
      expect(acts[1]!.id).toBe(act2.id);
    });
  });

  // ========================================================================
  // Reorder: SEQUENCE
  // ========================================================================

  describe('reorder sequences', () => {
    it('should reorder sequences within the same act', () => {
      const { act1, seq1a, seq1b } = buildHierarchy();

      outlineService.reorder({
        projectId: PROJECT_ID,
        entityType: 'SEQUENCE',
        ids: [seq1b.id, seq1a.id],
      });

      const seqs = storyService.listSequences(act1.id).records;
      expect(seqs[0]!.id).toBe(seq1b.id);
      expect(seqs[1]!.id).toBe(seq1a.id);
    });
  });

  // ========================================================================
  // Reorder: SCENE
  // ========================================================================

  describe('reorder scenes', () => {
    it('should reorder scenes within the same sequence', () => {
      const { seq1a, scene1, scene2 } = buildHierarchy();

      outlineService.reorder({
        projectId: PROJECT_ID,
        entityType: 'SCENE',
        ids: [scene2.id, scene1.id],
      });

      const scenes = storyService.listScenes(seq1a.id).records;
      expect(scenes[0]!.id).toBe(scene2.id);
      expect(scenes[1]!.id).toBe(scene1.id);
    });
  });

  // ========================================================================
  // Reorder: BEAT
  // ========================================================================

  describe('reorder beats', () => {
    it('should reorder beats within the same scene', () => {
      const { scene1, beat1, beat2 } = buildHierarchy();

      outlineService.reorder({
        projectId: PROJECT_ID,
        entityType: 'BEAT' as any,
        ids: [beat2.id, beat1.id],
      });

      const beats = storyService.listBeats(scene1.id).records;
      expect(beats[0]!.id).toBe(beat2.id);
      expect(beats[1]!.id).toBe(beat1.id);
    });
  });

  // ========================================================================
  // Reorder: invalid entity type
  // ========================================================================

  describe('reorder invalid entity type', () => {
    it('should throw for invalid entity type', () => {
      expect(() => {
        outlineService.reorder({ projectId: PROJECT_ID, entityType: 'STORY' as any, ids: ['id1'] });
      }).toThrow();
    });
  });

  // ========================================================================
  // Move: Scene across sequences (same story)
  // ========================================================================

  describe('move scene across sequences', () => {
    it('should move scene to a different sequence in the same story', () => {
      const { seq1a, seq1b, scene1 } = buildHierarchy();

      // scene1 is in seq1a, move to seq1b
      outlineService.move({
        projectId: PROJECT_ID,
        entityType: 'SCENE',
        entityId: scene1.id,
        targetParentId: seq1b.id,
      });

      // scene1 should now be in seq1b
      const scenesInSeq1b = storyService.listScenes(seq1b.id).records;
      expect(scenesInSeq1b.some((s) => s.id === scene1.id)).toBe(true);

      // scene1 should no longer be in seq1a
      const scenesInSeq1a = storyService.listScenes(seq1a.id).records;
      expect(scenesInSeq1a.some((s) => s.id === scene1.id)).toBe(false);
    });

    it('should normalize sort orders after move', () => {
      const { seq1a, seq1b, scene1 } = buildHierarchy();

      // Move scene1 from seq1a (has scene1, scene2) to seq1b
      outlineService.move({
        projectId: PROJECT_ID,
        entityType: 'SCENE',
        entityId: scene1.id,
        targetParentId: seq1b.id,
      });

      // seq1a should have only scene2 with normalized sort_order
      const scenesInSeq1a = storyService.listScenes(seq1a.id).records;
      expect(scenesInSeq1a).toHaveLength(1);
      expect(scenesInSeq1a[0]!.sortOrder).toBe(0);

      // seq1b should have scene3 and scene1 with normalized sort_orders
      const scenesInSeq1b = storyService.listScenes(seq1b.id).records;
      expect(scenesInSeq1b).toHaveLength(2);
      expect(scenesInSeq1b.every((s) => s.sortOrder >= 0)).toBe(true);
    });

    it('should reject cross-story scene move', () => {
      // Create two stories with their own hierarchies
      const story1 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 1' });
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story1.id,
        title: 'Act 1',
      });
      const seq1 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Seq 1',
      });
      const scene1 = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq1.id,
        title: 'Scene 1',
      });

      const story2 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 2' });
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story2.id,
        title: 'Act 2',
      });
      const seq2 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act2.id,
        title: 'Seq 2',
      });

      // Try to move scene1 from story1 to seq2 in story2
      expect(() => {
        outlineService.move({
          projectId: PROJECT_ID,
          entityType: 'SCENE',
          entityId: scene1.id,
          targetParentId: seq2.id,
        });
      }).toThrow(/across stories/i);
    });
  });

  // ========================================================================
  // Move: Sequence across acts (same story)
  // ========================================================================

  describe('move sequence across acts', () => {
    it('should move sequence to a different act in the same story', () => {
      const { act1, act2, seq1a } = buildHierarchy();

      // seq1a is in act1, move to act2
      outlineService.move({
        projectId: PROJECT_ID,
        entityType: 'SEQUENCE',
        entityId: seq1a.id,
        targetParentId: act2.id,
      });

      // seq1a should now be in act2
      const seqsInAct2 = storyService.listSequences(act2.id).records;
      expect(seqsInAct2.some((s) => s.id === seq1a.id)).toBe(true);

      // seq1a should no longer be in act1
      const seqsInAct1 = storyService.listSequences(act1.id).records;
      expect(seqsInAct1.some((s) => s.id === seq1a.id)).toBe(false);
    });

    it('should reject cross-story sequence move', () => {
      const story1 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 1' });
      const act1 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story1.id,
        title: 'Act 1',
      });
      const seq1 = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act1.id,
        title: 'Seq 1',
      });

      const story2 = storyService.createStory({ projectId: PROJECT_ID, title: 'Story 2' });
      const act2 = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story2.id,
        title: 'Act 2',
      });

      expect(() => {
        outlineService.move({
          projectId: PROJECT_ID,
          entityType: 'SEQUENCE',
          entityId: seq1.id,
          targetParentId: act2.id,
        });
      }).toThrow(/across stories/i);
    });
  });

  // ========================================================================
  // Move: invalid entity type
  // ========================================================================

  describe('move invalid entity type', () => {
    it('should throw for ACT move (not supported)', () => {
      expect(() => {
        outlineService.move({
          projectId: PROJECT_ID,
          entityType: 'ACT' as any,
          entityId: 'some-id',
          targetParentId: 'some-parent',
        });
      }).toThrow();
    });

    it('should throw for BEAT move (not supported)', () => {
      expect(() => {
        outlineService.move({
          projectId: PROJECT_ID,
          entityType: 'BEAT' as any,
          entityId: 'some-id',
          targetParentId: 'some-parent',
        });
      }).toThrow();
    });
  });

  // ========================================================================
  // Transaction rollback
  // ========================================================================

  describe('transaction rollback on move failure', () => {
    it('should not partially move scene when target validation fails', () => {
      const { scene1 } = buildHierarchy();
      const originalSequenceId = scene1.sequenceId;

      // Try to move to non-existent sequence
      expect(() => {
        outlineService.move({
          projectId: PROJECT_ID,
          entityType: 'SCENE',
          entityId: scene1.id,
          targetParentId: 'non-existent-sequence',
        });
      }).toThrow();

      // Scene should still be in original sequence
      const scene = storyService.getScene(scene1.id, PROJECT_ID);
      expect(scene.sequenceId).toBe(originalSequenceId);
    });
  });
});

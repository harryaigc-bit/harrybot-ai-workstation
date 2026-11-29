/**
 * Scene Navigator Service Tests (M07-12)
 *
 * Tests for:
 * - getNavigation: fused M06+M07 view with BOUND/STORY_ONLY/SCRIPT_UNBOUND/CONFLICT states
 * - getSceneNavigation: single scene navigation
 * - getBoundScenes / getUnboundScenes / getOrphanedScenes / getConflictingScenes
 * - Sort order: M06 scenes by sortOrder, SCRIPT_UNBOUND at end
 * - Count statistics
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertStoryRow,
  insertActRow,
  insertSequenceRow,
  insertSceneRow,
  insertScriptDocumentRow,
  insertScriptBlockRow,
} from './test-helpers/migration-setup';
import type { BetterSqlite3Database } from './test-helpers/sqlite-adapter';
import { SceneNavigatorService } from './scene-navigator-service';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-001';
const STORY_ID = 'story-001';
const ACT_ID = 'act-001';
const SEQ_ID = 'seq-001';
const SCENE_1 = 'scene-001';
const SCENE_2 = 'scene-002';
const SCENE_3 = 'scene-003';
const DOC_1 = 'doc-001';
const DOC_2 = 'doc-002';
const BLOCK_1 = 'block-001';
const BLOCK_2 = 'block-002';
const BLOCK_3 = 'block-003';
const BLOCK_4 = 'block-004';
const BLOCK_5 = 'block-005';
const BLOCK_ORPHAN = 'block-orphan';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let service: SceneNavigatorService;

/**
 * Standard test data:
 * - 3 scenes (scene-001, scene-002, scene-003) with sort_orders 0, 1, 2
 * - 1 document (doc-001) with 3 unbound blocks
 * - scene-001 bound to block-001, scene-002 bound to block-002
 * - block-003 unbound (STORY_ONLY for scene-003)
 */
function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertSceneRow(db, SCENE_3, PROJECT_ID, SEQ_ID, 'Scene 3');
  insertScriptDocumentRow(db, DOC_1, PROJECT_ID, STORY_ID);
  // Bind block-001 → scene-001, block-002 → scene-002, block-003 unbound
  insertScriptBlockRow(db, BLOCK_1, DOC_1, 0, 'SCENE_HEADING', 'INT. OFFICE', SCENE_1);
  insertScriptBlockRow(db, BLOCK_2, DOC_1, 1, 'ACTION', 'Action line', SCENE_2);
  insertScriptBlockRow(db, BLOCK_3, DOC_1, 2, 'DIALOGUE', 'Hello!');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  service = new SceneNavigatorService(db as unknown as import('better-sqlite3').Database);
});

// ============================================================================
// Tests
// ============================================================================

describe('SceneNavigatorService', () => {
  // ==========================================================================
  // getNavigation
  // ==========================================================================

  describe('getNavigation', () => {
    it('should return all scenes with correct binding states', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.projectId).toBe(PROJECT_ID);
      expect(result.storyId).toBe(STORY_ID);
      expect(result.totalCount).toBe(3);

      // scene-001 → BOUND (block-001)
      // scene-002 → BOUND (block-002)
      // scene-003 → STORY_ONLY (no bound blocks)
      const states = result.items.map((i) => i.bindingState);
      expect(states).toContain('BOUND');
      expect(states).toContain('STORY_ONLY');
    });

    it('should count BOUND and STORY_ONLY correctly', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.boundCount).toBe(2);
      expect(result.storyOnlyCount).toBe(1);
      expect(result.scriptUnboundCount).toBe(0);
      expect(result.conflictCount).toBe(0);
    });

    it('should include bound blocks in BOUND items', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      const boundItem = result.items.find((i) => i.sceneId === SCENE_1);
      expect(boundItem).toBeDefined();
      expect(boundItem!.bindingState).toBe('BOUND');
      expect(boundItem!.boundBlocks.length).toBe(1);
      expect(boundItem!.boundBlocks[0]!.id).toBe(BLOCK_1);
      expect(boundItem!.documentIds).toContain(DOC_1);
    });

    it('should have empty boundBlocks for STORY_ONLY items', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      const storyOnlyItem = result.items.find((i) => i.sceneId === SCENE_3);
      expect(storyOnlyItem).toBeDefined();
      expect(storyOnlyItem!.bindingState).toBe('STORY_ONLY');
      expect(storyOnlyItem!.boundBlocks.length).toBe(0);
      expect(storyOnlyItem!.documentIds.length).toBe(0);
    });

    it('should include M06 hierarchy info (sequenceId, actId)', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      for (const item of result.items) {
        if (item.bindingState !== 'SCRIPT_UNBOUND') {
          expect(item.sequenceId).toBe(SEQ_ID);
          expect(item.actId).toBe(ACT_ID);
        }
      }
    });

    it('should sort M06 scenes by sortOrder', () => {
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      const m06Items = result.items.filter((i) => i.bindingState !== 'SCRIPT_UNBOUND');
      for (let i = 1; i < m06Items.length; i++) {
        expect(m06Items[i]!.sortOrder).toBeGreaterThanOrEqual(m06Items[i - 1]!.sortOrder);
      }
    });

    it('should return all STORY_ONLY when no blocks are bound', () => {
      // Remove all scene bindings
      db.prepare(`UPDATE t_script_block SET scene_id = NULL`).run();

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.totalCount).toBe(3);
      expect(result.boundCount).toBe(0);
      expect(result.storyOnlyCount).toBe(3);
      expect(result.scriptUnboundCount).toBe(0);
    });

    it('should detect SCRIPT_UNBOUND for blocks bound to non-existent scenes', () => {
      // Add a block bound to a scene that doesn't exist in M06
      insertScriptBlockRow(
        db,
        BLOCK_ORPHAN,
        DOC_1,
        3,
        'ACTION',
        'Orphan block',
        'nonexistent-scene',
      );

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.scriptUnboundCount).toBe(1);
      expect(result.totalCount).toBe(4); // 3 M06 + 1 SCRIPT_UNBOUND

      const orphanItem = result.items.find((i) => i.bindingState === 'SCRIPT_UNBOUND');
      expect(orphanItem).toBeDefined();
      expect(orphanItem!.sceneId).toBe('nonexistent-scene');
      expect(orphanItem!.sceneTitle).toBeNull();
      expect(orphanItem!.sequenceId).toBeNull();
      expect(orphanItem!.actId).toBeNull();
      expect(orphanItem!.sortOrder).toBe(-1);
    });

    it('should sort SCRIPT_UNBOUND items at the end', () => {
      insertScriptBlockRow(
        db,
        BLOCK_ORPHAN,
        DOC_1,
        3,
        'ACTION',
        'Orphan block',
        'nonexistent-scene',
      );

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      // Last item should be SCRIPT_UNBOUND
      const lastItem = result.items[result.items.length - 1];
      expect(lastItem!.bindingState).toBe('SCRIPT_UNBOUND');

      // All non-SCRIPT_UNBOUND items should come before
      for (let i = 0; i < result.items.length - 1; i++) {
        expect(result.items[i]!.bindingState).not.toBe('SCRIPT_UNBOUND');
      }
    });

    it('should detect CONFLICT when scene is bound to blocks in different documents', () => {
      // Create a second document and bind a block to scene-001
      insertScriptDocumentRow(db, DOC_2, PROJECT_ID, STORY_ID, 'Second Script', 'ALTERNATE_DRAFT');
      insertScriptBlockRow(db, BLOCK_4, DOC_2, 0, 'SCENE_HEADING', 'INT. OFFICE - NIGHT', SCENE_1);

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.conflictCount).toBe(1);

      const conflictItem = result.items.find((i) => i.sceneId === SCENE_1);
      expect(conflictItem).toBeDefined();
      expect(conflictItem!.bindingState).toBe('CONFLICT');
      expect(conflictItem!.boundBlocks.length).toBe(2);
      expect(conflictItem!.documentIds.length).toBe(2);
      expect(conflictItem!.documentIds).toContain(DOC_1);
      expect(conflictItem!.documentIds).toContain(DOC_2);
    });

    it('should NOT be CONFLICT when scene is bound to multiple blocks in same document', () => {
      // Bind block-003 to scene-001 as well (same document)
      db.prepare(`UPDATE t_script_block SET scene_id = ? WHERE id = ?`).run(SCENE_1, BLOCK_3);

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      // scene-001 should still be BOUND (not CONFLICT) since all blocks are in DOC_1
      const scene1Item = result.items.find((i) => i.sceneId === SCENE_1);
      expect(scene1Item).toBeDefined();
      expect(scene1Item!.bindingState).toBe('BOUND');
      expect(scene1Item!.boundBlocks.length).toBe(2); // block-001 + block-003
      expect(scene1Item!.documentIds.length).toBe(1); // only DOC_1
    });

    it('should detect SCRIPT_UNBOUND when scene is soft-deleted', () => {
      // Soft-delete scene-001
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      // scene-001 should now be SCRIPT_UNBOUND (block-001 still references it)
      expect(result.scriptUnboundCount).toBe(1);
      expect(result.boundCount).toBe(1); // only scene-002 still bound

      const orphanItem = result.items.find((i) => i.sceneId === SCENE_1);
      expect(orphanItem).toBeDefined();
      expect(orphanItem!.bindingState).toBe('SCRIPT_UNBOUND');
    });

    it('should return empty items for story with no scenes', () => {
      // Create a new story with no scenes
      const EMPTY_STORY = 'story-empty';
      insertStoryRow(db, EMPTY_STORY, PROJECT_ID, 'Empty Story');
      insertActRow(db, 'act-empty', PROJECT_ID, EMPTY_STORY);
      insertSequenceRow(db, 'seq-empty', PROJECT_ID, 'act-empty');

      const result = service.getNavigation(PROJECT_ID, EMPTY_STORY);

      expect(result.totalCount).toBe(0);
      expect(result.items.length).toBe(0);
    });

    it('should return empty items for story with no documents', () => {
      // Create a new story with scenes but no script documents
      const NEW_STORY = 'story-nodoc';
      const NEW_ACT = 'act-nodoc';
      const NEW_SEQ = 'seq-nodoc';
      const NEW_SCENE = 'scene-nodoc';
      insertStoryRow(db, NEW_STORY, PROJECT_ID, 'No Doc Story');
      insertActRow(db, NEW_ACT, PROJECT_ID, NEW_STORY);
      insertSequenceRow(db, NEW_SEQ, PROJECT_ID, NEW_ACT);
      insertSceneRow(db, NEW_SCENE, PROJECT_ID, NEW_SEQ, 'No Doc Scene');

      const result = service.getNavigation(PROJECT_ID, NEW_STORY);

      expect(result.totalCount).toBe(1);
      expect(result.storyOnlyCount).toBe(1);
    });

    it('should handle mixed states: BOUND + STORY_ONLY + SCRIPT_UNBOUND + CONFLICT', () => {
      // Setup CONFLICT for scene-001 (add block in DOC_2)
      insertScriptDocumentRow(db, DOC_2, PROJECT_ID, STORY_ID, 'Second Script', 'ALTERNATE_DRAFT');
      insertScriptBlockRow(db, BLOCK_4, DOC_2, 0, 'SCENE_HEADING', 'INT. OFFICE - NIGHT', SCENE_1);

      // Setup SCRIPT_UNBOUND (block bound to nonexistent scene)
      insertScriptBlockRow(db, BLOCK_ORPHAN, DOC_1, 3, 'ACTION', 'Orphan', 'ghost-scene');

      // scene-001 → CONFLICT, scene-002 → BOUND, scene-003 → STORY_ONLY, ghost-scene → SCRIPT_UNBOUND
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.totalCount).toBe(4);
      expect(result.conflictCount).toBe(1);
      expect(result.boundCount).toBe(1);
      expect(result.storyOnlyCount).toBe(1);
      expect(result.scriptUnboundCount).toBe(1);
    });
  });

  // ==========================================================================
  // getSceneNavigation
  // ==========================================================================

  describe('getSceneNavigation', () => {
    it('should return BOUND item for a bound scene', () => {
      const item = service.getSceneNavigation(SCENE_1, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.sceneId).toBe(SCENE_1);
      expect(item!.bindingState).toBe('BOUND');
      expect(item!.boundBlocks.length).toBe(1);
      expect(item!.boundBlocks[0]!.id).toBe(BLOCK_1);
    });

    it('should return STORY_ONLY item for an unbound scene', () => {
      const item = service.getSceneNavigation(SCENE_3, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.sceneId).toBe(SCENE_3);
      expect(item!.bindingState).toBe('STORY_ONLY');
      expect(item!.boundBlocks.length).toBe(0);
    });

    it('should return SCRIPT_UNBOUND for blocks referencing a non-existent scene', () => {
      insertScriptBlockRow(db, BLOCK_ORPHAN, DOC_1, 3, 'ACTION', 'Orphan', 'ghost-scene');

      const item = service.getSceneNavigation('ghost-scene', PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.sceneId).toBe('ghost-scene');
      expect(item!.bindingState).toBe('SCRIPT_UNBOUND');
      expect(item!.sceneTitle).toBeNull();
      expect(item!.sortOrder).toBe(-1);
    });

    it('should return null for a scene with no M06 record and no bound blocks', () => {
      const item = service.getSceneNavigation('totally-unknown-scene', PROJECT_ID);

      expect(item).toBeNull();
    });

    it('should detect CONFLICT for a scene bound to blocks in different documents', () => {
      insertScriptDocumentRow(db, DOC_2, PROJECT_ID, STORY_ID, 'Second Script', 'ALTERNATE_DRAFT');
      insertScriptBlockRow(db, BLOCK_4, DOC_2, 0, 'SCENE_HEADING', 'INT. OFFICE - NIGHT', SCENE_1);

      const item = service.getSceneNavigation(SCENE_1, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.bindingState).toBe('CONFLICT');
      expect(item!.boundBlocks.length).toBe(2);
      expect(item!.documentIds.length).toBe(2);
    });

    it('should include M06 hierarchy info', () => {
      const item = service.getSceneNavigation(SCENE_1, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.sequenceId).toBe(SEQ_ID);
      expect(item!.actId).toBe(ACT_ID);
      expect(item!.sceneTitle).toBe('Scene 1');
    });

    it('should return SCRIPT_UNBOUND for soft-deleted scene with bound blocks', () => {
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const item = service.getSceneNavigation(SCENE_1, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.bindingState).toBe('SCRIPT_UNBOUND');
      expect(item!.sceneTitle).toBeNull();
    });
  });

  // ==========================================================================
  // Convenience filter methods
  // ==========================================================================

  describe('getBoundScenes', () => {
    it('should return only BOUND scenes', () => {
      const items = service.getBoundScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(2);
      expect(items.every((i) => i.bindingState === 'BOUND')).toBe(true);
    });

    it('should return empty array when no scenes are bound', () => {
      db.prepare(`UPDATE t_script_block SET scene_id = NULL`).run();

      const items = service.getBoundScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(0);
    });
  });

  describe('getUnboundScenes', () => {
    it('should return only STORY_ONLY scenes', () => {
      const items = service.getUnboundScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(1);
      expect(items[0]!.sceneId).toBe(SCENE_3);
      expect(items[0]!.bindingState).toBe('STORY_ONLY');
    });

    it('should return all scenes when none are bound', () => {
      db.prepare(`UPDATE t_script_block SET scene_id = NULL`).run();

      const items = service.getUnboundScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(3);
      expect(items.every((i) => i.bindingState === 'STORY_ONLY')).toBe(true);
    });
  });

  describe('getOrphanedScenes', () => {
    it('should return empty when all bound scenes exist in M06', () => {
      const items = service.getOrphanedScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(0);
    });

    it('should return SCRIPT_UNBOUND items for orphaned bindings', () => {
      insertScriptBlockRow(db, BLOCK_ORPHAN, DOC_1, 3, 'ACTION', 'Orphan', 'ghost-scene');

      const items = service.getOrphanedScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(1);
      expect(items[0]!.bindingState).toBe('SCRIPT_UNBOUND');
      expect(items[0]!.sceneId).toBe('ghost-scene');
    });

    it('should detect orphaned bindings from soft-deleted scenes', () => {
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const items = service.getOrphanedScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(1);
      expect(items[0]!.sceneId).toBe(SCENE_1);
      expect(items[0]!.bindingState).toBe('SCRIPT_UNBOUND');
    });
  });

  describe('getConflictingScenes', () => {
    it('should return empty when no conflicts exist', () => {
      const items = service.getConflictingScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(0);
    });

    it('should return CONFLICT items when scene is bound to multiple documents', () => {
      insertScriptDocumentRow(db, DOC_2, PROJECT_ID, STORY_ID, 'Second Script', 'ALTERNATE_DRAFT');
      insertScriptBlockRow(db, BLOCK_4, DOC_2, 0, 'SCENE_HEADING', 'INT. OFFICE - NIGHT', SCENE_1);

      const items = service.getConflictingScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(1);
      expect(items[0]!.sceneId).toBe(SCENE_1);
      expect(items[0]!.bindingState).toBe('CONFLICT');
      expect(items[0]!.documentIds.length).toBe(2);
    });

    it('should NOT conflict when multiple blocks in same document bind to same scene', () => {
      // Bind block-003 to scene-001 as well (same document DOC_1)
      db.prepare(`UPDATE t_script_block SET scene_id = ? WHERE id = ?`).run(SCENE_1, BLOCK_3);

      const items = service.getConflictingScenes(PROJECT_ID, STORY_ID);

      expect(items.length).toBe(0);
    });
  });

  // ==========================================================================
  // Edge cases
  // ==========================================================================

  describe('edge cases', () => {
    it('should handle scene with sortOrder correctly', () => {
      // Set different sort orders
      db.prepare(`UPDATE t_story_scene SET sort_order = 10 WHERE id = ?`).run(SCENE_1);
      db.prepare(`UPDATE t_story_scene SET sort_order = 5 WHERE id = ?`).run(SCENE_2);
      db.prepare(`UPDATE t_story_scene SET sort_order = 15 WHERE id = ?`).run(SCENE_3);

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      const m06Items = result.items.filter((i) => i.bindingState !== 'SCRIPT_UNBOUND');
      expect(m06Items[0]!.sceneId).toBe(SCENE_2); // sortOrder 5
      expect(m06Items[1]!.sceneId).toBe(SCENE_1); // sortOrder 10
      expect(m06Items[2]!.sceneId).toBe(SCENE_3); // sortOrder 15
    });

    it('should handle multiple SCRIPT_UNBOUND items sorted at end', () => {
      insertScriptBlockRow(db, BLOCK_4, DOC_1, 3, 'ACTION', 'Orphan 1', 'ghost-1');
      insertScriptBlockRow(db, BLOCK_5, DOC_1, 4, 'ACTION', 'Orphan 2', 'ghost-2');

      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      expect(result.scriptUnboundCount).toBe(2);
      const orphanItems = result.items.filter((i) => i.bindingState === 'SCRIPT_UNBOUND');
      expect(orphanItems.length).toBe(2);

      // All orphans should be at the end
      const firstOrphanIndex = result.items.findIndex((i) => i.bindingState === 'SCRIPT_UNBOUND');
      for (let i = 0; i < firstOrphanIndex; i++) {
        expect(result.items[i]!.bindingState).not.toBe('SCRIPT_UNBOUND');
      }
    });

    it('should handle scene title being null', () => {
      // Update scene-003 title to null
      db.prepare(`UPDATE t_story_scene SET title = NULL WHERE id = ?`).run(SCENE_3);

      const item = service.getSceneNavigation(SCENE_3, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.sceneTitle).toBeNull();
    });

    it('should return correct documentIds for BOUND scene', () => {
      const item = service.getSceneNavigation(SCENE_1, PROJECT_ID);

      expect(item).not.toBeNull();
      expect(item!.documentIds).toEqual([DOC_1]);
    });

    it('should handle blocks with null sceneId (unbound blocks)', () => {
      // block-003 has no sceneId — should not appear in navigation
      const result = service.getNavigation(PROJECT_ID, STORY_ID);

      // block-003 is unbound, so it should not create any navigation item
      const allBlocks = result.items.flatMap((i) => i.boundBlocks);
      const block3InNav = allBlocks.find((b) => b.id === BLOCK_3);
      expect(block3InNav).toBeUndefined();
    });
  });
});

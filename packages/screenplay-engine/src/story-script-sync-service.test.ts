/**
 * Story-Script Sync Service Tests (M07-11)
 *
 * Tests for:
 * - evaluateSync: detect BIND, NOOP, CONFLICT actions
 * - applySync: execute CONFLICT/UNBIND (unbind blocks), skip BIND/NOOP
 * - sync: one-shot evaluate + apply
 * - getUnboundScenes: scenes in M06 with no bound blocks
 * - getOrphanedBindings: blocks bound to deleted/nonexistent scenes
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
import { StoryScriptSyncService } from './story-script-sync-service';
import { SceneBindingService } from './scene-binding-service';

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
const DOC_ID = 'doc-001';
const BLOCK_1 = 'block-001';
const BLOCK_2 = 'block-002';
const BLOCK_3 = 'block-003';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let syncService: StoryScriptSyncService;
let bindingService: SceneBindingService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertSceneRow(db, SCENE_3, PROJECT_ID, SEQ_ID, 'Scene 3');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
  insertScriptBlockRow(db, BLOCK_1, DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE');
  insertScriptBlockRow(db, BLOCK_2, DOC_ID, 1, 'ACTION', 'Action line');
  insertScriptBlockRow(db, BLOCK_3, DOC_ID, 2, 'DIALOGUE', 'Hello!');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  const dbAsBetter = db as unknown as import('better-sqlite3').Database;
  syncService = new StoryScriptSyncService(dbAsBetter);
  bindingService = new SceneBindingService(dbAsBetter);
});

// ============================================================================
// Tests
// ============================================================================

describe('StoryScriptSyncService', () => {
  describe('evaluateSync', () => {
    it('should return BIND actions for scenes with no bound blocks', () => {
      // All 3 scenes have no bound blocks
      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);

      const bindActions = evaluation.actions.filter((a) => a.type === 'BIND');
      expect(bindActions.length).toBe(3); // 3 unbound scenes
      expect(evaluation.totalScenes).toBe(3);
      expect(evaluation.totalBindings).toBe(0);
    });

    it('should return NOOP actions for properly bound scenes', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const noopActions = evaluation.actions.filter((a) => a.type === 'NOOP');
      expect(noopActions.length).toBe(1);
      expect(noopActions[0]!.sceneId).toBe(SCENE_1);
    });

    it('should return CONFLICT actions for blocks bound to deleted scenes', () => {
      // Bind a block to a scene, then "delete" the scene
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      // Soft-delete the scene
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const conflictActions = evaluation.actions.filter((a) => a.type === 'CONFLICT');
      expect(conflictActions.length).toBe(1);
      expect(conflictActions[0]!.sceneId).toBe(SCENE_1);
      expect(conflictActions[0]!.blockId).toBe(BLOCK_1);
    });

    it('should count total scenes and bindings correctly', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      bindingService.bind(BLOCK_2, SCENE_2, PROJECT_ID);

      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      expect(evaluation.totalScenes).toBe(3);
      expect(evaluation.totalBindings).toBe(2);
    });
  });

  describe('applySync', () => {
    it('should skip BIND actions (informational only)', () => {
      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const result = syncService.applySync(evaluation);

      expect(result.skipped).toBeGreaterThan(0);
      expect(result.applied).toBe(0);
    });

    it('should skip NOOP actions', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const result = syncService.applySync(evaluation);

      // NOOP actions should be skipped
      const noopDetails = result.details.filter((d) => d.action.type === 'NOOP');
      noopDetails.forEach((d) => {
        expect(d.message).toContain('No action needed');
      });
    });

    it('should unbind blocks from deleted scenes (CONFLICT)', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      // Soft-delete the scene
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const evaluation = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const result = syncService.applySync(evaluation);

      expect(result.applied).toBe(1);

      // Verify the block is now unbound
      const blocks = bindingService.getBlocksForScene(SCENE_1, PROJECT_ID);
      expect(blocks).toHaveLength(0);
    });

    it('should be idempotent — applying twice gives same result', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const evaluation1 = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      syncService.applySync(evaluation1);

      // Second application — no more conflicts
      const evaluation2 = syncService.evaluateSync(PROJECT_ID, STORY_ID);
      const result2 = syncService.applySync(evaluation2);

      expect(result2.applied).toBe(0);
    });
  });

  describe('sync', () => {
    it('should evaluate and apply in one call', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const result = syncService.sync(PROJECT_ID, STORY_ID);
      expect(result.applied).toBe(1);
    });
  });

  describe('getUnboundScenes', () => {
    it('should return all scenes when none are bound', () => {
      const unbound = syncService.getUnboundScenes(PROJECT_ID, STORY_ID);
      expect(unbound).toHaveLength(3);
    });

    it('should exclude bound scenes', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const unbound = syncService.getUnboundScenes(PROJECT_ID, STORY_ID);
      expect(unbound).toHaveLength(2);
      expect(unbound.every((s) => s.id !== SCENE_1)).toBe(true);
    });

    it('should return empty when all scenes are bound', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      bindingService.bind(BLOCK_2, SCENE_2, PROJECT_ID);
      bindingService.bind(BLOCK_3, SCENE_3, PROJECT_ID);

      const unbound = syncService.getUnboundScenes(PROJECT_ID, STORY_ID);
      expect(unbound).toHaveLength(0);
    });
  });

  describe('getOrphanedBindings', () => {
    it('should return empty when no orphaned bindings', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const orphaned = syncService.getOrphanedBindings(PROJECT_ID, STORY_ID);
      expect(orphaned).toHaveLength(0);
    });

    it('should return blocks bound to deleted scenes', () => {
      bindingService.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      // Soft-delete the scene
      db.prepare(`UPDATE t_story_scene SET deleted_at = datetime('now') WHERE id = ?`).run(SCENE_1);

      const orphaned = syncService.getOrphanedBindings(PROJECT_ID, STORY_ID);
      expect(orphaned).toHaveLength(1);
      expect(orphaned[0]!.id).toBe(BLOCK_1);
    });
  });
});

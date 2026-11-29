/**
 * Scene Binding Service Tests (M07-10)
 *
 * Tests for:
 * - bind: bind a block to a scene
 * - bind: idempotent (same scene → no-op)
 * - bind: block already bound to different scene → error
 * - bind: block not in project → error
 * - bind: scene not in project → error
 * - rebind: rebind block to new scene
 * - rebind: idempotent (same scene → no-op)
 * - unbind: unbind a bound block
 * - unbind: idempotent (already unbound → no-op)
 * - getBlocksForScene
 * - getSceneBindingSummary
 * - isSceneBound
 * - getBoundBlocksInDocument / getUnboundBlocksInDocument
 * - clearBindingsForScene / clearBindingsForDocument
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
import { SceneBindingService } from './scene-binding-service';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-001';
const STORY_ID = 'story-001';
const ACT_ID = 'act-001';
const SEQ_ID = 'seq-001';
const SCENE_1 = 'scene-001';
const SCENE_2 = 'scene-002';
const DOC_ID = 'doc-001';
const BLOCK_1 = 'block-001';
const BLOCK_2 = 'block-002';
const BLOCK_3 = 'block-003';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let service: SceneBindingService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
  insertScriptBlockRow(db, BLOCK_1, DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY');
  insertScriptBlockRow(db, BLOCK_2, DOC_ID, 1, 'ACTION', 'John walks in.');
  insertScriptBlockRow(db, BLOCK_3, DOC_ID, 2, 'DIALOGUE', 'Hello!');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  service = new SceneBindingService(db as unknown as import('better-sqlite3').Database);
});

// ============================================================================
// Tests
// ============================================================================

describe('SceneBindingService', () => {
  describe('bind', () => {
    it('should bind an unbound block to a scene', () => {
      const result = service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      expect(result.block.sceneId).toBe(SCENE_1);
      expect(result.previousSceneId).toBeNull();
    });

    it('should be idempotent when binding to the same scene', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      const result = service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      expect(result.block.sceneId).toBe(SCENE_1);
      expect(result.previousSceneId).toBeNull();
    });

    it('should throw when binding a block already bound to a different scene', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      expect(() => service.bind(BLOCK_1, SCENE_2, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should throw SCRIPT_SCENE_ALREADY_BOUND error code', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      try {
        service.bind(BLOCK_1, SCENE_2, PROJECT_ID);
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(SCRIPT_ERROR_CODES.SCRIPT_SCENE_ALREADY_BOUND);
      }
    });

    it('should throw when block does not exist in project', () => {
      expect(() => service.bind('nonexistent-block', SCENE_1, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should throw when scene does not exist in project', () => {
      expect(() => service.bind(BLOCK_1, 'nonexistent-scene', PROJECT_ID)).toThrow(HairuiboError);
    });
  });

  describe('rebind', () => {
    it('should rebind a block from one scene to another', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      const result = service.rebind(BLOCK_1, SCENE_2, PROJECT_ID);

      expect(result.block.sceneId).toBe(SCENE_2);
      expect(result.previousSceneId).toBe(SCENE_1);
    });

    it('should be idempotent when rebinding to the same scene', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      const result = service.rebind(BLOCK_1, SCENE_1, PROJECT_ID);

      expect(result.block.sceneId).toBe(SCENE_1);
      expect(result.previousSceneId).toBeNull();
    });

    it('should allow rebinding an unbound block', () => {
      const result = service.rebind(BLOCK_1, SCENE_1, PROJECT_ID);

      expect(result.block.sceneId).toBe(SCENE_1);
      expect(result.previousSceneId).toBeNull();
    });
  });

  describe('unbind', () => {
    it('should unbind a bound block', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      const result = service.unbind(BLOCK_1, PROJECT_ID);

      expect(result.block.sceneId).toBeNull();
      expect(result.unboundSceneId).toBe(SCENE_1);
    });

    it('should be idempotent when unbinding an already unbound block', () => {
      const result = service.unbind(BLOCK_1, PROJECT_ID);

      expect(result.block.sceneId).toBeNull();
      expect(result.unboundSceneId).toBeNull();
    });
  });

  describe('getBlocksForScene', () => {
    it('should return empty array when no blocks bound to scene', () => {
      const blocks = service.getBlocksForScene(SCENE_1, PROJECT_ID);
      expect(blocks).toHaveLength(0);
    });

    it('should return all blocks bound to a scene', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      service.bind(BLOCK_3, SCENE_1, PROJECT_ID);

      const blocks = service.getBlocksForScene(SCENE_1, PROJECT_ID);
      expect(blocks).toHaveLength(2);
    });
  });

  describe('getSceneBindingSummary', () => {
    it('should return summary with bound blocks', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const summary = service.getSceneBindingSummary(SCENE_1, PROJECT_ID);
      expect(summary.sceneId).toBe(SCENE_1);
      expect(summary.blocks).toHaveLength(1);
    });

    it('should throw when scene not found', () => {
      expect(() => service.getSceneBindingSummary('nonexistent', PROJECT_ID)).toThrow(
        HairuiboError,
      );
    });
  });

  describe('isSceneBound', () => {
    it('should return false when no blocks bound', () => {
      expect(service.isSceneBound(SCENE_1, PROJECT_ID)).toBe(false);
    });

    it('should return true when blocks are bound', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      expect(service.isSceneBound(SCENE_1, PROJECT_ID)).toBe(true);
    });
  });

  describe('getBoundBlocksInDocument / getUnboundBlocksInDocument', () => {
    it('should return bound blocks only', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const bound = service.getBoundBlocksInDocument(DOC_ID);
      expect(bound).toHaveLength(1);
      expect(bound[0]!.id).toBe(BLOCK_1);
    });

    it('should return unbound blocks only', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const unbound = service.getUnboundBlocksInDocument(DOC_ID);
      expect(unbound).toHaveLength(2);
    });
  });

  describe('clearBindingsForScene', () => {
    it('should clear all bindings for a scene', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      service.bind(BLOCK_3, SCENE_1, PROJECT_ID);

      const count = service.clearBindingsForScene(SCENE_1, PROJECT_ID);
      expect(count).toBe(2);
      expect(service.isSceneBound(SCENE_1, PROJECT_ID)).toBe(false);
    });
  });

  describe('clearBindingsForDocument', () => {
    it('should clear all bindings in a document', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);
      service.bind(BLOCK_3, SCENE_2, PROJECT_ID);

      const count = service.clearBindingsForDocument(DOC_ID);
      expect(count).toBe(2);

      const bound = service.getBoundBlocksInDocument(DOC_ID);
      expect(bound).toHaveLength(0);
    });

    it('should only count blocks that were actually bound', () => {
      service.bind(BLOCK_1, SCENE_1, PROJECT_ID);

      const count = service.clearBindingsForDocument(DOC_ID);
      expect(count).toBe(1);
    });
  });
});

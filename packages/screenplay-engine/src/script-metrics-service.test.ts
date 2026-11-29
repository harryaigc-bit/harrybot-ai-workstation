/**
 * Script Metrics Service Tests (M07-15)
 *
 * Tests for:
 * - getMetrics: total word count
 * - getMetrics: dialogue and action word counts
 * - getMetrics: dialogue and action ratios
 * - getMetrics: current scene word count
 * - getMetrics: page estimate and estimated duration
 * - getMetrics: character dialogue counts
 * - getMetrics: empty document
 * - getSceneMetrics: per-scene metrics
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertStoryRow,
  insertActRow,
  insertSequenceRow,
  insertSceneRow,
  insertScriptDocumentRow,
} from './test-helpers/migration-setup';
import type { BetterSqlite3Database } from './test-helpers/sqlite-adapter';
import { ScriptMetricsService } from './script-metrics-service';
import { ScriptBlockRepository } from './script-block-repository';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-metrics-001';
const STORY_ID = 'story-metrics-001';
const ACT_ID = 'act-metrics-001';
const SEQ_ID = 'seq-metrics-001';
const SCENE_1 = 'scene-metrics-001';
const SCENE_2 = 'scene-metrics-002';
const DOC_ID = 'doc-metrics-001';
const CHAR_ID_1 = 'char-metrics-001';
const CHAR_ID_2 = 'char-metrics-002';

// ============================================================================
// Mock Logger
// ============================================================================

function createMockLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
}

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let service: ScriptMetricsService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
}

/**
 * Helper to insert a block with optional attrs_json.
 */
function insertBlockWithAttrs(
  blockId: string,
  documentId: string,
  index: number,
  type: string,
  text: string,
  sceneId?: string,
  attrsJson?: string,
): void {
  db.prepare(
    `INSERT INTO t_script_block (id, document_id, scene_id, \`index\`, type, text, attrs_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(blockId, documentId, sceneId ?? null, index, type, text, attrsJson ?? null);
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  const blockRepo = new ScriptBlockRepository(db as unknown as import('better-sqlite3').Database);
  service = new ScriptMetricsService(
    blockRepo,
    createMockLogger() as unknown as import('@hairuibo/logger').ILogger,
  );
});

// ============================================================================
// Tests
// ============================================================================

describe('ScriptMetricsService', () => {
  describe('getMetrics', () => {
    it('should compute total word count across all blocks', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
      insertBlockWithAttrs(
        'b2',
        DOC_ID,
        1,
        'ACTION',
        'John walks into the office slowly.',
        SCENE_1,
      );
      insertBlockWithAttrs(
        'b3',
        DOC_ID,
        2,
        'CHARACTER',
        'JOHN',
        SCENE_1,
        JSON.stringify({ characterId: CHAR_ID_1 }),
      );
      insertBlockWithAttrs('b4', DOC_ID, 3, 'DIALOGUE', 'Hello there my friend!', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      // INT. OFFICE - DAY = 4, John walks into the office slowly. = 6, JOHN = 1, Hello there my friend! = 4
      expect(metrics.totalWordCount).toBe(15);
    });

    it('should compute dialogue word count', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', 'Some action text here', SCENE_1);
      insertBlockWithAttrs('b2', DOC_ID, 1, 'DIALOGUE', 'Hello there my friend!', SCENE_1);
      insertBlockWithAttrs('b3', DOC_ID, 2, 'DIALOGUE', 'How are you doing today?', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      // Hello there my friend! = 4, How are you doing today? = 5
      expect(metrics.dialogueWordCount).toBe(9);
    });

    it('should compute action word count', async () => {
      insertBlockWithAttrs(
        'b1',
        DOC_ID,
        0,
        'ACTION',
        'John walks into the office slowly.',
        SCENE_1,
      );
      insertBlockWithAttrs('b2', DOC_ID, 1, 'DIALOGUE', 'Hello there!', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      // John walks into the office slowly. = 6
      expect(metrics.actionWordCount).toBe(6);
    });

    it('should compute dialogue and action ratios', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', 'One two three four five', SCENE_1); // 5 words
      insertBlockWithAttrs('b2', DOC_ID, 1, 'DIALOGUE', 'Six seven eight nine ten', SCENE_1); // 5 words

      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.totalWordCount).toBe(10);
      expect(metrics.dialogueRatio).toBeCloseTo(0.5);
      expect(metrics.actionRatio).toBeCloseTo(0.5);
    });

    it('should compute current scene word count', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
      insertBlockWithAttrs('b2', DOC_ID, 1, 'ACTION', 'Office action text', SCENE_1);
      insertBlockWithAttrs('b3', DOC_ID, 2, 'SCENE_HEADING', 'EXT. PARK - NIGHT', SCENE_2);
      insertBlockWithAttrs('b4', DOC_ID, 3, 'ACTION', 'Park action text here', SCENE_2);

      const metrics = await service.getMetrics(DOC_ID, SCENE_1);

      // INT. OFFICE - DAY = 4, Office action text = 3
      expect(metrics.currentSceneWordCount).toBe(7);
    });

    it('should return 0 for currentSceneWordCount when no sceneId provided', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', 'Some text', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.currentSceneWordCount).toBe(0);
    });

    it('should compute page estimate based on 250 words per page', async () => {
      // Create 250 words of text
      const words = Array(250).fill('word').join(' ');
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', words, SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.pageEstimate).toBeCloseTo(1.0);
    });

    it('should compute estimated duration as pageEstimate * 1 minute', async () => {
      const words = Array(500).fill('word').join(' ');
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', words, SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.pageEstimate).toBeCloseTo(2.0);
      expect(metrics.estimatedDuration).toBeCloseTo(2.0);
    });

    it('should compute character dialogue counts', async () => {
      insertBlockWithAttrs(
        'b1',
        DOC_ID,
        0,
        'CHARACTER',
        'JOHN',
        SCENE_1,
        JSON.stringify({ characterId: CHAR_ID_1 }),
      );
      insertBlockWithAttrs('b2', DOC_ID, 1, 'DIALOGUE', 'Hello there!', SCENE_1);
      insertBlockWithAttrs(
        'b3',
        DOC_ID,
        2,
        'CHARACTER',
        'MARY',
        SCENE_1,
        JSON.stringify({ characterId: CHAR_ID_2 }),
      );
      insertBlockWithAttrs('b4', DOC_ID, 3, 'DIALOGUE', 'Hi John! How are you?', SCENE_1);
      insertBlockWithAttrs(
        'b5',
        DOC_ID,
        4,
        'CHARACTER',
        'JOHN',
        SCENE_1,
        JSON.stringify({ characterId: CHAR_ID_1 }),
      );
      insertBlockWithAttrs('b6', DOC_ID, 5, 'DIALOGUE', 'I am fine thanks!', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      // CHAR_ID_1: "Hello there!" (2) + "I am fine thanks!" (4) = 6
      expect(metrics.characterDialogueCounts[CHAR_ID_1]).toBe(6);
      // CHAR_ID_2: "Hi John! How are you?" (5)
      expect(metrics.characterDialogueCounts[CHAR_ID_2]).toBe(5);
    });

    it('should handle CHARACTER blocks without attrs_json', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'CHARACTER', 'JOHN', SCENE_1); // no attrs_json
      insertBlockWithAttrs('b2', DOC_ID, 1, 'DIALOGUE', 'Hello there!', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      // No characterId → no character dialogue counts
      expect(Object.keys(metrics.characterDialogueCounts)).toHaveLength(0);
    });

    it('should handle empty document', async () => {
      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.totalWordCount).toBe(0);
      expect(metrics.dialogueWordCount).toBe(0);
      expect(metrics.actionWordCount).toBe(0);
      expect(metrics.dialogueRatio).toBe(0);
      expect(metrics.actionRatio).toBe(0);
      expect(metrics.pageEstimate).toBe(0);
      expect(metrics.estimatedDuration).toBe(0);
      expect(Object.keys(metrics.characterDialogueCounts)).toHaveLength(0);
    });

    it('should handle blocks with empty text', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'SCENE_HEADING', '', SCENE_1);
      insertBlockWithAttrs('b2', DOC_ID, 1, 'ACTION', '  ', SCENE_1);

      const metrics = await service.getMetrics(DOC_ID);

      expect(metrics.totalWordCount).toBe(0);
    });
  });

  describe('getSceneMetrics', () => {
    it('should compute metrics for a specific scene', async () => {
      insertBlockWithAttrs('b1', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
      insertBlockWithAttrs('b2', DOC_ID, 1, 'ACTION', 'John walks in.', SCENE_1);
      insertBlockWithAttrs(
        'b3',
        DOC_ID,
        2,
        'CHARACTER',
        'JOHN',
        SCENE_1,
        JSON.stringify({ characterId: CHAR_ID_1 }),
      );
      insertBlockWithAttrs('b4', DOC_ID, 3, 'DIALOGUE', 'Hello there!', SCENE_1);
      insertBlockWithAttrs('b5', DOC_ID, 4, 'SCENE_HEADING', 'EXT. PARK - NIGHT', SCENE_2);
      insertBlockWithAttrs('b6', DOC_ID, 5, 'ACTION', 'Mary sits on a bench.', SCENE_2);

      const sceneMetrics = await service.getSceneMetrics(DOC_ID, SCENE_1);

      // INT. OFFICE - DAY = 4, John walks in. = 3, JOHN = 1, Hello there! = 2
      expect(sceneMetrics.wordCount).toBe(10);
      expect(sceneMetrics.dialogueWordCount).toBe(2);
      expect(sceneMetrics.actionWordCount).toBe(3);
      expect(sceneMetrics.characterDialogueCounts[CHAR_ID_1]).toBe(2);
    });

    it('should return zero metrics for scene with no blocks', async () => {
      const sceneMetrics = await service.getSceneMetrics(DOC_ID, SCENE_1);

      expect(sceneMetrics.wordCount).toBe(0);
      expect(sceneMetrics.dialogueWordCount).toBe(0);
      expect(sceneMetrics.actionWordCount).toBe(0);
      expect(sceneMetrics.estimatedDuration).toBe(0);
    });

    it('should compute estimated duration for scene', async () => {
      const words = Array(250).fill('word').join(' ');
      insertBlockWithAttrs('b1', DOC_ID, 0, 'ACTION', words, SCENE_1);

      const sceneMetrics = await service.getSceneMetrics(DOC_ID, SCENE_1);

      expect(sceneMetrics.estimatedDuration).toBeCloseTo(1.0);
    });
  });
});

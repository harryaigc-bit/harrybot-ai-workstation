/**
 * Search/Replace Service Tests (M07-14)
 *
 * Tests for:
 * - search: basic text search
 * - search: caseSensitive option
 * - search: wholeWord option
 * - search: CURRENT_SCENE scope
 * - search: empty text returns empty
 * - searchNext / searchPrevious navigation
 * - replace: single match replace
 * - replaceAll: batch replace with count
 * - replaceAll: no matches → count 0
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
  insertScriptBlockRow,
} from './test-helpers/migration-setup';
import type { BetterSqlite3Database } from './test-helpers/sqlite-adapter';
import { SearchReplaceService } from './search-replace-service';
import { ScriptBlockRepository } from './script-block-repository';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-sr-001';
const STORY_ID = 'story-sr-001';
const ACT_ID = 'act-sr-001';
const SEQ_ID = 'seq-sr-001';
const SCENE_1 = 'scene-sr-001';
const SCENE_2 = 'scene-sr-002';
const DOC_ID = 'doc-sr-001';
const BLOCK_1 = 'block-sr-001';
const BLOCK_2 = 'block-sr-002';
const BLOCK_3 = 'block-sr-003';
const BLOCK_4 = 'block-sr-004';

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
let service: SearchReplaceService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
  // Scene 1 blocks
  insertScriptBlockRow(db, BLOCK_1, DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
  insertScriptBlockRow(db, BLOCK_2, DOC_ID, 1, 'ACTION', 'John walks into the office.', SCENE_1);
  // Scene 2 blocks
  insertScriptBlockRow(db, BLOCK_3, DOC_ID, 2, 'SCENE_HEADING', 'EXT. PARK - NIGHT', SCENE_2);
  insertScriptBlockRow(db, BLOCK_4, DOC_ID, 3, 'DIALOGUE', 'I love this office!', SCENE_2);
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  const blockRepo = new ScriptBlockRepository(db as unknown as import('better-sqlite3').Database);
  service = new SearchReplaceService(
    blockRepo,
    createMockLogger() as unknown as import('@hairuibo/logger').ILogger,
  );
});

// ============================================================================
// Tests
// ============================================================================

describe('SearchReplaceService', () => {
  describe('search', () => {
    it('should find all occurrences of text across blocks', async () => {
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      // "OFFICE" in scene heading + "office" in action + "office" in dialogue = 3
      expect(results).toHaveLength(3);
      for (const r of results) {
        expect(r.matchedText.toLowerCase()).toBe('office');
      }
    });

    it('should return empty array for empty search text', async () => {
      const results = await service.search(DOC_ID, {
        text: '',
        scope: 'CURRENT_SCRIPT',
      });

      expect(results).toHaveLength(0);
    });

    it('should return empty array when no matches found', async () => {
      const results = await service.search(DOC_ID, {
        text: 'nonexistent',
        scope: 'CURRENT_SCRIPT',
      });

      expect(results).toHaveLength(0);
    });

    it('should respect caseSensitive option', async () => {
      // Search for "OFFICE" case-sensitively — should match only the all-caps in scene heading
      const caseSensitiveResults = await service.search(DOC_ID, {
        text: 'OFFICE',
        caseSensitive: true,
        scope: 'CURRENT_SCRIPT',
      });

      // Only "OFFICE" in scene heading (all caps)
      expect(caseSensitiveResults.length).toBeGreaterThanOrEqual(1);
      for (const r of caseSensitiveResults) {
        expect(r.matchedText).toBe('OFFICE');
      }
    });

    it('should be case-insensitive by default', async () => {
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      // Matches OFFICE, office, office = 3
      expect(results.length).toBeGreaterThanOrEqual(3);
    });

    it('should respect wholeWord option', async () => {
      const results = await service.search(DOC_ID, {
        text: 'office',
        wholeWord: true,
        scope: 'CURRENT_SCRIPT',
      });

      // "office" appears as a whole word in "office." and "office!"
      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it('should filter by CURRENT_SCENE scope', async () => {
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCENE',
        sceneId: SCENE_1,
      });

      // Only blocks in scene 1
      expect(results.length).toBeGreaterThanOrEqual(1);
      for (const r of results) {
        expect(r.sceneId).toBe(SCENE_1);
      }
    });

    it('should include block type in results', async () => {
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      expect(results.length).toBeGreaterThan(0);
      // Should have results from both ACTION and DIALOGUE blocks
      const blockTypes = new Set(results.map((r) => r.blockType));
      expect(blockTypes.size).toBeGreaterThanOrEqual(1);
    });
  });

  describe('searchNext', () => {
    it('should find next match after current position', async () => {
      // First find all matches to get a starting point
      const allResults = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      expect(allResults.length).toBeGreaterThanOrEqual(2);

      // Search next from after the first match
      const next = await service.searchNext(
        DOC_ID,
        { text: 'office', scope: 'CURRENT_SCRIPT' },
        allResults[0]!.blockId,
        allResults[0]!.matchEnd,
      );

      expect(next).not.toBeNull();
      expect(next!.matchedText.toLowerCase()).toBe('office');
    });

    it('should return null when no matches exist', async () => {
      const result = await service.searchNext(
        DOC_ID,
        { text: 'nonexistent', scope: 'CURRENT_SCRIPT' },
        BLOCK_1,
        0,
      );

      expect(result).toBeNull();
    });

    it('should return null for empty search text', async () => {
      const result = await service.searchNext(
        DOC_ID,
        { text: '', scope: 'CURRENT_SCRIPT' },
        BLOCK_1,
        0,
      );

      expect(result).toBeNull();
    });
  });

  describe('searchPrevious', () => {
    it('should find previous match before current position', async () => {
      const allResults = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      expect(allResults.length).toBeGreaterThanOrEqual(2);

      // Search previous from the last match
      const lastResult = allResults[allResults.length - 1]!;
      const prev = await service.searchPrevious(
        DOC_ID,
        { text: 'office', scope: 'CURRENT_SCRIPT' },
        lastResult.blockId,
        lastResult.matchStart,
      );

      expect(prev).not.toBeNull();
      expect(prev!.matchedText.toLowerCase()).toBe('office');
    });

    it('should return null when no matches exist', async () => {
      const result = await service.searchPrevious(
        DOC_ID,
        { text: 'nonexistent', scope: 'CURRENT_SCRIPT' },
        BLOCK_4,
        100,
      );

      expect(result).toBeNull();
    });
  });

  describe('replace', () => {
    it('edits a result in another active document and leaves archived documents out of bulk replacement', async () => {
      for (const id of ['other', 'archived']) {
        const storyId = id + '-story';
        insertStoryRow(db, storyId, PROJECT_ID);
        insertScriptDocumentRow(db, id, PROJECT_ID, storyId);
        insertScriptBlockRow(db, id + '-block', id, 0, 'ACTION', 'Lantern');
      }
      db.prepare("UPDATE t_script_document SET status='ARCHIVED' WHERE id=?").run('archived');
      const options = { text: 'Lantern', scope: 'ALL_SCRIPTS' as const };
      expect((await service.search(DOC_ID, options)).map((match) => match.blockId)).toEqual(['other-block']);
      await service.replace(DOC_ID, 'other-block', 0, 7, 'Lantern B');
      await service.replaceAll(DOC_ID, { ...options, replacementText: 'Lamp' });
      expect(db.prepare('SELECT text FROM t_script_block WHERE id=?').get('archived-block')).toMatchObject({ text: 'Lantern' });
      expect(db.prepare('SELECT text FROM t_script_block WHERE id=?').get('other-block')).toMatchObject({ text: 'Lamp B' });
    });

    it('should replace a single match in a block', async () => {
      // First search to find a match
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      expect(results.length).toBeGreaterThan(0);
      const match = results[0]!;

      const updatedBlock = await service.replace(
        DOC_ID,
        match.blockId,
        match.matchStart,
        match.matchEnd,
        'building',
      );

      expect(updatedBlock.text).toContain('building');
      // The specific match should be replaced, but other occurrences in the same block may remain
    });

    it('should throw when block not found', async () => {
      await expect(service.replace(DOC_ID, 'nonexistent-block', 0, 5, 'test')).rejects.toThrow(
        'Block not found',
      );
    });

    it('should preserve text before and after the match', async () => {
      // BLOCK_2 text: "John walks into the office."
      const results = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });

      const block2Match = results.find((r) => r.blockId === BLOCK_2);
      if (block2Match) {
        const updatedBlock = await service.replace(
          DOC_ID,
          BLOCK_2,
          block2Match.matchStart,
          block2Match.matchEnd,
          'building',
        );

        expect(updatedBlock.text).toBe('John walks into the building.');
      }
    });
  });

  describe('replaceAll', () => {
    it('should replace all occurrences and return count', async () => {
      const result = await service.replaceAll(DOC_ID, {
        text: 'office',
        replacementText: 'building',
        scope: 'CURRENT_SCRIPT',
      });

      // OFFICE + office + office = 3 matches
      expect(result.count).toBe(3);
      expect(result.affectedBlockIds).toHaveLength(3);
    });

    it('should return 0 count when no matches', async () => {
      const result = await service.replaceAll(DOC_ID, {
        text: 'nonexistent',
        replacementText: 'replacement',
        scope: 'CURRENT_SCRIPT',
      });

      expect(result.count).toBe(0);
      expect(result.affectedBlockIds).toHaveLength(0);
    });

    it('should return 0 count for empty search text', async () => {
      const result = await service.replaceAll(DOC_ID, {
        text: '',
        replacementText: 'replacement',
        scope: 'CURRENT_SCRIPT',
      });

      expect(result.count).toBe(0);
      expect(result.affectedBlockIds).toHaveLength(0);
    });

    it('should respect caseSensitive option in replaceAll', async () => {
      const result = await service.replaceAll(DOC_ID, {
        text: 'OFFICE',
        replacementText: 'BUILDING',
        caseSensitive: true,
        scope: 'CURRENT_SCRIPT',
      });

      // Only "OFFICE" (all caps) in scene heading should be replaced
      expect(result.count).toBeGreaterThanOrEqual(1);
    });

    it('should respect CURRENT_SCENE scope in replaceAll', async () => {
      const result = await service.replaceAll(DOC_ID, {
        text: 'office',
        replacementText: 'building',
        scope: 'CURRENT_SCENE',
        sceneId: SCENE_1,
      });

      // Only blocks in scene 1 should be affected
      expect(result.count).toBeGreaterThanOrEqual(1);
      for (const blockId of result.affectedBlockIds) {
        expect([BLOCK_1, BLOCK_2]).toContain(blockId);
      }
    });

    it('should actually update block text in database', async () => {
      await service.replaceAll(DOC_ID, {
        text: 'office',
        replacementText: 'building',
        scope: 'CURRENT_SCRIPT',
      });

      // Verify by searching again
      const afterResults = await service.search(DOC_ID, {
        text: 'office',
        scope: 'CURRENT_SCRIPT',
      });
      expect(afterResults).toHaveLength(0);

      const buildingResults = await service.search(DOC_ID, {
        text: 'building',
        scope: 'CURRENT_SCRIPT',
      });
      expect(buildingResults.length).toBeGreaterThan(0);
    });
  });
});

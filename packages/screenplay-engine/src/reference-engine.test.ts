/**
 * Reference Engine Tests (M07-13)
 *
 * Tests for:
 * - searchReferences: delegates to resolver
 * - resolveAndSave: validates entity and saves reference
 * - resolveAndSave: rejects invalid entity
 * - validateReference: valid reference
 * - validateReference: entity deleted → invalid
 * - validateReference: invalid entity type → invalid
 * - cleanupInvalidReferences: removes invalid references
 * - listByBlock / listByDocument
 * - deleteReference / deleteByBlock
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertStoryRow,
  insertActRow,
  insertSequenceRow,
  insertScriptDocumentRow,
  insertScriptBlockRow,
} from './test-helpers/migration-setup';
import type { BetterSqlite3Database } from './test-helpers/sqlite-adapter';
import { ScriptReferenceEngine } from './reference-engine';
import type { ReferenceResolver, ReferenceCandidate } from './reference-engine';
import { ScriptReferenceRepository } from './script-reference-repository';
import type { ScriptReferenceEntityType } from './types';
import { HairuiboError, SCRIPT_ERROR_CODES } from '@hairuibo/error-codes';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-ref-001';
const OTHER_PROJECT_ID = 'proj-ref-002';
const STORY_ID = 'story-ref-001';
const ACT_ID = 'act-ref-001';
const SEQ_ID = 'seq-ref-001';
const DOC_ID = 'doc-ref-001';
const BLOCK_1 = 'block-ref-001';
const BLOCK_2 = 'block-ref-002';
const CHAR_ENTITY_ID = 'char-entity-001';
const LOC_ENTITY_ID = 'loc-entity-001';

// ============================================================================
// Mock Resolver
// ============================================================================

function createMockResolver(overrides?: Partial<ReferenceResolver>): ReferenceResolver {
  const candidates: ReferenceCandidate[] = [
    {
      entityId: CHAR_ENTITY_ID,
      entityType: 'CHARACTER',
      displayText: 'John',
      preview: { name: 'John', type: 'CHARACTER' },
    },
    {
      entityId: LOC_ENTITY_ID,
      entityType: 'LOCATION',
      displayText: 'Office',
      preview: { name: 'Office', type: 'LOCATION' },
    },
  ];

  const validEntities = new Set<string>([CHAR_ENTITY_ID, LOC_ENTITY_ID]);

  return {
    resolve: vi.fn(
      async (_projectId: string, entityType: ScriptReferenceEntityType, searchText: string) => {
        return candidates.filter(
          (c) =>
            c.entityType === entityType &&
            c.displayText.toLowerCase().includes(searchText.toLowerCase()),
        );
      },
    ),
    validateEntity: vi.fn(
      async (_projectId: string, _entityType: ScriptReferenceEntityType, entityId: string) => {
        return validEntities.has(entityId);
      },
    ),
    getEntityPreview: vi.fn(
      async (_projectId: string, entityType: ScriptReferenceEntityType, entityId: string) => {
        const candidate = candidates.find(
          (c) => c.entityId === entityId && c.entityType === entityType,
        );
        return candidate?.preview ?? null;
      },
    ),
    ...overrides,
  };
}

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
let referenceRepo: ScriptReferenceRepository;
let engine: ScriptReferenceEngine;
let resolver: ReferenceResolver;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertProjectRow(db, OTHER_PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
  insertScriptBlockRow(db, BLOCK_1, DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY');
  insertScriptBlockRow(db, BLOCK_2, DOC_ID, 1, 'CHARACTER', 'JOHN');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  referenceRepo = new ScriptReferenceRepository(db as unknown as import('better-sqlite3').Database);
  resolver = createMockResolver();
  engine = new ScriptReferenceEngine(
    referenceRepo,
    resolver,
    createMockLogger() as unknown as import('@hairuibo/logger').ILogger,
  );
});

// ============================================================================
// Tests
// ============================================================================

describe('ScriptReferenceEngine', () => {
  describe('searchReferences', () => {
    it('should return matching candidates from resolver', async () => {
      const results = await engine.searchReferences(PROJECT_ID, DOC_ID, BLOCK_1, 'CHARACTER', 'Jo');

      expect(results).toHaveLength(1);
      expect(results[0]!.entityId).toBe(CHAR_ENTITY_ID);
      expect(results[0]!.displayText).toBe('John');
    });

    it('should return empty array when no matches', async () => {
      const results = await engine.searchReferences(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        'CHARACTER',
        'NonExistent',
      );

      expect(results).toHaveLength(0);
    });

    it('should filter by entity type', async () => {
      const results = await engine.searchReferences(PROJECT_ID, DOC_ID, BLOCK_1, 'LOCATION', 'Off');

      expect(results).toHaveLength(1);
      expect(results[0]!.entityType).toBe('LOCATION');
    });
  });

  describe('resolveAndSave', () => {
    it('should save a valid reference after validation', async () => {
      const ref = await engine.resolveAndSave(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        'CHARACTER',
        CHAR_ENTITY_ID,
        'John',
        0,
        4,
      );

      expect(ref.documentId).toBe(DOC_ID);
      expect(ref.blockId).toBe(BLOCK_1);
      expect(ref.entityType).toBe('CHARACTER');
      expect(ref.entityId).toBe(CHAR_ENTITY_ID);
      expect(ref.displayText).toBe('John');
      expect(ref.startOffset).toBe(0);
      expect(ref.endOffset).toBe(4);
    });

    it('should throw SCRIPT_REFERENCE_INVALID_ENTITY when entity not found', async () => {
      await expect(
        engine.resolveAndSave(PROJECT_ID, DOC_ID, BLOCK_1, 'CHARACTER', 'nonexistent', 'Ghost'),
      ).rejects.toThrow(HairuiboError);

      try {
        await engine.resolveAndSave(
          PROJECT_ID,
          DOC_ID,
          BLOCK_1,
          'CHARACTER',
          'nonexistent',
          'Ghost',
        );
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        const herr = error as HairuiboError;
        expect(herr.code).toBe(SCRIPT_ERROR_CODES.SCRIPT_REFERENCE_INVALID_ENTITY);
      }
    });

    it('should save reference without offsets', async () => {
      const ref = await engine.resolveAndSave(
        PROJECT_ID,
        DOC_ID,
        BLOCK_1,
        'LOCATION',
        LOC_ENTITY_ID,
        'Office',
      );

      expect(ref.startOffset).toBeNull();
      expect(ref.endOffset).toBeNull();
    });
  });

  describe('validateReference', () => {
    it('should return valid for a valid reference', async () => {
      const ref = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      const result = await engine.validateReference(PROJECT_ID, ref);
      expect(result.valid).toBe(true);
      expect(result.reason).toBeUndefined();
    });

    it('should return invalid with ENTITY_DELETED when entity no longer exists', async () => {
      const ref = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: 'deleted-entity',
        displayText: 'Deleted',
      });

      const result = await engine.validateReference(PROJECT_ID, ref);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('ENTITY_DELETED');
    });
  });

  describe('cleanupInvalidReferences', () => {
    it('should remove invalid references and return count', async () => {
      // Insert one valid and one invalid reference
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'CHARACTER',
        entityId: 'deleted-entity',
        displayText: 'Deleted',
      });

      const removedCount = await engine.cleanupInvalidReferences(PROJECT_ID, DOC_ID);
      expect(removedCount).toBe(1);

      // Valid reference should remain
      const remaining = referenceRepo.listByDocument(DOC_ID);
      expect(remaining).toHaveLength(1);
      expect(remaining[0]!.entityId).toBe(CHAR_ENTITY_ID);
    });

    it('should return 0 when all references are valid', async () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      const removedCount = await engine.cleanupInvalidReferences(PROJECT_ID, DOC_ID);
      expect(removedCount).toBe(0);
    });

    it('should remove all references when all are invalid', async () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: 'deleted-1',
        displayText: 'Deleted 1',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'LOCATION',
        entityId: 'deleted-2',
        displayText: 'Deleted 2',
      });

      const removedCount = await engine.cleanupInvalidReferences(PROJECT_ID, DOC_ID);
      expect(removedCount).toBe(2);

      const remaining = referenceRepo.listByDocument(DOC_ID);
      expect(remaining).toHaveLength(0);
    });
  });

  describe('listByBlock', () => {
    it('should return references for a specific block', async () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'LOCATION',
        entityId: LOC_ENTITY_ID,
        displayText: 'Office',
      });

      const refs = engine.listByBlock(BLOCK_1);
      expect(refs).toHaveLength(1);
      expect(refs[0]!.entityId).toBe(CHAR_ENTITY_ID);
    });

    it('should return empty array for block with no references', () => {
      const refs = engine.listByBlock(BLOCK_1);
      expect(refs).toHaveLength(0);
    });
  });

  describe('listByDocument', () => {
    it('should return all references for a document', async () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'LOCATION',
        entityId: LOC_ENTITY_ID,
        displayText: 'Office',
      });

      const refs = engine.listByDocument(DOC_ID);
      expect(refs).toHaveLength(2);
    });
  });

  describe('deleteReference', () => {
    it('should delete a reference by ID', async () => {
      const ref = referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      engine.deleteReference(ref.id);

      const remaining = referenceRepo.listByDocument(DOC_ID);
      expect(remaining).toHaveLength(0);
    });
  });

  describe('deleteByBlock', () => {
    it('should delete all references for a block', async () => {
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_1,
        entityType: 'LOCATION',
        entityId: LOC_ENTITY_ID,
        displayText: 'Office',
      });
      referenceRepo.insert({
        documentId: DOC_ID,
        blockId: BLOCK_2,
        entityType: 'CHARACTER',
        entityId: CHAR_ENTITY_ID,
        displayText: 'John',
      });

      engine.deleteByBlock(BLOCK_1);

      const refs = referenceRepo.listByDocument(DOC_ID);
      expect(refs).toHaveLength(1);
      expect(refs[0]!.blockId).toBe(BLOCK_2);
    });
  });
});

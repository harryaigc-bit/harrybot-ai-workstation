/**
 * Script Service Tests (M07-09)
 *
 * Tests for:
 * - getDocument / getDocumentWithBlocks / getDocumentFull
 * - createDocument: project/story validation, MAIN uniqueness
 * - updateDocument / deleteDocument (soft delete + binding cleanup)
 * - addBlock / updateBlock / removeBlock / listBlocks / replaceBlocks
 * - addReference / removeReference / listReferences
 * - createVersion / restoreVersion
 * - Error handling with SCRIPT_ERROR_CODES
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
import { ScriptService } from './script-service';
import { HairuiboError } from '@hairuibo/error-codes';

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-001';
const PROJECT_2 = 'proj-002';
const STORY_ID = 'story-001';
const STORY_2 = 'story-002';
const ACT_ID = 'act-001';
const SEQ_ID = 'seq-001';
const SCENE_1 = 'scene-001';
const SCENE_2 = 'scene-002';
const DOC_ID = 'doc-001';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let service: ScriptService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertProjectRow(db, PROJECT_2, 'Other Project');
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertStoryRow(db, STORY_2, PROJECT_ID, 'Story 2');
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertSceneRow(db, SCENE_2, PROJECT_ID, SEQ_ID, 'Scene 2');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  service = new ScriptService(db as unknown as import('better-sqlite3').Database);
});

// ============================================================================
// Tests
// ============================================================================

describe('ScriptService', () => {
  describe('getDocument', () => {
    it('should get an existing document', () => {
      const doc = service.getDocument(DOC_ID, PROJECT_ID);
      expect(doc.id).toBe(DOC_ID);
      expect(doc.projectId).toBe(PROJECT_ID);
      expect(doc.storyId).toBe(STORY_ID);
    });

    it('should throw SCRIPT_DOCUMENT_NOT_FOUND for missing document', () => {
      expect(() => service.getDocument('nonexistent', PROJECT_ID)).toThrow(HairuiboError);
    });
  });

  describe('createDocument', () => {
    it('should create a new MAIN document', () => {
      // Delete the existing MAIN doc first
      service.deleteDocument(DOC_ID, PROJECT_ID);

      const doc = service.createDocument({
        projectId: PROJECT_ID,
        storyId: STORY_2,
        title: 'New Script',
      });
      expect(doc.projectId).toBe(PROJECT_ID);
      expect(doc.storyId).toBe(STORY_2);
      expect(doc.documentType).toBe('MAIN');
    });

    it('should throw when project does not exist', () => {
      expect(() =>
        service.createDocument({
          projectId: 'nonexistent-project',
          storyId: STORY_ID,
          title: 'Test',
        }),
      ).toThrow(HairuiboError);
    });

    it('should throw when story does not exist in project', () => {
      expect(() =>
        service.createDocument({
          projectId: PROJECT_ID,
          storyId: 'nonexistent-story',
          title: 'Test',
        }),
      ).toThrow(HairuiboError);
    });

    it('should enforce MAIN uniqueness per story', () => {
      // DOC_ID already exists as MAIN for STORY_ID
      expect(() =>
        service.createDocument({
          projectId: PROJECT_ID,
          storyId: STORY_ID,
          title: 'Duplicate MAIN',
        }),
      ).toThrow(HairuiboError);
    });

    it('should allow ALTERNATE_DRAFT even when MAIN exists', () => {
      const doc = service.createDocument({
        projectId: PROJECT_ID,
        storyId: STORY_ID,
        title: 'Alternate Draft',
        documentType: 'ALTERNATE_DRAFT',
      });
      expect(doc.documentType).toBe('ALTERNATE_DRAFT');
    });
  });

  describe('deleteDocument', () => {
    it('should soft delete a document', () => {
      const count = service.deleteDocument(DOC_ID, PROJECT_ID);
      expect(count).toBe(0); // No blocks with bindings

      // Document should no longer be findable (status=DELETED filtered out)
      expect(() => service.getDocument(DOC_ID, PROJECT_ID)).toThrow(HairuiboError);
    });

    it('should clear scene bindings when deleting document', () => {
      insertScriptBlockRow(db, 'blk-del', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE', SCENE_1);
      const bindingService = service.getBindingService();
      bindingService.bind('blk-del', SCENE_1, PROJECT_ID);

      const count = service.deleteDocument(DOC_ID, PROJECT_ID);
      expect(count).toBe(1); // 1 block was unbound
    });
  });

  describe('addBlock / listBlocks / removeBlock', () => {
    it('should add a block to a document', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 10,
        type: 'ACTION',
        text: 'A man walks into a bar.',
      });
      expect(block.documentId).toBe(DOC_ID);
      expect(block.type).toBe('ACTION');
      expect(block.text).toBe('A man walks into a bar.');
    });

    it('should validate sceneId when adding a block', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 10,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        sceneId: SCENE_1,
      });
      expect(block.sceneId).toBe(SCENE_1);
    });

    it('should throw when adding block with invalid sceneId', () => {
      expect(() =>
        service.addBlock(PROJECT_ID, {
          documentId: DOC_ID,
          index: 10,
          type: 'SCENE_HEADING',
          text: 'INT. OFFICE',
          sceneId: 'nonexistent-scene',
        }),
      ).toThrow(HairuiboError);
    });

    it('should list blocks in a document', () => {
      const blocks = service.listBlocks(DOC_ID);
      expect(blocks).toHaveLength(0); // No blocks inserted in setup
    });

    it('should remove a block', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'ACTION',
        text: 'To be removed',
      });

      service.removeBlock(block.id, PROJECT_ID);
      const blocks = service.listBlocks(DOC_ID);
      expect(blocks).toHaveLength(0);
    });
  });

  describe('updateBlock', () => {
    it('should update block text', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'DIALOGUE',
        text: 'Original text',
      });

      const updated = service.updateBlock(block.id, PROJECT_ID, { text: 'Updated text' });
      expect(updated.text).toBe('Updated text');
    });

    it('should update block sceneId', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE',
      });

      const updated = service.updateBlock(block.id, PROJECT_ID, { sceneId: SCENE_1 });
      expect(updated.sceneId).toBe(SCENE_1);
    });
  });

  describe('replaceBlocks', () => {
    it('should atomically replace all blocks in a document', () => {
      service.addBlock(PROJECT_ID, { documentId: DOC_ID, index: 0, type: 'ACTION', text: 'Old 1' });
      service.addBlock(PROJECT_ID, { documentId: DOC_ID, index: 1, type: 'ACTION', text: 'Old 2' });

      service.replaceBlocks(DOC_ID, PROJECT_ID, [
        { documentId: DOC_ID, index: 0, type: 'DIALOGUE', text: 'New 1' },
        { documentId: DOC_ID, index: 1, type: 'DIALOGUE', text: 'New 2' },
        { documentId: DOC_ID, index: 2, type: 'DIALOGUE', text: 'New 3' },
      ]);

      const blocks = service.listBlocks(DOC_ID);
      expect(blocks).toHaveLength(3);
      expect(blocks[0]!.text).toBe('New 1');
      expect(blocks[2]!.text).toBe('New 3');
    });
  });

  describe('references', () => {
    it('should add and list references', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'CHARACTER',
        text: 'JOHN',
      });

      const ref = service.addReference(PROJECT_ID, {
        documentId: DOC_ID,
        blockId: block.id,
        entityType: 'CHARACTER',
        entityId: 'char-001',
        displayText: 'John',
      });

      expect(ref.entityType).toBe('CHARACTER');
      expect(ref.entityId).toBe('char-001');

      const refs = service.listReferences(DOC_ID);
      expect(refs).toHaveLength(1);
    });

    it('should remove a reference', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'CHARACTER',
        text: 'JOHN',
      });

      const ref = service.addReference(PROJECT_ID, {
        documentId: DOC_ID,
        blockId: block.id,
        entityType: 'CHARACTER',
        entityId: 'char-001',
      });

      service.removeReference(ref.id);
      const refs = service.listReferences(DOC_ID);
      expect(refs).toHaveLength(0);
    });
  });

  describe('versioning', () => {
    it('should create a version checkpoint', () => {
      service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'ACTION',
        text: 'Version 1',
      });

      const version = service.createVersion(DOC_ID, PROJECT_ID, 'MANUAL', 'First checkpoint');
      expect(version.documentId).toBe(DOC_ID);
      expect(version.versionNumber).toBe(1);
      expect(version.reason).toBe('MANUAL');
      expect(version.snapshot).toContain('Version 1');
    });

    it('should increment version numbers', () => {
      service.addBlock(PROJECT_ID, { documentId: DOC_ID, index: 0, type: 'ACTION', text: 'V1' });

      const v1 = service.createVersion(DOC_ID, PROJECT_ID);
      const v2 = service.createVersion(DOC_ID, PROJECT_ID);
      expect(v1.versionNumber).toBe(1);
      expect(v2.versionNumber).toBe(2);
    });

    it('should restore a version', () => {
      // Create initial content and version
      service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'ACTION',
        text: 'Original',
      });
      const v1 = service.createVersion(DOC_ID, PROJECT_ID, 'MANUAL');

      // Modify content
      service.replaceBlocks(DOC_ID, PROJECT_ID, [
        { documentId: DOC_ID, index: 0, type: 'ACTION', text: 'Modified' },
      ]);

      // Verify modification
      const doc = service.getDocumentWithBlocks(DOC_ID, PROJECT_ID);
      expect(doc.blocks[0]!.text).toBe('Modified');

      // Restore version
      const result = service.restoreVersion(DOC_ID, PROJECT_ID, v1.id);
      expect(result.blocks[0]!.text).toBe('Original');

      // Verify a BEFORE_RESTORE checkpoint was created
      const versions = service.listVersions(DOC_ID, PROJECT_ID);
      expect(versions.length).toBeGreaterThanOrEqual(2); // v1 + BEFORE_RESTORE
    });
  });

  describe('getDocumentWithBlocks / getDocumentFull', () => {
    it('should return document with blocks', () => {
      service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'ACTION',
        text: 'Block 1',
      });
      service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 1,
        type: 'DIALOGUE',
        text: 'Block 2',
      });

      const result = service.getDocumentWithBlocks(DOC_ID, PROJECT_ID);
      expect(result.document.id).toBe(DOC_ID);
      expect(result.blocks).toHaveLength(2);
    });

    it('should return document with blocks and references', () => {
      const block = service.addBlock(PROJECT_ID, {
        documentId: DOC_ID,
        index: 0,
        type: 'CHARACTER',
        text: 'JOHN',
      });
      service.addReference(PROJECT_ID, {
        documentId: DOC_ID,
        blockId: block.id,
        entityType: 'CHARACTER',
        entityId: 'char-001',
      });

      const result = service.getDocumentFull(DOC_ID, PROJECT_ID);
      expect(result.document.id).toBe(DOC_ID);
      expect(result.blocks).toHaveLength(1);
      expect(result.references).toHaveLength(1);
    });
  });

  describe('listDocumentsByStory / listDocumentsByProject', () => {
    it('should list documents by story', () => {
      const docs = service.listDocumentsByStory(PROJECT_ID, STORY_ID);
      expect(docs).toHaveLength(1);
      expect(docs[0]!.id).toBe(DOC_ID);
    });

    it('should list documents by project', () => {
      const docs = service.listDocumentsByProject(PROJECT_ID);
      expect(docs.length).toBeGreaterThanOrEqual(1);
    });
  });
});

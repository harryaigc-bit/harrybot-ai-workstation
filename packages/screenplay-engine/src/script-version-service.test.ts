/**
 * Script Version Service Tests (M07-17)
 *
 * Tests for:
 * - createManualCheckpoint
 * - createBeforeAiEditCheckpoint
 * - createBeforeRestoreCheckpoint
 * - listVersions (sorting)
 * - loadVersion
 * - restoreVersion (full 7-step flow)
 * - restoreVersion validation failure
 * - versionNumber auto-increment
 * - checksum verification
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
import { ScriptVersionService } from './script-version-service';
import type { VersionCodec } from './script-version-service';
import { ScriptVersionRepository } from './script-version-repository';
import { ScriptDocumentRepository } from './script-document-repository';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptReferenceRepository } from './script-reference-repository';
import { HairuiboError } from '@hairuibo/error-codes';
import type { ScriptBlock } from './types';

// ============================================================================
// Test Codec
// ============================================================================

/** Simple codec for testing — deterministic JSON serialization + hash checksum */
const testCodec: VersionCodec = {
  serializeBlocks(blocks: ScriptBlock[]): string {
    return JSON.stringify(blocks);
  },
  computeChecksum(data: string): string {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = ((hash << 5) - hash + char) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  },
};

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-001';
const STORY_ID = 'story-001';
const ACT_ID = 'act-001';
const SEQ_ID = 'seq-001';
const SCENE_1 = 'scene-001';
const DOC_ID = 'doc-001';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let versionService: ScriptVersionService;
let versionRepo: ScriptVersionRepository;
let docRepo: ScriptDocumentRepository;
let blockRepo: ScriptBlockRepository;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
}

function addBlocks(): void {
  insertScriptBlockRow(db, 'blk-1', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
  insertScriptBlockRow(db, 'blk-2', DOC_ID, 1, 'ACTION', 'John enters the room.');
  insertScriptBlockRow(db, 'blk-3', DOC_ID, 2, 'CHARACTER', 'JOHN');
  insertScriptBlockRow(db, 'blk-4', DOC_ID, 3, 'DIALOGUE', 'Hello, world.');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  addBlocks();

  versionRepo = new ScriptVersionRepository(db as unknown as import('better-sqlite3').Database);
  docRepo = new ScriptDocumentRepository(db as unknown as import('better-sqlite3').Database);
  blockRepo = new ScriptBlockRepository(db as unknown as import('better-sqlite3').Database);
  const refRepo = new ScriptReferenceRepository(db as unknown as import('better-sqlite3').Database);

  versionService = new ScriptVersionService(versionRepo, docRepo, blockRepo, refRepo, testCodec);
});

// ============================================================================
// Tests
// ============================================================================

describe('ScriptVersionService', () => {
  // ========================================================================
  // createManualCheckpoint
  // ========================================================================

  describe('createManualCheckpoint', () => {
    it('should create a MANUAL version', () => {
      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(version.reason).toBe('MANUAL');
      expect(version.documentId).toBe(DOC_ID);
    });

    it('should use provided label', () => {
      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'My checkpoint');
      expect(version.label).toBe('My checkpoint');
    });

    it('should use default label when none provided', () => {
      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(version.label).toBe('Manual checkpoint');
    });

    it('should serialize current blocks as snapshot', () => {
      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const snapshot = JSON.parse(version.snapshot);
      expect(Array.isArray(snapshot)).toBe(true);
      expect(snapshot.length).toBe(4); // 4 blocks
    });

    it('should compute checksum', () => {
      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(version.checksum).toBeTruthy();
      expect(typeof version.checksum).toBe('string');
    });

    it('should throw for non-existent document', () => {
      expect(() => versionService.createManualCheckpoint('nonexistent', PROJECT_ID)).toThrow();
    });
  });

  // ========================================================================
  // createBeforeAiEditCheckpoint
  // ========================================================================

  describe('createBeforeAiEditCheckpoint', () => {
    it('should create a BEFORE_AI_EDIT version', () => {
      const version = versionService.createBeforeAiEditCheckpoint(DOC_ID, PROJECT_ID);
      expect(version.reason).toBe('BEFORE_AI_EDIT');
      expect(version.label).toBe('Auto-checkpoint before AI edit');
    });

    it('should have correct version number', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const v2 = versionService.createBeforeAiEditCheckpoint(DOC_ID, PROJECT_ID);
      expect(v2.versionNumber).toBe(v1.versionNumber + 1);
    });
  });

  // ========================================================================
  // createBeforeRestoreCheckpoint
  // ========================================================================

  describe('createBeforeRestoreCheckpoint', () => {
    it('should create a BEFORE_RESTORE version', () => {
      const version = versionService.createBeforeRestoreCheckpoint(DOC_ID, PROJECT_ID);
      expect(version.reason).toBe('BEFORE_RESTORE');
      expect(version.label).toBe('Auto-checkpoint before restore');
    });
  });

  // ========================================================================
  // listVersions
  // ========================================================================

  describe('listVersions', () => {
    it('should return versions sorted by version number descending', () => {
      versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      versionService.createBeforeAiEditCheckpoint(DOC_ID, PROJECT_ID);
      versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'Third');

      const versions = versionService.listVersions(DOC_ID, PROJECT_ID);
      expect(versions.length).toBe(3);
      expect(versions[0]!.versionNumber).toBeGreaterThan(versions[1]!.versionNumber);
      expect(versions[1]!.versionNumber).toBeGreaterThan(versions[2]!.versionNumber);
    });

    it('should return empty array for document with no versions', () => {
      const versions = versionService.listVersions(DOC_ID, PROJECT_ID);
      expect(versions).toEqual([]);
    });
  });

  // ========================================================================
  // loadVersion
  // ========================================================================

  describe('loadVersion', () => {
    it('should load a specific version by ID', () => {
      const created = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'Test load');
      const loaded = versionService.loadVersion(created.id, DOC_ID, PROJECT_ID);
      expect(loaded.id).toBe(created.id);
      expect(loaded.label).toBe('Test load');
    });

    it('should throw for non-existent version', () => {
      expect(() => versionService.loadVersion('nonexistent', DOC_ID, PROJECT_ID)).toThrow();
    });

    it('should throw for version from different document', () => {
      // Create a second document
      insertStoryRow(db, 'story-002', PROJECT_ID, 'Story 2');
      insertScriptDocumentRow(db, 'doc-002', PROJECT_ID, 'story-002');

      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(() => versionService.loadVersion(version.id, 'doc-002', PROJECT_ID)).toThrow();
    });
  });

  // ========================================================================
  // getLatestVersion
  // ========================================================================

  describe('getLatestVersion', () => {
    it('should return the latest version', () => {
      versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const v2 = versionService.createBeforeAiEditCheckpoint(DOC_ID, PROJECT_ID);

      const latest = versionService.getLatestVersion(DOC_ID, PROJECT_ID);
      expect(latest).not.toBeNull();
      expect(latest!.id).toBe(v2.id);
    });

    it('should return null for document with no versions', () => {
      const latest = versionService.getLatestVersion(DOC_ID, PROJECT_ID);
      expect(latest).toBeNull();
    });
  });

  // ========================================================================
  // versionNumber auto-increment
  // ========================================================================

  describe('versionNumber auto-increment', () => {
    it('should auto-increment version numbers', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const v2 = versionService.createBeforeAiEditCheckpoint(DOC_ID, PROJECT_ID);
      const v3 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'Third');

      expect(v1.versionNumber).toBe(1);
      expect(v2.versionNumber).toBe(2);
      expect(v3.versionNumber).toBe(3);
    });
  });

  // ========================================================================
  // checksum verification
  // ========================================================================

  describe('checksum verification', () => {
    it('should produce consistent checksums for same content', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const v2 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      // Same content → same checksum
      expect(v1.checksum).toBe(v2.checksum);
    });

    it('should produce different checksums for different content', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      // Add a block
      insertScriptBlockRow(db, 'blk-5', DOC_ID, 4, 'ACTION', 'New action block.');
      const v2 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(v1.checksum).not.toBe(v2.checksum);
    });
  });

  // ========================================================================
  // restoreVersion
  // ========================================================================

  describe('restoreVersion', () => {
    it('should restore document to a previous version (full 7-step flow)', () => {
      // Create initial checkpoint
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'Initial');

      // Modify blocks
      insertScriptBlockRow(db, 'blk-5', DOC_ID, 4, 'ACTION', 'Added block.');
      const blocksBefore = blockRepo.listByDocument(DOC_ID);
      expect(blocksBefore.length).toBe(5);

      // Create checkpoint after modification
      versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'After edit');

      // Restore to v1
      const result = versionService.restoreVersion(v1.id, DOC_ID, PROJECT_ID);

      // Blocks should be back to 4 (original state)
      expect(result.blocks.length).toBe(4);
      expect(result.beforeRestoreVersionId).toBeTruthy();
      expect(result.document.contentVersion).toBeGreaterThan(1);
    });

    it('should create a BEFORE_RESTORE checkpoint before restoring', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID, 'V1');
      const result = versionService.restoreVersion(v1.id, DOC_ID, PROJECT_ID);

      // Should have created a BEFORE_RESTORE version
      const versions = versionRepo.listByDocument(DOC_ID);
      const beforeRestore = versions.find((v) => v.reason === 'BEFORE_RESTORE');
      expect(beforeRestore).toBeDefined();
      expect(beforeRestore!.id).toBe(result.beforeRestoreVersionId);
    });

    it('should update contentVersion after restore', () => {
      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      const docBefore = docRepo.findById(DOC_ID, PROJECT_ID)!;

      versionService.restoreVersion(v1.id, DOC_ID, PROJECT_ID);

      const docAfter = docRepo.findById(DOC_ID, PROJECT_ID)!;
      expect(docAfter.contentVersion).toBe(docBefore.contentVersion + 1);
    });

    it('should remove stale references after restore', () => {
      // Add a reference to a block
      const refRepo = new ScriptReferenceRepository(
        db as unknown as import('better-sqlite3').Database,
      );
      refRepo.insert({
        documentId: DOC_ID,
        blockId: 'blk-1',
        entityType: 'CHARACTER',
        entityId: 'char-001',
        displayText: 'John',
      });

      const v1 = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);

      // Restore to v1 — blocks will be replaced, old block IDs no longer exist
      versionService.restoreVersion(v1.id, DOC_ID, PROJECT_ID);

      // References for old blocks should be cleaned up
      const refs = refRepo.listByDocument(DOC_ID);
      // The reference was for blk-1 which no longer exists after replace
      expect(refs.every((r) => r.blockId === null || r.blockId !== 'blk-1')).toBe(true);
    });

    it('should throw for non-existent version', () => {
      expect(() => versionService.restoreVersion('nonexistent', DOC_ID, PROJECT_ID)).toThrow();
    });

    it('should throw for version from different document', () => {
      insertStoryRow(db, 'story-002', PROJECT_ID, 'Story 2');
      insertScriptDocumentRow(db, 'doc-002', PROJECT_ID, 'story-002');
      insertScriptBlockRow(db, 'blk-d2-1', 'doc-002', 0, 'ACTION', 'Other doc block.');

      const version = versionService.createManualCheckpoint(DOC_ID, PROJECT_ID);
      expect(() => versionService.restoreVersion(version.id, 'doc-002', PROJECT_ID)).toThrow();
    });
  });

  // ========================================================================
  // Validation
  // ========================================================================

  describe('validation', () => {
    it('should throw SCRIPT_DOCUMENT_NOT_FOUND for invalid document', () => {
      expect(() => versionService.createManualCheckpoint('nonexistent', PROJECT_ID)).toThrow(
        HairuiboError,
      );
    });

    it('should throw SCRIPT_VERSION_NOT_FOUND for invalid version in loadVersion', () => {
      expect(() => versionService.loadVersion('nonexistent', DOC_ID, PROJECT_ID)).toThrow(
        HairuiboError,
      );
    });
  });
});

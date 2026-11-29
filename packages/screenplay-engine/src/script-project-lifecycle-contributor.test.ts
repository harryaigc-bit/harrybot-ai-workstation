/**
 * Script Lifecycle Contributor Tests (M07-22)
 *
 * Tests Script Clone/Restore/Import lifecycle contributors.
 * These contributors operate directly on the database, so they can be tested
 * with the sql.js in-memory adapter.
 *
 * Backup/Export contributors require filesystem staging directories and
 * DatabaseClient, so they are tested separately.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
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
import {
  ScriptCloneContributor,
  ScriptRestoreContributor,
  ScriptImportContributor,
  verifyScriptForeignKeyIntegrity,
} from './script-project-lifecycle-contributor';

const SOURCE_PROJECT_ID = 'proj-source-001';
const TARGET_PROJECT_ID = 'proj-target-002';

/**
 * Helper: build a full script hierarchy in the database.
 * Requires a project + story + act + sequence + scene to exist.
 * Returns all entity IDs for verification.
 */
function buildFullScriptHierarchy(db: BetterSqlite3Database, projectId: string) {
  const db2 = db as any;

  // Create story hierarchy (required for FK)
  insertStoryRow(db, 'story-1', projectId, 'Test Story');
  insertActRow(db, 'act-1', projectId, 'story-1', 'Act 1');
  insertSequenceRow(db, 'seq-1', projectId, 'act-1', 'Sequence 1');
  insertSceneRow(db, 'scene-1', projectId, 'seq-1', 'Scene 1');

  // Create script document
  insertScriptDocumentRow(db, 'doc-1', projectId, 'story-1', 'Test Script', 'MAIN');

  // Create script blocks
  insertScriptBlockRow(db, 'block-1', 'doc-1', 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', 'scene-1');
  insertScriptBlockRow(db, 'block-2', 'doc-1', 1, 'ACTION', 'John walks in.');
  insertScriptBlockRow(db, 'block-3', 'doc-1', 2, 'CHARACTER', 'JOHN');

  // Create script references
  db2
    .prepare(
      `INSERT INTO t_script_reference (id, document_id, block_id, entity_type, entity_id, start_offset, end_offset, display_text, created_at, updated_at)
       VALUES ('ref-1', 'doc-1', 'block-3', 'CHARACTER', 'char-1', 0, 4, 'JOHN', datetime('now'), datetime('now'))`,
    )
    .run();

  // Create script version
  db2
    .prepare(
      `INSERT INTO t_script_version (id, document_id, version_number, label, snapshot, checksum, reason, created_at)
       VALUES ('ver-1', 'doc-1', 1, 'v1', '{}', 'abc123', 'MANUAL', datetime('now'))`,
    )
    .run();

  // Set current_version_id on document
  db2.prepare(`UPDATE t_script_document SET current_version_id = 'ver-1' WHERE id = 'doc-1'`).run();

  return {
    storyId: 'story-1',
    sceneId: 'scene-1',
    documentId: 'doc-1',
    blockIds: ['block-1', 'block-2', 'block-3'],
    referenceId: 'ref-1',
    versionId: 'ver-1',
  };
}

describe('Script Lifecycle Contributor Tests', () => {
  let db: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, SOURCE_PROJECT_ID, 'Source Project');
    insertProjectRow(db, TARGET_PROJECT_ID, 'Target Project');
  });

  // ========================================================================
  // verifyScriptForeignKeyIntegrity
  // ========================================================================

  describe('verifyScriptForeignKeyIntegrity', () => {
    it('should pass when FK integrity is valid', () => {
      buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);
      expect(() => verifyScriptForeignKeyIntegrity(db as any, 'test')).not.toThrow();
    });

    it('should throw when FK integrity is violated', () => {
      // Insert a block referencing a non-existent document (bypass FK check temporarily)
      const db2 = db as any;
      db2.prepare('PRAGMA foreign_keys = OFF').run();
      db2
        .prepare(
          `INSERT INTO t_script_block (id, document_id, \`index\`, type, text, created_at, updated_at)
           VALUES ('orphan-block', 'non-existent-doc', 0, 'ACTION', 'test', datetime('now'), datetime('now'))`,
        )
        .run();
      db2.prepare('PRAGMA foreign_keys = ON').run();

      expect(() => verifyScriptForeignKeyIntegrity(db as any, 'test')).toThrow(
        /FK integrity check failed/,
      );
    });
  });

  // ========================================================================
  // ScriptCloneContributor
  // ========================================================================

  describe('ScriptCloneContributor', () => {
    const contributor = new ScriptCloneContributor();

    describe('contributeClone', () => {
      it('should delete soft-deleted documents and their cascaded data', async () => {
        const db2 = db as any;

        // Create active document
        insertStoryRow(db, 'story-active', SOURCE_PROJECT_ID, 'Active Story');
        insertScriptDocumentRow(
          db,
          'doc-active',
          SOURCE_PROJECT_ID,
          'story-active',
          'Active Doc',
          'MAIN',
        );
        insertScriptBlockRow(db, 'block-active', 'doc-active', 0, 'ACTION', 'Active block');

        // Create soft-deleted document (status = 'DELETED')
        insertStoryRow(db, 'story-deleted', SOURCE_PROJECT_ID, 'Deleted Story');
        insertScriptDocumentRow(
          db,
          'doc-deleted',
          SOURCE_PROJECT_ID,
          'story-deleted',
          'Deleted Doc',
          'MAIN',
        );
        db2
          .prepare(`UPDATE t_script_document SET status = 'DELETED' WHERE id = 'doc-deleted'`)
          .run();
        insertScriptBlockRow(db, 'block-deleted', 'doc-deleted', 0, 'ACTION', 'Deleted block');
        db2
          .prepare(
            `INSERT INTO t_script_reference (id, document_id, block_id, entity_type, entity_id, start_offset, end_offset, display_text, created_at, updated_at)
             VALUES ('ref-deleted', 'doc-deleted', 'block-deleted', 'CHARACTER', 'char-1', 0, 4, 'TEST', datetime('now'), datetime('now'))`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_script_version (id, document_id, version_number, label, snapshot, checksum, reason, created_at)
             VALUES ('ver-deleted', 'doc-deleted', 1, 'v1', '{}', 'abc', 'MANUAL', datetime('now'))`,
          )
          .run();

        // Run contributeClone
        await contributor.contributeClone(
          SOURCE_PROJECT_ID,
          '/src',
          TARGET_PROJECT_ID,
          '/tgt',
          db as any,
        );

        // Active document should still exist
        const activeDoc = db2
          .prepare("SELECT * FROM t_script_document WHERE id = 'doc-active'")
          .get();
        expect(activeDoc).toBeDefined();

        // Soft-deleted document and all its children should be gone
        const deletedDoc = db2
          .prepare("SELECT * FROM t_script_document WHERE id = 'doc-deleted'")
          .get();
        expect(deletedDoc).toBeUndefined();
        const deletedBlock = db2
          .prepare("SELECT * FROM t_script_block WHERE id = 'block-deleted'")
          .get();
        expect(deletedBlock).toBeUndefined();
        const deletedRef = db2
          .prepare("SELECT * FROM t_script_reference WHERE id = 'ref-deleted'")
          .get();
        expect(deletedRef).toBeUndefined();
        const deletedVer = db2
          .prepare("SELECT * FROM t_script_version WHERE id = 'ver-deleted'")
          .get();
        expect(deletedVer).toBeUndefined();
      });
    });

    describe('remapProjectReferences', () => {
      it('should remap project IDs and generate new entity IDs', async () => {
        // In a real clone, the target DB is a COPY of the source DB,
        // so it only contains the source project's data.
        // We simulate this by only having SOURCE project data.
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);

        // Run remapProjectReferences (remaps SOURCE → TARGET project ID + new entity IDs)
        await contributor.remapProjectReferences(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, db as any);

        // Verify all script data now belongs to TARGET project
        const db2 = db as any;
        const docs = db2
          .prepare(`SELECT id FROM t_script_document WHERE project_id = '${TARGET_PROJECT_ID}'`)
          .all() as Array<{ id: string }>;
        expect(docs.length).toBe(1);
        expect(docs[0]!.id).not.toBe('doc-1');

        // No data should remain for SOURCE project
        const sourceDocs = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_script_document WHERE project_id = '${SOURCE_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(sourceDocs.count).toBe(0);

        // Verify FK integrity (no orphans)
        expect(() => verifyScriptForeignKeyIntegrity(db as any, 'cloneRemap')).not.toThrow();
      });

      it('should remap current_version_id when remapping document IDs', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);

        await contributor.remapProjectReferences(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, db as any);

        const db2 = db as any;
        // Get the remapped document
        const doc = db2
          .prepare(
            `SELECT id, current_version_id FROM t_script_document WHERE project_id = '${TARGET_PROJECT_ID}'`,
          )
          .get() as { id: string; current_version_id: string | null } | undefined;
        expect(doc).toBeDefined();
        expect(doc!.current_version_id).not.toBe('ver-1');
        // current_version_id should point to a valid version
        if (doc!.current_version_id) {
          const ver = db2
            .prepare(`SELECT id FROM t_script_version WHERE id = ?`)
            .get(doc!.current_version_id);
          expect(ver).toBeDefined();
        }
      });
    });

    describe('validateClone', () => {
      it('should return true for valid cloned data', async () => {
        buildFullScriptHierarchy(db, TARGET_PROJECT_ID);
        const result = await contributor.validateClone(TARGET_PROJECT_ID, '/tgt', db as any);
        expect(result).toBe(true);
      });

      it('should return true even with empty script data', async () => {
        const result = await contributor.validateClone(TARGET_PROJECT_ID, '/tgt', db as any);
        expect(result).toBe(true);
      });
    });
  });

  // ========================================================================
  // ScriptRestoreContributor
  // ========================================================================

  describe('ScriptRestoreContributor', () => {
    const contributor = new ScriptRestoreContributor();

    describe('contributeRestore', () => {
      it('should complete without error for valid data', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);
        await expect(
          contributor.contributeRestore(SOURCE_PROJECT_ID, '/root', '/staging', db as any),
        ).resolves.toBeUndefined();
      });
    });

    describe('validateRestore', () => {
      it('should return true for valid restored data', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);
        const result = await contributor.validateRestore(SOURCE_PROJECT_ID, '/root', db as any);
        expect(result).toBe(true);
      });

      it('should return true for empty project', async () => {
        const result = await contributor.validateRestore(SOURCE_PROJECT_ID, '/root', db as any);
        expect(result).toBe(true);
      });
    });
  });

  // ========================================================================
  // ScriptImportContributor
  // ========================================================================

  describe('ScriptImportContributor', () => {
    const contributor = new ScriptImportContributor();

    describe('contributeImport', () => {
      it('should remap project IDs and generate new entity IDs', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);

        // Run contributeImport (remaps SOURCE → TARGET project IDs + new entity IDs)
        await contributor.contributeImport(
          SOURCE_PROJECT_ID,
          TARGET_PROJECT_ID,
          '/root',
          db as any,
        );

        // Verify all script data now belongs to TARGET project
        const db2 = db as any;
        const docs = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_script_document WHERE project_id = '${TARGET_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(docs.count).toBe(1);

        const sourceDocs = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_script_document WHERE project_id = '${SOURCE_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(sourceDocs.count).toBe(0);

        // Verify FK integrity
        expect(() => verifyScriptForeignKeyIntegrity(db as any, 'importRemap')).not.toThrow();
      });

      it('should generate new UUIDs for all entities (no original IDs remain)', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);

        await contributor.contributeImport(
          SOURCE_PROJECT_ID,
          TARGET_PROJECT_ID,
          '/root',
          db as any,
        );

        const db2 = db as any;
        // Check that original IDs no longer exist
        const originalIds = ['doc-1', 'block-1', 'block-2', 'block-3', 'ref-1', 'ver-1'];
        for (const id of originalIds) {
          const inDoc = db2
            .prepare(`SELECT COUNT(*) as c FROM t_script_document WHERE id = ?`)
            .get(id) as {
            c: number;
          };
          const inBlock = db2
            .prepare(`SELECT COUNT(*) as c FROM t_script_block WHERE id = ?`)
            .get(id) as {
            c: number;
          };
          const inRef = db2
            .prepare(`SELECT COUNT(*) as c FROM t_script_reference WHERE id = ?`)
            .get(id) as { c: number };
          const inVer = db2
            .prepare(`SELECT COUNT(*) as c FROM t_script_version WHERE id = ?`)
            .get(id) as { c: number };
          expect(inDoc.c + inBlock.c + inRef.c + inVer.c).toBe(0);
        }
      });

      it('should remap current_version_id when remapping version IDs', async () => {
        buildFullScriptHierarchy(db, SOURCE_PROJECT_ID);

        await contributor.contributeImport(
          SOURCE_PROJECT_ID,
          TARGET_PROJECT_ID,
          '/root',
          db as any,
        );

        const db2 = db as any;
        // Get the remapped document
        const doc = db2
          .prepare(
            `SELECT id, current_version_id FROM t_script_document WHERE project_id = '${TARGET_PROJECT_ID}'`,
          )
          .get() as { id: string; current_version_id: string | null } | undefined;
        expect(doc).toBeDefined();
        // Original version ID 'ver-1' should no longer exist
        expect(doc!.current_version_id).not.toBe('ver-1');
        // current_version_id should point to a valid version
        if (doc!.current_version_id) {
          const ver = db2
            .prepare(`SELECT id FROM t_script_version WHERE id = ?`)
            .get(doc!.current_version_id);
          expect(ver).toBeDefined();
        }
      });
    });

    describe('validateImport', () => {
      it('should return true for valid imported data', async () => {
        buildFullScriptHierarchy(db, TARGET_PROJECT_ID);
        const result = await contributor.validateImport(TARGET_PROJECT_ID, '/root', db as any);
        expect(result).toBe(true);
      });

      it('should return true for empty project', async () => {
        const result = await contributor.validateImport(TARGET_PROJECT_ID, '/root', db as any);
        expect(result).toBe(true);
      });
    });
  });
});

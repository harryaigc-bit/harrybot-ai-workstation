/**
 * Lifecycle Integration Tests (M06-23)
 *
 * Tests Story Clone/Restore/Import lifecycle contributors.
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
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import {
  StoryCloneContributor,
  StoryRestoreContributor,
  StoryImportContributor,
  verifyStoryForeignKeyIntegrity,
} from './story-project-lifecycle-contributor';

const SOURCE_PROJECT_ID = 'proj-source-001';
const TARGET_PROJECT_ID = 'proj-target-002';

/**
 * Helper: build a full story hierarchy in the database.
 * Returns all entity IDs for verification.
 */
function buildFullHierarchy(db: BetterSqlite3Database, projectId: string) {
  const db2 = db as any;
  const now = "datetime('now')";

  db2
    .prepare(
      `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at) VALUES (?, ?, 'Test Story', 0, ${now}, ${now})`,
    )
    .run('story-1', projectId);
  db2
    .prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at) VALUES (?, ?, 'story-1', 0, ${now}, ${now})`,
    )
    .run('act-1', projectId);
  db2
    .prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at) VALUES (?, ?, 'act-1', 0, ${now}, ${now})`,
    )
    .run('seq-1', projectId);
  db2
    .prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at) VALUES (?, ?, 'seq-1', 0, ${now}, ${now})`,
    )
    .run('scene-1', projectId);
  db2
    .prepare(
      `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at) VALUES (?, ?, 'scene-1', 'ACTION', 0, ${now}, ${now})`,
    )
    .run('beat-1', projectId);
  db2
    .prepare(
      `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at) VALUES (?, ?, 'scene-1', 'char-1', 'PROTAGONIST', ${now}, ${now})`,
    )
    .run('ref-1', projectId);

  return {
    storyId: 'story-1',
    actId: 'act-1',
    sequenceId: 'seq-1',
    sceneId: 'scene-1',
    beatId: 'beat-1',
    refId: 'ref-1',
  };
}

describe('Lifecycle Integration Tests', () => {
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
  // verifyStoryForeignKeyIntegrity
  // ========================================================================

  describe('verifyStoryForeignKeyIntegrity', () => {
    it('should pass when FK integrity is valid', () => {
      buildFullHierarchy(db, SOURCE_PROJECT_ID);
      expect(() => verifyStoryForeignKeyIntegrity(db as any, 'test')).not.toThrow();
    });

    it('should throw when FK integrity is violated', () => {
      // Insert a beat referencing a non-existent scene (bypass FK check temporarily)
      const db2 = db as any;
      db2.prepare('PRAGMA foreign_keys = OFF').run();
      db2
        .prepare(
          `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at)
         VALUES ('orphan-beat', '${SOURCE_PROJECT_ID}', 'non-existent-scene', 'ACTION', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2.prepare('PRAGMA foreign_keys = ON').run();

      expect(() => verifyStoryForeignKeyIntegrity(db as any, 'test')).toThrow(
        /FK integrity check failed/,
      );
    });
  });

  // ========================================================================
  // StoryCloneContributor
  // ========================================================================

  describe('StoryCloneContributor', () => {
    const contributor = new StoryCloneContributor();

    describe('contributeClone', () => {
      it('should delete soft-deleted stories and their cascaded data', async () => {
        const db2 = db as any;
        const now = "datetime('now')";

        // Create active story
        db2
          .prepare(
            `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at) VALUES ('active-story', '${SOURCE_PROJECT_ID}', 'Active', 0, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at) VALUES ('active-act', '${SOURCE_PROJECT_ID}', 'active-story', 0, ${now}, ${now})`,
          )
          .run();

        // Create soft-deleted story (deleted_at IS NOT NULL)
        db2
          .prepare(
            `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at, deleted_at) VALUES ('deleted-story', '${SOURCE_PROJECT_ID}', 'Deleted', 1, ${now}, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at) VALUES ('deleted-act', '${SOURCE_PROJECT_ID}', 'deleted-story', 0, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at) VALUES ('deleted-seq', '${SOURCE_PROJECT_ID}', 'deleted-act', 0, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at) VALUES ('deleted-scene', '${SOURCE_PROJECT_ID}', 'deleted-seq', 0, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at) VALUES ('deleted-beat', '${SOURCE_PROJECT_ID}', 'deleted-scene', 'ACTION', 0, ${now}, ${now})`,
          )
          .run();
        db2
          .prepare(
            `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at) VALUES ('deleted-ref', '${SOURCE_PROJECT_ID}', 'deleted-scene', 'char-1', ${now}, ${now})`,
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

        // Active story should still exist
        const activeStory = db2.prepare("SELECT * FROM t_story WHERE id = 'active-story'").get();
        expect(activeStory).toBeDefined();

        // Soft-deleted story and all its children should be gone
        const deletedStory = db2.prepare("SELECT * FROM t_story WHERE id = 'deleted-story'").get();
        expect(deletedStory).toBeUndefined();
        const deletedAct = db2.prepare("SELECT * FROM t_story_act WHERE id = 'deleted-act'").get();
        expect(deletedAct).toBeUndefined();
        const deletedSeq = db2
          .prepare("SELECT * FROM t_story_sequence WHERE id = 'deleted-seq'")
          .get();
        expect(deletedSeq).toBeUndefined();
        const deletedScene = db2
          .prepare("SELECT * FROM t_story_scene WHERE id = 'deleted-scene'")
          .get();
        expect(deletedScene).toBeUndefined();
        const deletedBeat = db2
          .prepare("SELECT * FROM t_story_beat WHERE id = 'deleted-beat'")
          .get();
        expect(deletedBeat).toBeUndefined();
        const deletedRef = db2
          .prepare("SELECT * FROM t_scene_character_reference WHERE id = 'deleted-ref'")
          .get();
        expect(deletedRef).toBeUndefined();
      });
    });

    describe('remapProjectReferences', () => {
      it('should remap project IDs and generate new entity IDs', async () => {
        // In a real clone, the target DB is a COPY of the source DB,
        // so it only contains the source project's data.
        // We simulate this by only having SOURCE project data.
        buildFullHierarchy(db, SOURCE_PROJECT_ID);

        // Run remapProjectReferences (remaps SOURCE → TARGET project ID + new entity IDs)
        await contributor.remapProjectReferences(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, db as any);

        // Verify all story data now belongs to TARGET project
        const db2 = db as any;
        const stories = db2
          .prepare(`SELECT id FROM t_story WHERE project_id = '${TARGET_PROJECT_ID}'`)
          .all() as Array<{ id: string }>;
        expect(stories.length).toBe(1);
        expect(stories[0]!.id).not.toBe('story-1');

        // No data should remain for SOURCE project
        const sourceStories = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_story WHERE project_id = '${SOURCE_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(sourceStories.count).toBe(0);

        // Verify FK integrity (no orphans)
        expect(() => verifyStoryForeignKeyIntegrity(db as any, 'cloneRemap')).not.toThrow();
      });

      it('clears m15/m16 exchange staging rows before remapping so cloning works cleanly', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);
        const db2 = db as any;
        const now = "datetime('now')";
        db2.prepare(
          `INSERT INTO t_gemini_exchange_reply
            (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json, submission_markdown, updated_at)
           VALUES ('story-1', 'req-1', 'rep-1', 'fp-1', '[]', '{}', '{}', NULL, ${now})`,
        ).run();
        db2.prepare(
          `INSERT INTO t_creative_exchange_candidate
            (id, story_id, request_id, reply_id, fingerprint, base_revision, payload_json, created_at)
           VALUES ('cand-1', 'story-1', 'req-1', 'rep-2', 'fp-2', 1, '{}', ${now})`,
        ).run();

        await contributor.contributeClone(
          SOURCE_PROJECT_ID,
          '/src',
          TARGET_PROJECT_ID,
          '/tgt',
          db as any,
        );
        await contributor.remapProjectReferences(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, db as any);

        expect((db2.prepare('SELECT COUNT(*) as c FROM t_gemini_exchange_reply').get() as { c: number }).c).toBe(0);
        expect((db2.prepare('SELECT COUNT(*) as c FROM t_creative_exchange_candidate').get() as { c: number }).c).toBe(0);
        expect(() => verifyStoryForeignKeyIntegrity(db as any, 'cloneWithExchange')).not.toThrow();
      });
    });

    describe('validateClone', () => {
      it('should return true for valid cloned data', async () => {
        buildFullHierarchy(db, TARGET_PROJECT_ID);
        const result = await contributor.validateClone(TARGET_PROJECT_ID, '/tgt', db as any);
        expect(result).toBe(true);
      });

      it('should return true even with empty story data', async () => {
        const result = await contributor.validateClone(TARGET_PROJECT_ID, '/tgt', db as any);
        expect(result).toBe(true);
      });
    });
  });

  // ========================================================================
  // StoryRestoreContributor
  // ========================================================================

  describe('StoryRestoreContributor', () => {
    const contributor = new StoryRestoreContributor();

    describe('contributeRestore', () => {
      it('should complete without error for valid data', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);
        await expect(
          contributor.contributeRestore(SOURCE_PROJECT_ID, '/root', '/staging', db as any),
        ).resolves.toBeUndefined();
      });
    });

    describe('validateRestore', () => {
      it('should return true for valid restored data', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);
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
  // StoryImportContributor
  // ========================================================================

  describe('StoryImportContributor', () => {
    const contributor = new StoryImportContributor();

    describe('contributeImport', () => {
      it('should remap project IDs and generate new entity IDs', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);

        // Run contributeImport (remaps SOURCE → TARGET project IDs + new entity IDs)
        await contributor.contributeImport(
          SOURCE_PROJECT_ID,
          TARGET_PROJECT_ID,
          '/root',
          db as any,
        );

        // Verify all story data now belongs to TARGET project
        const db2 = db as any;
        const stories = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_story WHERE project_id = '${TARGET_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(stories.count).toBe(1);

        const sourceStories = db2
          .prepare(
            `SELECT COUNT(*) as count FROM t_story WHERE project_id = '${SOURCE_PROJECT_ID}'`,
          )
          .get() as { count: number };
        expect(sourceStories.count).toBe(0);

        // Verify FK integrity
        expect(() => verifyStoryForeignKeyIntegrity(db as any, 'importRemap')).not.toThrow();
      });

      it('clears m15/m16 exchange staging rows during prepareImport and contributeImport', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);
        const db2 = db as any;
        const now = "datetime('now')";
        db2.prepare(
          `INSERT INTO t_gemini_exchange_reply
            (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json, submission_markdown, updated_at)
           VALUES ('story-1', 'req-1', 'rep-1', 'fp-1', '[]', '{}', '{}', NULL, ${now})`,
        ).run();
        db2.prepare(
          `INSERT INTO t_creative_exchange_candidate
            (id, story_id, request_id, reply_id, fingerprint, base_revision, payload_json, created_at)
           VALUES ('cand-1', 'story-1', 'req-1', 'rep-2', 'fp-2', 1, '{}', ${now})`,
        ).run();

        await contributor.prepareImport(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, db as any);
        await contributor.contributeImport(SOURCE_PROJECT_ID, TARGET_PROJECT_ID, '/root', db as any);

        expect((db2.prepare('SELECT COUNT(*) as c FROM t_gemini_exchange_reply').get() as { c: number }).c).toBe(0);
        expect((db2.prepare('SELECT COUNT(*) as c FROM t_creative_exchange_candidate').get() as { c: number }).c).toBe(0);
        expect(() => verifyStoryForeignKeyIntegrity(db as any, 'importWithExchange')).not.toThrow();
      });

      it('should generate new UUIDs for all entities (no original IDs remain)', async () => {
        buildFullHierarchy(db, SOURCE_PROJECT_ID);

        await contributor.contributeImport(
          SOURCE_PROJECT_ID,
          TARGET_PROJECT_ID,
          '/root',
          db as any,
        );

        const db2 = db as any;
        // Check that original IDs no longer exist
        const originalIds = ['story-1', 'act-1', 'seq-1', 'scene-1', 'beat-1', 'ref-1'];
        for (const id of originalIds) {
          // Search across all story tables
          const inStory = db2.prepare(`SELECT COUNT(*) as c FROM t_story WHERE id = ?`).get(id) as {
            c: number;
          };
          const inAct = db2
            .prepare(`SELECT COUNT(*) as c FROM t_story_act WHERE id = ?`)
            .get(id) as { c: number };
          const inSeq = db2
            .prepare(`SELECT COUNT(*) as c FROM t_story_sequence WHERE id = ?`)
            .get(id) as { c: number };
          const inScene = db2
            .prepare(`SELECT COUNT(*) as c FROM t_story_scene WHERE id = ?`)
            .get(id) as { c: number };
          const inBeat = db2
            .prepare(`SELECT COUNT(*) as c FROM t_story_beat WHERE id = ?`)
            .get(id) as { c: number };
          const inRef = db2
            .prepare(`SELECT COUNT(*) as c FROM t_scene_character_reference WHERE id = ?`)
            .get(id) as { c: number };
          expect(inStory.c + inAct.c + inSeq.c + inScene.c + inBeat.c + inRef.c).toBe(0);
        }
      });
    });

    describe('validateImport', () => {
      it('should return true for valid imported data', async () => {
        buildFullHierarchy(db, TARGET_PROJECT_ID);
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

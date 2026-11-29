/**
 * FK Integration Tests (M06-22)
 *
 * Verifies SQL-level foreign key constraints and cascade deletes.
 * StoryService implements application-level cascade deletes, but the DDL
 * also defines FK constraints with ON DELETE CASCADE as a safety net.
 *
 * These tests verify:
 * 1. PRAGMA foreign_keys = ON is enabled
 * 2. SQL-level FK constraints prevent orphaned records
 * 3. SQL-level CASCADE DELETE works when parent is deleted directly
 * 4. UNIQUE constraint on (scene_id, character_id) prevents duplicates
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';

const PROJECT_ID = 'proj-fk-test-001';

describe('FK Integration Tests', () => {
  let db: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'FK Test Project');
  });

  // ========================================================================
  // PRAGMA foreign_keys
  // ========================================================================

  describe('PRAGMA foreign_keys', () => {
    it('should have foreign_keys enabled by default', () => {
      const row = db.prepare('PRAGMA foreign_keys').all();
      expect(row[0]!['foreign_keys']).toBe(1);
    });
  });

  // ========================================================================
  // Story → Project FK
  // ========================================================================

  describe('Story → Project FK', () => {
    it('should prevent inserting story with non-existent project', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
           VALUES ('story-001', 'non-existent-project', 'Test', 0, datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete stories when project is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-001', '${PROJECT_ID}', 'Test', 0, datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the project
      db2.prepare(`DELETE FROM t_project WHERE id = ?`).run(PROJECT_ID);

      // Story should be cascade-deleted
      const story = db2.prepare(`SELECT * FROM t_story WHERE id = 'story-001'`).get();
      expect(story).toBeUndefined();
    });
  });

  // ========================================================================
  // Act → Story FK
  // ========================================================================

  describe('Act → Story FK', () => {
    let storyId: string;

    beforeEach(() => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-act-fk', '${PROJECT_ID}', 'FK Test Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      storyId = 'story-act-fk';
    });

    it('should prevent inserting act with non-existent story', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
           VALUES ('act-001', '${PROJECT_ID}', 'non-existent-story', 0, datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete acts when story is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-001', '${PROJECT_ID}', '${storyId}', 0, datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the story directly via SQL
      db2.prepare(`DELETE FROM t_story WHERE id = ?`).run(storyId);

      // Act should be cascade-deleted
      const act = db2.prepare(`SELECT * FROM t_story_act WHERE id = 'act-001'`).get();
      expect(act).toBeUndefined();
    });
  });

  // ========================================================================
  // Sequence → Act FK
  // ========================================================================

  describe('Sequence → Act FK', () => {
    let actId: string;

    beforeEach(() => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-seq-fk', '${PROJECT_ID}', 'FK Test Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-seq-fk', '${PROJECT_ID}', 'story-seq-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      actId = 'act-seq-fk';
    });

    it('should prevent inserting sequence with non-existent act', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
           VALUES ('seq-001', '${PROJECT_ID}', 'non-existent-act', 0, datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete sequences when act is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
         VALUES ('seq-001', '${PROJECT_ID}', '${actId}', 0, datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the act directly via SQL
      db2.prepare(`DELETE FROM t_story_act WHERE id = ?`).run(actId);

      // Sequence should be cascade-deleted
      const seq = db2.prepare(`SELECT * FROM t_story_sequence WHERE id = 'seq-001'`).get();
      expect(seq).toBeUndefined();
    });
  });

  // ========================================================================
  // Scene → Sequence FK
  // ========================================================================

  describe('Scene → Sequence FK', () => {
    let sequenceId: string;

    beforeEach(() => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-scene-fk', '${PROJECT_ID}', 'FK Test Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-scene-fk', '${PROJECT_ID}', 'story-scene-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
         VALUES ('seq-scene-fk', '${PROJECT_ID}', 'act-scene-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      sequenceId = 'seq-scene-fk';
    });

    it('should prevent inserting scene with non-existent sequence', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
           VALUES ('scene-001', '${PROJECT_ID}', 'non-existent-seq', 0, datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete scenes when sequence is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
         VALUES ('scene-001', '${PROJECT_ID}', '${sequenceId}', 0, datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the sequence directly via SQL
      db2.prepare(`DELETE FROM t_story_sequence WHERE id = ?`).run(sequenceId);

      // Scene should be cascade-deleted
      const scene = db2.prepare(`SELECT * FROM t_story_scene WHERE id = 'scene-001'`).get();
      expect(scene).toBeUndefined();
    });
  });

  // ========================================================================
  // Beat → Scene FK
  // ========================================================================

  describe('Beat → Scene FK', () => {
    let sceneId: string;

    beforeEach(() => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-beat-fk', '${PROJECT_ID}', 'FK Test Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-beat-fk', '${PROJECT_ID}', 'story-beat-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
         VALUES ('seq-beat-fk', '${PROJECT_ID}', 'act-beat-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
         VALUES ('scene-beat-fk', '${PROJECT_ID}', 'seq-beat-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      sceneId = 'scene-beat-fk';
    });

    it('should prevent inserting beat with non-existent scene', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at)
           VALUES ('beat-001', '${PROJECT_ID}', 'non-existent-scene', 'ACTION', 0, datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete beats when scene is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at)
         VALUES ('beat-001', '${PROJECT_ID}', '${sceneId}', 'ACTION', 0, datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the scene directly via SQL
      db2.prepare(`DELETE FROM t_story_scene WHERE id = ?`).run(sceneId);

      // Beat should be cascade-deleted
      const beat = db2.prepare(`SELECT * FROM t_story_beat WHERE id = 'beat-001'`).get();
      expect(beat).toBeUndefined();
    });
  });

  // ========================================================================
  // SceneCharacterReference → Scene FK + UNIQUE constraint
  // ========================================================================

  describe('SceneCharacterReference FK + UNIQUE', () => {
    let sceneId: string;

    beforeEach(() => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-charref-fk', '${PROJECT_ID}', 'FK Test Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-charref-fk', '${PROJECT_ID}', 'story-charref-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
         VALUES ('seq-charref-fk', '${PROJECT_ID}', 'act-charref-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
         VALUES ('scene-charref-fk', '${PROJECT_ID}', 'seq-charref-fk', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      sceneId = 'scene-charref-fk';
    });

    it('should prevent inserting character ref with non-existent scene', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
           VALUES ('ref-001', '${PROJECT_ID}', 'non-existent-scene', 'char-001', datetime('now'), datetime('now'))`,
        ).run();
      }).toThrow(/FOREIGN KEY/);
    });

    it('should cascade delete character refs when scene is deleted', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the scene directly via SQL
      db2.prepare(`DELETE FROM t_story_scene WHERE id = ?`).run(sceneId);

      // Character reference should be cascade-deleted
      const ref = db2
        .prepare(`SELECT * FROM t_scene_character_reference WHERE id = 'ref-001'`)
        .get();
      expect(ref).toBeUndefined();
    });

    it('should prevent duplicate scene-character binding (UNIQUE constraint)', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', datetime('now'), datetime('now'))`,
        )
        .run();

      // Attempt to insert duplicate (same scene_id + character_id)
      expect(() => {
        db2
          .prepare(
            `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
           VALUES ('ref-002', '${PROJECT_ID}', '${sceneId}', 'char-001', datetime('now'), datetime('now'))`,
          )
          .run();
      }).toThrow(/UNIQUE/);
    });

    it('should allow same character in different scenes', () => {
      const db2 = db as any;
      // Create a second scene
      db2
        .prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
         VALUES ('scene-charref-fk-2', '${PROJECT_ID}', 'seq-charref-fk', 1, datetime('now'), datetime('now'))`,
        )
        .run();

      // Insert same character in both scenes — should succeed
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', datetime('now'), datetime('now'))`,
        )
        .run();

      expect(() => {
        db2
          .prepare(
            `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
           VALUES ('ref-002', '${PROJECT_ID}', 'scene-charref-fk-2', 'char-001', datetime('now'), datetime('now'))`,
          )
          .run();
      }).not.toThrow();
    });

    it('should allow different characters in same scene', () => {
      const db2 = db as any;
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
         VALUES ('ref-001', '${PROJECT_ID}', '${sceneId}', 'char-001', datetime('now'), datetime('now'))`,
        )
        .run();

      expect(() => {
        db2
          .prepare(
            `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
           VALUES ('ref-002', '${PROJECT_ID}', '${sceneId}', 'char-002', datetime('now'), datetime('now'))`,
          )
          .run();
      }).not.toThrow();
    });
  });

  // ========================================================================
  // Full hierarchy cascade delete
  // ========================================================================

  describe('Full hierarchy cascade delete', () => {
    it('should cascade delete entire hierarchy when project is deleted', () => {
      const db2 = db as any;
      // Build full hierarchy
      db2
        .prepare(
          `INSERT INTO t_story (id, project_id, title, sort_order, created_at, updated_at)
         VALUES ('story-hier', '${PROJECT_ID}', 'Hierarchy Story', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_act (id, project_id, story_id, sort_order, created_at, updated_at)
         VALUES ('act-hier', '${PROJECT_ID}', 'story-hier', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_sequence (id, project_id, act_id, sort_order, created_at, updated_at)
         VALUES ('seq-hier', '${PROJECT_ID}', 'act-hier', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_scene (id, project_id, sequence_id, sort_order, created_at, updated_at)
         VALUES ('scene-hier', '${PROJECT_ID}', 'seq-hier', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type, sort_order, created_at, updated_at)
         VALUES ('beat-hier', '${PROJECT_ID}', 'scene-hier', 'ACTION', 0, datetime('now'), datetime('now'))`,
        )
        .run();
      db2
        .prepare(
          `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, created_at, updated_at)
         VALUES ('ref-hier', '${PROJECT_ID}', 'scene-hier', 'char-hier', datetime('now'), datetime('now'))`,
        )
        .run();

      // Delete the project — should cascade through all tables
      db2.prepare(`DELETE FROM t_project WHERE id = ?`).run(PROJECT_ID);

      // All records should be cascade-deleted
      expect(db2.prepare(`SELECT COUNT(*) as count FROM t_story`).get()?.count ?? 0).toBe(0);
      expect(db2.prepare(`SELECT COUNT(*) as count FROM t_story_act`).get()?.count ?? 0).toBe(0);
      expect(db2.prepare(`SELECT COUNT(*) as count FROM t_story_sequence`).get()?.count ?? 0).toBe(
        0,
      );
      expect(db2.prepare(`SELECT COUNT(*) as count FROM t_story_scene`).get()?.count ?? 0).toBe(0);
      expect(db2.prepare(`SELECT COUNT(*) as count FROM t_story_beat`).get()?.count ?? 0).toBe(0);
      expect(
        db2.prepare(`SELECT COUNT(*) as count FROM t_scene_character_reference`).get()?.count ?? 0,
      ).toBe(0);
    });
  });
});

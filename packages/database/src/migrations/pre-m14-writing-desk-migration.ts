import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 DEC-01 + G-11: the Writing Desk domain (professional design document
 * `docs/pre-m14/PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`).
 *
 * Six tables, every row owned by one Story (= the 作品) of one Project:
 *   t_wd_world_entry / t_wd_world_link   世界规则, 阵营 / 组织, background setting; members and places
 *   t_wd_event / t_wd_event_link         故事事件 with links to scenes, beats and characters
 *   t_wd_arc_point                       角色状态变化 (dramatic state changes of a character)
 *   t_wd_note                            资料, 评论 / 备注, continuity observations, saved analysis
 *
 * `status` (CANONICAL / DRAFT / SUPERSEDED) and `origin` (USER / IMPORTED / AI_SUGGESTION) keep
 * confirmed story canon apart from drafts and generated suggestions; the CHECK constraint makes
 * it impossible to store an AI suggestion as canon without an explicit confirmation timestamp.
 *
 * Backward compatibility: only new tables. No existing table, column, constraint or row changes;
 * nothing is backfilled. The prefix `t_wd_` is deliberate: the sealed M05 / M06 down-migration
 * checks look at the `t_character%` and `t_story%` families.
 *
 * Integrity: link targets are real foreign keys with cascade (a link disappears with its target),
 * except beats and character states, which are handled by two triggers (see the comment below);
 * optional references of an arc point and the anchor of a note fall back to NULL, so no content is
 * lost when a scene, event or character is removed. Asset attachments are Asset Engine references
 * (`t_asset_reference`, target type STORY_NOTE) and are not part of this migration.
 */
export const PRE_M14_WRITING_DESK_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_g11_writing_desk_domain',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Pre-M14 DEC-01 + G-11: Writing Desk world, event, arc-point and note entities',
  up: `
    CREATE TABLE t_wd_world_entry (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('RULE', 'FACTION', 'SETTING')),
      title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
      body TEXT CHECK (body IS NULL OR length(body) <= 20000),
      subtype TEXT CHECK (subtype IS NULL OR length(subtype) <= 100),
      status TEXT NOT NULL DEFAULT 'CANONICAL'
        CHECK (status IN ('CANONICAL', 'DRAFT', 'SUPERSEDED')),
      origin TEXT NOT NULL DEFAULT 'USER'
        CHECK (origin IN ('USER', 'IMPORTED', 'AI_SUGGESTION')),
      confirmed_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (origin <> 'AI_SUGGESTION' OR status <> 'CANONICAL' OR confirmed_at IS NOT NULL)
    );
    CREATE INDEX idx_wd_world_story ON t_wd_world_entry(story_id, kind, sort_order);
    CREATE INDEX idx_wd_world_project ON t_wd_world_entry(project_id);

    CREATE TABLE t_wd_world_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      entry_id TEXT NOT NULL REFERENCES t_wd_world_entry(id) ON DELETE CASCADE,
      character_id TEXT REFERENCES t_character(id) ON DELETE CASCADE,
      location_id TEXT REFERENCES t_location(id) ON DELETE CASCADE,
      role TEXT CHECK (role IS NULL OR length(role) <= 100),
      created_at TEXT NOT NULL,
      CHECK ((character_id IS NOT NULL) + (location_id IS NOT NULL) = 1)
    );
    CREATE UNIQUE INDEX uq_wd_world_link_character
      ON t_wd_world_link(entry_id, character_id) WHERE character_id IS NOT NULL;
    CREATE UNIQUE INDEX uq_wd_world_link_location
      ON t_wd_world_link(entry_id, location_id) WHERE location_id IS NOT NULL;
    CREATE INDEX idx_wd_world_link_entry ON t_wd_world_link(entry_id);

    CREATE TABLE t_wd_event (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
      description TEXT CHECK (description IS NULL OR length(description) <= 20000),
      consequences TEXT CHECK (consequences IS NULL OR length(consequences) <= 20000),
      time_label TEXT CHECK (time_label IS NULL OR length(time_label) <= 100),
      chrono_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CANONICAL'
        CHECK (status IN ('CANONICAL', 'DRAFT', 'SUPERSEDED')),
      origin TEXT NOT NULL DEFAULT 'USER'
        CHECK (origin IN ('USER', 'IMPORTED', 'AI_SUGGESTION')),
      confirmed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (origin <> 'AI_SUGGESTION' OR status <> 'CANONICAL' OR confirmed_at IS NOT NULL)
    );
    CREATE INDEX idx_wd_event_story ON t_wd_event(story_id, chrono_order);
    CREATE INDEX idx_wd_event_project ON t_wd_event(project_id);

    CREATE TABLE t_wd_event_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL REFERENCES t_wd_event(id) ON DELETE CASCADE,
      scene_id TEXT,
      beat_id TEXT,
      character_id TEXT REFERENCES t_character(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      CHECK ((scene_id IS NOT NULL) + (beat_id IS NOT NULL) + (character_id IS NOT NULL) = 1)
    );
    CREATE UNIQUE INDEX uq_wd_event_link_scene
      ON t_wd_event_link(event_id, scene_id) WHERE scene_id IS NOT NULL;
    CREATE UNIQUE INDEX uq_wd_event_link_beat
      ON t_wd_event_link(event_id, beat_id) WHERE beat_id IS NOT NULL;
    CREATE UNIQUE INDEX uq_wd_event_link_character
      ON t_wd_event_link(event_id, character_id) WHERE character_id IS NOT NULL;
    CREATE INDEX idx_wd_event_link_event ON t_wd_event_link(event_id);

    CREATE TABLE t_wd_arc_point (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL REFERENCES t_character(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES t_wd_event(id) ON DELETE SET NULL,
      scene_id TEXT,
      relation_id TEXT REFERENCES t_char_relation(id) ON DELETE SET NULL,
      character_state_id TEXT,
      dimension TEXT NOT NULL DEFAULT 'OTHER'
        CHECK (dimension IN ('EMOTION', 'GOAL', 'BELIEF', 'RELATIONSHIP', 'STATUS', 'PHYSICAL', 'OTHER')),
      label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 200),
      description TEXT CHECK (description IS NULL OR length(description) <= 20000),
      ordinal INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CANONICAL'
        CHECK (status IN ('CANONICAL', 'DRAFT', 'SUPERSEDED')),
      origin TEXT NOT NULL DEFAULT 'USER'
        CHECK (origin IN ('USER', 'IMPORTED', 'AI_SUGGESTION')),
      confirmed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (origin <> 'AI_SUGGESTION' OR status <> 'CANONICAL' OR confirmed_at IS NOT NULL)
    );
    CREATE INDEX idx_wd_arc_story_character ON t_wd_arc_point(story_id, character_id, ordinal);
    CREATE INDEX idx_wd_arc_project ON t_wd_arc_point(project_id);

    CREATE TABLE t_wd_note (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('RESEARCH', 'NOTE', 'COMMENT', 'CONTINUITY', 'ANALYSIS')),
      title TEXT CHECK (title IS NULL OR length(title) <= 200),
      body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 50000),
      origin TEXT NOT NULL DEFAULT 'USER'
        CHECK (origin IN ('USER', 'IMPORTED', 'AI_SUGGESTION')),
      resolved_at TEXT,
      scene_id TEXT,
      beat_id TEXT,
      character_id TEXT REFERENCES t_character(id) ON DELETE SET NULL,
      world_entry_id TEXT REFERENCES t_wd_world_entry(id) ON DELETE SET NULL,
      event_id TEXT REFERENCES t_wd_event(id) ON DELETE SET NULL,
      script_document_id TEXT REFERENCES t_script_document(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (
        (scene_id IS NOT NULL) + (beat_id IS NOT NULL) + (character_id IS NOT NULL) +
        (world_entry_id IS NOT NULL) + (event_id IS NOT NULL) + (script_document_id IS NOT NULL) <= 1
      )
    );
    CREATE INDEX idx_wd_note_story ON t_wd_note(story_id, kind, created_at);
    CREATE INDEX idx_wd_note_project ON t_wd_note(project_id);

    -- beat_id, scene_id and character_state_id are NOT foreign keys on purpose: the sealed M05 / M06
    -- down migrations drop t_character_state, t_story_beat and t_story_scene before their other
    -- tables, and a table that still references an already dropped parent makes SQLite refuse the
    -- next drop. The clean-up a foreign key would do is done by these triggers.
    -- The same clean-up a foreign key would do is done by these triggers.
    CREATE TRIGGER trg_wd_beat_deleted
    AFTER DELETE ON t_story_beat
    BEGIN
      DELETE FROM t_wd_event_link WHERE beat_id = OLD.id;
      UPDATE t_wd_note SET beat_id = NULL WHERE beat_id = OLD.id;
    END;

    CREATE TRIGGER trg_wd_scene_deleted
    AFTER DELETE ON t_story_scene
    BEGIN
      DELETE FROM t_wd_event_link WHERE scene_id = OLD.id;
      UPDATE t_wd_arc_point SET scene_id = NULL WHERE scene_id = OLD.id;
      UPDATE t_wd_note SET scene_id = NULL WHERE scene_id = OLD.id;
    END;

    CREATE TRIGGER trg_wd_state_deleted
    AFTER DELETE ON t_character_state
    BEGIN
      UPDATE t_wd_arc_point SET character_state_id = NULL WHERE character_state_id = OLD.id;
    END;
  `,
  down: `
    DROP TRIGGER IF EXISTS trg_wd_state_deleted;
    DROP TRIGGER IF EXISTS trg_wd_scene_deleted;
    DROP TRIGGER IF EXISTS trg_wd_beat_deleted;
    DROP TABLE IF EXISTS t_wd_note;
    DROP TABLE IF EXISTS t_wd_arc_point;
    DROP TABLE IF EXISTS t_wd_event_link;
    DROP TABLE IF EXISTS t_wd_event;
    DROP TABLE IF EXISTS t_wd_world_link;
    DROP TABLE IF EXISTS t_wd_world_entry;
  `,
};

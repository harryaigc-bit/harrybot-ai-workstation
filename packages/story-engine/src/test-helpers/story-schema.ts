/**
 * Story Test Schema
 *
 * DDL for all 6 story tables used in tests.
 * Mirrors the M06 Story Engine migration (builtin-migrations.ts).
 */

import type { BetterSqlite3Database } from './sqlite-adapter';

/** Create the t_project table (required FK parent) */
export function createProjectTable(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id              TEXT PRIMARY KEY NOT NULL,
      name            TEXT NOT NULL,
      type            TEXT NOT NULL,
      description     TEXT,
      aspect_ratio    TEXT,
      resolution_width  INTEGER,
      resolution_height INTEGER,
      target_duration_sec INTEGER,
      target_episode_count INTEGER,
      storage_path    TEXT NOT NULL,
      project_format_version INTEGER NOT NULL DEFAULT 1,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      last_opened_at  TEXT,
      archived_at     TEXT,
      deleted_at      TEXT
    );
  `);
}

/** Insert a test project row */
export function insertTestProject(
  db: BetterSqlite3Database,
  id: string,
  name = 'Test Project',
): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', '/test/path')`,
  ).run(id, name);
}

/** Create all 6 story tables */
export function createStoryTables(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_story (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      title           TEXT NOT NULL,
      logline         TEXT,
      synopsis        TEXT,
      genre           TEXT,
      tone            TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_story_project ON t_story(project_id);
    CREATE INDEX IF NOT EXISTS idx_story_sort ON t_story(project_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_story_deleted ON t_story(deleted_at);

    CREATE TABLE IF NOT EXISTS t_story_act (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      story_id        TEXT NOT NULL,
      title           TEXT,
      summary         TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (story_id) REFERENCES t_story(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_act_project ON t_story_act(project_id);
    CREATE INDEX IF NOT EXISTS idx_act_story ON t_story_act(story_id);
    CREATE INDEX IF NOT EXISTS idx_act_sort ON t_story_act(story_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_act_deleted ON t_story_act(deleted_at);

    CREATE TABLE IF NOT EXISTS t_story_sequence (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      act_id          TEXT NOT NULL,
      title           TEXT,
      summary         TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (act_id) REFERENCES t_story_act(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_seq_project ON t_story_sequence(project_id);
    CREATE INDEX IF NOT EXISTS idx_seq_act ON t_story_sequence(act_id);
    CREATE INDEX IF NOT EXISTS idx_seq_sort ON t_story_sequence(act_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_seq_deleted ON t_story_sequence(deleted_at);

    CREATE TABLE IF NOT EXISTS t_story_scene (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      sequence_id     TEXT NOT NULL,
      title           TEXT,
      location        TEXT,
      location_id     TEXT,
      time_of_day     TEXT,
      summary         TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (sequence_id) REFERENCES t_story_sequence(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_scene_project ON t_story_scene(project_id);
    CREATE INDEX IF NOT EXISTS idx_scene_sequence ON t_story_scene(sequence_id);
    CREATE INDEX IF NOT EXISTS idx_scene_sort ON t_story_scene(sequence_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_scene_deleted ON t_story_scene(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_scene_location ON t_story_scene(location_id);

    CREATE TABLE IF NOT EXISTS t_story_beat (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      scene_id        TEXT NOT NULL,
      beat_type       TEXT NOT NULL,
      content         TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (scene_id) REFERENCES t_story_scene(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_beat_project ON t_story_beat(project_id);
    CREATE INDEX IF NOT EXISTS idx_beat_scene ON t_story_beat(scene_id);
    CREATE INDEX IF NOT EXISTS idx_beat_sort ON t_story_beat(scene_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_beat_deleted ON t_story_beat(deleted_at);

    CREATE TABLE IF NOT EXISTS t_scene_character_reference (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      scene_id        TEXT NOT NULL,
      character_id    TEXT NOT NULL,
      role            TEXT,
      note            TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (scene_id) REFERENCES t_story_scene(id) ON DELETE CASCADE,
      UNIQUE (scene_id, character_id)
    );
    CREATE INDEX IF NOT EXISTS idx_scene_char_project ON t_scene_character_reference(project_id);
    CREATE INDEX IF NOT EXISTS idx_scene_char_scene ON t_scene_character_reference(scene_id);
    CREATE INDEX IF NOT EXISTS idx_scene_char_character ON t_scene_character_reference(character_id);
    CREATE INDEX IF NOT EXISTS idx_scene_char_deleted ON t_scene_character_reference(deleted_at);
  `);
}

/**
 * Character Test Schema
 *
 * DDL for all 5 character tables used in tests.
 * Mirrors the migration script for M05 Character Engine.
 */

import type { BetterSqlite3Database } from './sqlite-adapter';

/** Create all character tables in the test database */
export function createCharacterTables(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_character_collection (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      name            TEXT NOT NULL,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (project_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_char_coll_project ON t_character_collection(project_id);
    CREATE INDEX IF NOT EXISTS idx_char_coll_sort ON t_character_collection(project_id, sort_order);

    CREATE TABLE IF NOT EXISTS t_character (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      collection_id   TEXT NOT NULL,
      name            TEXT NOT NULL,
      aliases         TEXT,
      role_label      TEXT,
      default_state_id TEXT NOT NULL,
      archive_status  TEXT NOT NULL DEFAULT 'ACTIVE',
      archived_at     TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (collection_id) REFERENCES t_character_collection(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_char_project ON t_character(project_id);
    CREATE INDEX IF NOT EXISTS idx_char_collection ON t_character(collection_id);
    CREATE INDEX IF NOT EXISTS idx_char_archive ON t_character(archive_status);
    CREATE INDEX IF NOT EXISTS idx_char_project_collection ON t_character(project_id, collection_id);
    CREATE INDEX IF NOT EXISTS idx_char_project_archive ON t_character(project_id, archive_status);
    CREATE INDEX IF NOT EXISTS idx_char_name ON t_character(name);

    CREATE TABLE IF NOT EXISTS t_character_state (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      character_id    TEXT NOT NULL,
      name            TEXT NOT NULL,
      age_label       TEXT,
      aliases_override TEXT,
      birth_date_override TEXT,
      birthplace_override TEXT,
      core_biography_override TEXT,
      core_personality_override TEXT,
      base_speech_style_override TEXT,
      base_behavior_habits_override TEXT,
      background_story_override TEXT,
      general_notes_override TEXT,
      base_relationship_notes_override TEXT,
      base_voice_reference_override TEXT,
      visual_metadata TEXT,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (character_id) REFERENCES t_character(id) ON DELETE CASCADE,
      UNIQUE (character_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_char_state_character ON t_character_state(character_id);
    CREATE INDEX IF NOT EXISTS idx_char_state_project ON t_character_state(project_id);

    -- M14 C-1 动作联动 (mirrors the migration)
    CREATE TABLE IF NOT EXISTS t_char_action_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      state_id TEXT NOT NULL REFERENCES t_character_state(id) ON DELETE CASCADE,
      action_id TEXT NOT NULL CHECK (length(action_id) BETWEEN 1 AND 100),
      action_name TEXT NOT NULL CHECK (length(action_name) BETWEEN 1 AND 200),
      category TEXT CHECK (category IS NULL OR length(category) <= 100),
      body_region TEXT CHECK (body_region IS NULL OR length(body_region) <= 100),
      prompt_description TEXT CHECK (prompt_description IS NULL OR length(prompt_description) <= 1000),
      created_at TEXT NOT NULL,
      UNIQUE (state_id, action_id)
    );

    -- M14 C-2 (mirrors the migration)
    CREATE TABLE IF NOT EXISTS t_char_collection_scope (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      collection_id TEXT NOT NULL UNIQUE REFERENCES t_character_collection(id) ON DELETE CASCADE,
      platform TEXT NOT NULL CHECK (platform IN ('MOVIE', 'SHORT_DRAMA')),
      created_at TEXT NOT NULL
    );

    -- M14 C-1 (mirrors the migration; the test schema has no project table, hence no project key)
    CREATE TABLE IF NOT EXISTS t_char_profile (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      state_id TEXT NOT NULL UNIQUE REFERENCES t_character_state(id) ON DELETE CASCADE,
      gender TEXT CHECK (gender IS NULL OR length(gender) <= 100),
      identity TEXT CHECK (identity IS NULL OR length(identity) <= 200),
      height TEXT CHECK (height IS NULL OR length(height) <= 100),
      body_type TEXT CHECK (body_type IS NULL OR length(body_type) <= 100),
      skin_tone TEXT CHECK (skin_tone IS NULL OR length(skin_tone) <= 100),
      hair_style TEXT CHECK (hair_style IS NULL OR length(hair_style) <= 200),
      hair_color TEXT CHECK (hair_color IS NULL OR length(hair_color) <= 100),
      face TEXT CHECK (face IS NULL OR length(face) <= 500),
      features TEXT CHECK (features IS NULL OR length(features) <= 500),
      body_traits TEXT CHECK (body_traits IS NULL OR length(body_traits) <= 500),
      top_wear TEXT CHECK (top_wear IS NULL OR length(top_wear) <= 500),
      bottom_wear TEXT CHECK (bottom_wear IS NULL OR length(bottom_wear) <= 500),
      shoes TEXT CHECK (shoes IS NULL OR length(shoes) <= 500),
      accessories TEXT CHECK (accessories IS NULL OR length(accessories) <= 500),
      props TEXT CHECK (props IS NULL OR length(props) <= 500),
      strengths TEXT CHECK (strengths IS NULL OR length(strengths) <= 500),
      weaknesses TEXT CHECK (weaknesses IS NULL OR length(weaknesses) <= 500),
      fears TEXT CHECK (fears IS NULL OR length(fears) <= 500),
      desires TEXT CHECK (desires IS NULL OR length(desires) <= 500),
      motives TEXT CHECK (motives IS NULL OR length(motives) <= 500),
      speech_pace TEXT CHECK (speech_pace IS NULL OR length(speech_pace) <= 100),
      catchphrase TEXT CHECK (catchphrase IS NULL OR length(catchphrase) <= 200),
      voice_timbre TEXT CHECK (voice_timbre IS NULL OR length(voice_timbre) <= 200),
      emotion_actions TEXT CHECK (emotion_actions IS NULL OR length(emotion_actions) <= 500),
      signature_actions TEXT CHECK (signature_actions IS NULL OR length(signature_actions) <= 500),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS t_character_timeline_event (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      event_type      TEXT NOT NULL,
      title           TEXT NOT NULL,
      description     TEXT,
      story_time_label TEXT,
      exact_date      TEXT,
      order_index     INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_timeline_project ON t_character_timeline_event(project_id);
    CREATE INDEX IF NOT EXISTS idx_timeline_type ON t_character_timeline_event(event_type);
    CREATE INDEX IF NOT EXISTS idx_timeline_project_type ON t_character_timeline_event(project_id, event_type);
    CREATE INDEX IF NOT EXISTS idx_timeline_order ON t_character_timeline_event(project_id, order_index);

    CREATE TABLE IF NOT EXISTS t_character_timeline_event_participant (
      id                TEXT PRIMARY KEY NOT NULL,
      project_id        TEXT NOT NULL,
      event_id          TEXT NOT NULL,
      character_id      TEXT NOT NULL,
      resulting_state_id TEXT,
      participant_role  TEXT,
      note              TEXT,
      metadata          TEXT,
      created_at        TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (event_id) REFERENCES t_character_timeline_event(id) ON DELETE CASCADE,
      FOREIGN KEY (character_id) REFERENCES t_character(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_participant_event ON t_character_timeline_event_participant(event_id);
    CREATE INDEX IF NOT EXISTS idx_participant_character ON t_character_timeline_event_participant(character_id);
    CREATE INDEX IF NOT EXISTS idx_participant_resulting_state ON t_character_timeline_event_participant(resulting_state_id);
    CREATE INDEX IF NOT EXISTS idx_participant_project ON t_character_timeline_event_participant(project_id);
  `);
}

/** Create minimal project table needed for FK constraints in tests */
export function createProjectTable(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id                    TEXT PRIMARY KEY NOT NULL,
      name                  TEXT NOT NULL,
      type                  TEXT NOT NULL,
      description           TEXT,
      storage_path          TEXT NOT NULL DEFAULT '',
      project_format_version INTEGER NOT NULL DEFAULT 1,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

/** Insert a test project row */
export function insertTestProject(
  db: BetterSqlite3Database,
  projectId: string,
  name = 'Test Project',
): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'film', '/test/project')`,
  ).run(projectId, name);
}

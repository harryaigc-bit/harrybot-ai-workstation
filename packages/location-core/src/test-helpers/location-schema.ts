/**
 * Location Test Schema
 *
 * DDL for all M08 location tables + minimal story/asset tables used in tests.
 * Mirrors the migration script for M08 Location Engine.
 */

import type { BetterSqlite3Database } from './sqlite-adapter';

/** Create t_project table (minimal, for FK references) */
export function createProjectTable(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id          TEXT PRIMARY KEY NOT NULL,
      name        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

/** Insert a test project row */
export function insertTestProject(db: BetterSqlite3Database, projectId: string): void {
  db.prepare(`INSERT OR IGNORE INTO t_project (id, name) VALUES (?, 'Test Project')`).run(
    projectId,
  );
}

/** Create all M08 location tables + minimal story tables for cross-reference testing */
export function createLocationTables(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_location (
      id                      TEXT PRIMARY KEY NOT NULL,
      project_id              TEXT NOT NULL,
      name                    TEXT NOT NULL,
      type                    TEXT NOT NULL,
      indoor_outdoor          TEXT NOT NULL,
      description             TEXT,
      architecture_summary    TEXT,
      base_environment_json   TEXT,
      sort_order              INTEGER NOT NULL DEFAULT 0,
      metadata                TEXT,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_location_project ON t_location(project_id);

    CREATE TABLE IF NOT EXISTS t_scene_environment_state (
      id                      TEXT PRIMARY KEY NOT NULL,
      project_id              TEXT NOT NULL,
      location_id             TEXT NOT NULL,
      name                    TEXT NOT NULL,
      lighting                TEXT,
      weather                 TEXT,
      time_of_day             TEXT,
      atmosphere              TEXT,
      environment_details_json TEXT,
      is_default              INTEGER NOT NULL DEFAULT 0,
      sort_order              INTEGER NOT NULL DEFAULT 0,
      metadata                TEXT,
      created_at              TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_env_state_project ON t_scene_environment_state(project_id);
    CREATE INDEX IF NOT EXISTS idx_env_state_location ON t_scene_environment_state(location_id);

    CREATE TABLE IF NOT EXISTS t_spatial_anchor (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL,
      location_id     TEXT NOT NULL,
      name            TEXT NOT NULL,
      anchor_type     TEXT NOT NULL,
      position_json   TEXT,
      description     TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_anchor_project ON t_spatial_anchor(project_id);
    CREATE INDEX IF NOT EXISTS idx_anchor_location ON t_spatial_anchor(location_id);

    CREATE TABLE IF NOT EXISTS t_blocking_preset (
      id                  TEXT PRIMARY KEY NOT NULL,
      project_id          TEXT NOT NULL,
      location_id         TEXT NOT NULL,
      name                TEXT NOT NULL,
      description         TEXT,
      participants_json   TEXT,
      marks_json          TEXT,
      paths_json          TEXT,
      cameras_json        TEXT,
      interactions_json   TEXT,
      is_default          INTEGER NOT NULL DEFAULT 0,
      sort_order          INTEGER NOT NULL DEFAULT 0,
      metadata            TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_blocking_project ON t_blocking_preset(project_id);
    CREATE INDEX IF NOT EXISTS idx_blocking_location ON t_blocking_preset(location_id);

    -- Minimal story tables for cross-reference (t_story_scene.location_id)
    CREATE TABLE IF NOT EXISTS t_story (
      id          TEXT PRIMARY KEY NOT NULL,
      project_id  TEXT NOT NULL,
      name        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_story_act (
      id          TEXT PRIMARY KEY NOT NULL,
      project_id  TEXT NOT NULL,
      story_id    TEXT NOT NULL,
      name        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (story_id) REFERENCES t_story(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_story_sequence (
      id          TEXT PRIMARY KEY NOT NULL,
      project_id  TEXT NOT NULL,
      act_id      TEXT NOT NULL,
      name        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (act_id) REFERENCES t_story_act(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_story_scene (
      id          TEXT PRIMARY KEY NOT NULL,
      project_id  TEXT NOT NULL,
      sequence_id TEXT NOT NULL,
      name        TEXT NOT NULL,
      location_id TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (sequence_id) REFERENCES t_story_sequence(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_scene_location ON t_story_scene(location_id);
  `);
}

/** Insert a test location with its children */
export function insertTestLocation(
  db: BetterSqlite3Database,
  projectId: string,
  locationId: string,
  name: string = 'Test Location',
): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, 'INTERIOR', 'INDOOR')`,
  ).run(locationId, projectId, name);
}

/** Insert a test environment state */
export function insertTestEnvState(
  db: BetterSqlite3Database,
  projectId: string,
  stateId: string,
  locationId: string,
  name: string = 'Default Environment',
): void {
  db.prepare(
    `INSERT INTO t_scene_environment_state (id, project_id, location_id, name, is_default) VALUES (?, ?, ?, ?, 1)`,
  ).run(stateId, projectId, locationId, name);
}

/** Insert a test spatial anchor */
export function insertTestAnchor(
  db: BetterSqlite3Database,
  projectId: string,
  anchorId: string,
  locationId: string,
  name: string = 'Test Anchor',
): void {
  db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type) VALUES (?, ?, ?, ?, 'POINT')`,
  ).run(anchorId, projectId, locationId, name);
}

/** Insert a test blocking preset */
export function insertTestPreset(
  db: BetterSqlite3Database,
  projectId: string,
  presetId: string,
  locationId: string,
  name: string = 'Default Blocking',
): void {
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default) VALUES (?, ?, ?, ?, 1)`,
  ).run(presetId, projectId, locationId, name);
}

/** Insert a minimal test story scene with location_id */
export function insertTestScene(
  db: BetterSqlite3Database,
  projectId: string,
  sceneId: string,
  sequenceId: string,
  locationId: string | null,
  name: string = 'Test Scene',
): void {
  db.prepare(
    `INSERT INTO t_story_scene (id, project_id, sequence_id, name, location_id) VALUES (?, ?, ?, ?, ?)`,
  ).run(sceneId, projectId, sequenceId, name, locationId);
}

/** Insert minimal story structure (story → act → sequence) for scene FK */
export function insertTestStoryStructure(
  db: BetterSqlite3Database,
  projectId: string,
  storyId: string,
  actId: string,
  sequenceId: string,
): void {
  db.prepare(`INSERT INTO t_story (id, project_id, name) VALUES (?, ?, 'Test Story')`).run(
    storyId,
    projectId,
  );
  db.prepare(
    `INSERT INTO t_story_act (id, project_id, story_id, name) VALUES (?, ?, ?, 'Test Act')`,
  ).run(actId, projectId, storyId);
  db.prepare(
    `INSERT INTO t_story_sequence (id, project_id, act_id, name) VALUES (?, ?, ?, 'Test Sequence')`,
  ).run(sequenceId, projectId, actId);
}

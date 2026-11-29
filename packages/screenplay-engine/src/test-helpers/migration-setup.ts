/**
 * Migration-Based Test Setup (M07)
 *
 * Uses production MigrationRunner + builtin-migrations.ts to set up
 * the test database. This ensures tests validate against the ACTUAL
 * migration DDL, not a duplicated copy.
 *
 * Runs M02→M07 PROJECT scope migrations to create:
 * - t_project (M02)
 * - t_asset* (M04)
 * - t_character* (M05)
 * - t_story* (M06)
 * - t_script_* (M07)
 */

import type { BetterSqlite3Database } from './sqlite-adapter';
import { MigrationRunner, getMigrationsForScope, DATABASE_SCOPES } from '@hairuibo/database';

/**
 * Run all PROJECT scope migrations (M02→M07) on the test database.
 * This creates the full production schema including screenplay engine tables.
 */
export function runProjectMigrations(
  db: BetterSqlite3Database,
): ReturnType<MigrationRunner['run']> {
  const runner = new MigrationRunner();
  const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
  return runner.run(db as unknown as import('better-sqlite3').Database, migrations);
}

// ============================================================================
// M02 Project helpers
// ============================================================================

/**
 * Insert a test project row into t_project.
 * Requires that migrations have been run first.
 */
export function insertProjectRow(
  db: BetterSqlite3Database,
  projectId: string,
  name = 'Test Project',
): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', '/test/path')`,
  ).run(projectId, name);
}

// ============================================================================
// M06 Story helpers
// ============================================================================

/**
 * Insert a test story row into t_story.
 * Requires project to exist first.
 */
export function insertStoryRow(
  db: BetterSqlite3Database,
  storyId: string,
  projectId: string,
  title = 'Test Story',
): void {
  db.prepare(`INSERT INTO t_story (id, project_id, title, sort_order) VALUES (?, ?, ?, 0)`).run(
    storyId,
    projectId,
    title,
  );
}

/**
 * Insert a test act row into t_story_act.
 * Requires story to exist first.
 */
export function insertActRow(
  db: BetterSqlite3Database,
  actId: string,
  projectId: string,
  storyId: string,
  title = 'Act 1',
): void {
  db.prepare(
    `INSERT INTO t_story_act (id, project_id, story_id, title, sort_order) VALUES (?, ?, ?, ?, 0)`,
  ).run(actId, projectId, storyId, title);
}

/**
 * Insert a test sequence row into t_story_sequence.
 * Requires act to exist first.
 */
export function insertSequenceRow(
  db: BetterSqlite3Database,
  sequenceId: string,
  projectId: string,
  actId: string,
  title = 'Sequence 1',
): void {
  db.prepare(
    `INSERT INTO t_story_sequence (id, project_id, act_id, title, sort_order) VALUES (?, ?, ?, ?, 0)`,
  ).run(sequenceId, projectId, actId, title);
}

/**
 * Insert a test scene row into t_story_scene.
 * Requires sequence to exist first.
 */
export function insertSceneRow(
  db: BetterSqlite3Database,
  sceneId: string,
  projectId: string,
  sequenceId: string,
  title = 'Scene 1',
): void {
  db.prepare(
    `INSERT INTO t_story_scene (id, project_id, sequence_id, title, sort_order) VALUES (?, ?, ?, ?, 0)`,
  ).run(sceneId, projectId, sequenceId, title);
}

// ============================================================================
// M07 Screenplay helpers
// ============================================================================

/**
 * Insert a test script document row into t_script_document.
 * Requires project and story to exist first.
 */
export function insertScriptDocumentRow(
  db: BetterSqlite3Database,
  documentId: string,
  projectId: string,
  storyId: string,
  title = 'Test Script',
  documentType = 'MAIN',
): void {
  db.prepare(
    `INSERT INTO t_script_document (id, project_id, story_id, title, document_type, schema_version, content_version, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, 1, 'ACTIVE', datetime('now'), datetime('now'))`,
  ).run(documentId, projectId, storyId, title, documentType);
}

/**
 * Insert a test script block row into t_script_block.
 * Requires document to exist first.
 */
export function insertScriptBlockRow(
  db: BetterSqlite3Database,
  blockId: string,
  documentId: string,
  index: number,
  type: string,
  text: string,
  sceneId?: string,
): void {
  db.prepare(
    `INSERT INTO t_script_block (id, document_id, scene_id, \`index\`, type, text, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(blockId, documentId, sceneId ?? null, index, type, text);
}

// ============================================================================
// M08 Location helpers
// ============================================================================

/**
 * Insert a test location row into t_location.
 * Requires that M08 migrations have been run first.
 */
export function insertLocationRow(
  db: BetterSqlite3Database,
  locationId: string,
  projectId: string,
  name = 'Test Location',
  type = 'INTERIOR',
  indoorOutdoor = 'INDOOR',
  archiveStatus = 'ACTIVE',
): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, archive_status, sort_order) VALUES (?, ?, ?, ?, ?, ?, 0)`,
  ).run(locationId, projectId, name, type, indoorOutdoor, archiveStatus);
}

/**
 * Soft-delete a location row by setting deleted_at.
 * Requires that M08-A28 migration has been run (adds deleted_at column).
 */
export function softDeleteLocationRow(db: BetterSqlite3Database, locationId: string): void {
  db.prepare(
    `UPDATE t_location SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
  ).run(locationId);
}

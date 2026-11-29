/**
 * Migration-Based Test Setup
 *
 * Uses production MigrationRunner + builtin-migrations.ts to set up
 * the test database. This ensures tests validate against the ACTUAL
 * migration DDL, not a duplicated copy.
 *
 * M06 TEST RULE: story-schema.ts may be used ONLY for isolated
 * repository unit tests. It MUST NOT be used as evidence of
 * M06 Migration PASS. All migration/FK tests must use this helper.
 */

import type { BetterSqlite3Database } from './sqlite-adapter';
import {
  MigrationRunner,
  getMigrationsForScope,
  DATABASE_SCOPES,
  type MigrationResult,
} from '@hairuibo/database';

/**
 * Run all PROJECT scope migrations (M02→M06) on the test database.
 * This creates the full production schema including:
 * - t_project (M02)
 * - t_asset* (M04)
 * - t_character* (M05)
 * - t_story* (M06)
 *
 * Returns the migration result for assertions.
 */
export function runProjectMigrations(db: BetterSqlite3Database): MigrationResult {
  const runner = new MigrationRunner();
  const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
  return runner.run(db as unknown as import('better-sqlite3').Database, migrations);
}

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
 * Insert a test spatial anchor row into t_spatial_anchor.
 * Requires that M08-A22 migrations have been run first.
 */
export function insertSpatialAnchorRow(
  db: BetterSqlite3Database,
  anchorId: string,
  projectId: string,
  locationId: string,
  name = 'Test Anchor',
  type = 'DOOR',
  fixed = false,
): void {
  db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, type, anchor_type, name, fixed, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
  ).run(anchorId, projectId, locationId, type, type, name, fixed ? 1 : 0);
}

/**
 * Insert a test blocking preset row into t_blocking_preset.
 * Requires that M08-A23 migrations have been run first.
 */
export function insertBlockingPresetRow(
  db: BetterSqlite3Database,
  presetId: string,
  projectId: string,
  locationId: string,
  name = 'Test Preset',
  isDefault = false,
): void {
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default, sort_order) VALUES (?, ?, ?, ?, ?, 0)`,
  ).run(presetId, projectId, locationId, name, isDefault ? 1 : 0);
}

/**
 * Insert a test scene environment state row into t_scene_environment_state.
 * Requires that M08-A21 migrations have been run first.
 */
export function insertEnvironmentStateRow(
  db: BetterSqlite3Database,
  stateId: string,
  projectId: string,
  sceneId: string,
  locationId: string,
  timeOfDay: string | null = 'DAY',
  season: string | null = 'SUMMER',
): void {
  db.prepare(
    `INSERT INTO t_scene_environment_state (id, project_id, scene_id, location_id, time_of_day, season, name, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?, 'Default', 1, 0)`,
  ).run(stateId, projectId, sceneId, locationId, timeOfDay, season);
}

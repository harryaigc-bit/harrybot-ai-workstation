import type { BetterSqlite3Database } from './sqlite-adapter';
import {
  MigrationRunner,
  getMigrationsForScope,
  DATABASE_SCOPES,
  type MigrationResult,
} from '@hairuibo/database';
export function runProjectMigrations(db: BetterSqlite3Database): MigrationResult {
  const runner = new MigrationRunner();
  const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
  return runner.run(db as unknown as import('better-sqlite3').Database, migrations);
}
export function insertProjectRow(
  db: BetterSqlite3Database,
  projectId: string,
  name = 'Test Project',
): void {
  db.prepare(
    `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', '/test/path')`,
  ).run(projectId, name);
}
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

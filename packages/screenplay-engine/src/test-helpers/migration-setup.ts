import type { BetterSqlite3Database } from './sqlite-adapter';
import { MigrationRunner, getMigrationsForScope, DATABASE_SCOPES } from '@hairuibo/database';
export function runProjectMigrations(
  db: BetterSqlite3Database,
): ReturnType<MigrationRunner['run']> {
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
export function softDeleteLocationRow(db: BetterSqlite3Database, locationId: string): void {
  db.prepare(
    `UPDATE t_location SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
  ).run(locationId);
}

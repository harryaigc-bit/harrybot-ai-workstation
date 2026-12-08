import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { readArchivedLegacyLook, withArchivedLegacyLook } from '@hairuibo/shared-types';
export interface GeneralLibraryCleanResult {
  readonly cleanedRoles: number;
  readonly archivedLegacyStates: number;
  readonly backupPath: string | null;
}
const MARKER_FILE = '.general-v2-clean.json';
const BACKUP_FILE = 'project.pre-v2-clean.db';
function parseRecord(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
export function cleanLegacyGeneralLibraryIfNeeded(
  db: Database.Database,
  root: string,
): GeneralLibraryCleanResult {
  const markerPath = join(root, MARKER_FILE);
  if (existsSync(markerPath)) {
    return { cleanedRoles: 0, archivedLegacyStates: 0, backupPath: null };
  }
  const roleRows = db
    .prepare(
      `SELECT id FROM t_character
       WHERE project_id = ? AND role_label IS NOT NULL AND TRIM(role_label) != ''`,
    )
    .all(GENERAL_LIBRARY_PROJECT_ID) as Array<{ id: string }>;
  const stateRows = db
    .prepare(
      `SELECT s.id, s.name, s.age_label, s.metadata
       FROM t_character_state s
       JOIN t_character c ON c.id = s.character_id
       WHERE c.project_id = ?
         AND s.id != c.default_state_id`,
    )
    .all(GENERAL_LIBRARY_PROJECT_ID) as Array<{
    id: string;
    name: string;
    age_label: string | null;
    metadata: string | null;
  }>;
  const statesToArchive = stateRows.filter((row) => {
    if (readArchivedLegacyLook(row.metadata)) return false;
    const meta = parseRecord(row.metadata);
    if (meta['ipGrowthStage'] && typeof meta['ipGrowthStage'] === 'object') return false;
    if (
      /\d/.test(row.age_label ?? '') ||
      /\d+\s*(?:岁|周岁)|(?:童年|少年|青年|中年|老年|幼年)/.test(row.name)
    ) {
      return false;
    }
    return true;
  });
  let backupPath: string | null = null;
  const dbPath = join(root, 'project.db');
  if ((roleRows.length > 0 || statesToArchive.length > 0) && existsSync(dbPath)) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      /* best effort checkpoint before copy */
    }
    const candidateBackup = existsSync(join(root, BACKUP_FILE))
      ? join(root, `project.pre-v2-clean.${Date.now()}.db`)
      : join(root, BACKUP_FILE);
    copyFileSync(dbPath, candidateBackup);
    backupPath = candidateBackup;
  }
  const now = new Date().toISOString();
  if (roleRows.length > 0 || statesToArchive.length > 0) {
    db.transaction(() => {
      if (roleRows.length > 0) {
        db.prepare(
          `UPDATE t_character
           SET role_label = NULL, updated_at = ?
           WHERE project_id = ? AND role_label IS NOT NULL AND TRIM(role_label) != ''`,
        ).run(now, GENERAL_LIBRARY_PROJECT_ID);
      }
      const updateState = db.prepare(
        `UPDATE t_character_state SET metadata = ?, updated_at = ? WHERE id = ?`,
      );
      for (const row of statesToArchive) {
        updateState.run(withArchivedLegacyLook(row.metadata, true), now, row.id);
      }
    }).immediate();
  }
  try {
    writeFileSync(
      markerPath,
      JSON.stringify(
        {
          version: 2,
          cleanedAt: now,
          cleanedRoles: roleRows.length,
          archivedLegacyStates: statesToArchive.length,
          backupPath,
        },
        null,
        2,
      ),
      'utf8',
    );
  } catch {
    // Non-fatal if root is transient; cleanup itself is idempotent.
  }
  return {
    cleanedRoles: roleRows.length,
    archivedLegacyStates: statesToArchive.length,
    backupPath,
  };
}

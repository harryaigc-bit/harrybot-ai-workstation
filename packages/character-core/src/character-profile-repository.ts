import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import {
  PROFILE_FIELD_DEFINITIONS,
  normalizeProfilePatch,
  type ProfileFields,
  type ProfileFieldsPatch,
} from './character-profile-fields';
export class CharacterProfileRepository {
  constructor(private readonly db: Database.Database) {}
  private mapRow(row: Record<string, unknown>): ProfileFields | null {
    const fields: Record<string, string> = {};
    for (const definition of PROFILE_FIELD_DEFINITIONS) {
      const value = row[definition.column];
      if (typeof value === 'string' && value !== '') fields[definition.key] = value;
    }
    return Object.keys(fields).length > 0 ? fields : null;
  }
  get(stateId: string): ProfileFields | null {
    const row = this.db.prepare('SELECT * FROM t_char_profile WHERE state_id = ?').get(stateId) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  getMapByProject(projectId: string): Map<string, ProfileFields> {
    const rows = this.db
      .prepare('SELECT * FROM t_char_profile WHERE project_id = ?')
      .all(projectId) as Record<string, unknown>[];
    const result = new Map<string, ProfileFields>();
    for (const row of rows) {
      const mapped = this.mapRow(row);
      if (mapped) result.set(row['state_id'] as string, mapped);
    }
    return result;
  }
  update(projectId: string, stateId: string, rawPatch: unknown): void {
    const patch: ProfileFieldsPatch = normalizeProfilePatch(rawPatch);
    const keys = Object.keys(patch);
    if (keys.length === 0) return;
    const now = nowIso();
    const exists = this.db.prepare('SELECT id FROM t_char_profile WHERE state_id = ?').get(stateId);
    if (!exists) {
      const set = PROFILE_FIELD_DEFINITIONS.filter(
        (definition) => typeof patch[definition.key] === 'string',
      );
      if (set.length === 0) return;
      this.db
        .prepare(
          `INSERT INTO t_char_profile (id, project_id, state_id, ${set.map((d) => d.column).join(', ')}, created_at, updated_at)
           VALUES (?, ?, ?, ${set.map(() => '?').join(', ')}, ?, ?)`,
        )
        .run(generateUuid(), projectId, stateId, ...set.map((d) => patch[d.key]), now, now);
      return;
    }
    const touched = PROFILE_FIELD_DEFINITIONS.filter((definition) => definition.key in patch);
    this.db
      .prepare(
        `UPDATE t_char_profile SET ${touched.map((d) => `${d.column} = ?`).join(', ')}, updated_at = ? WHERE state_id = ?`,
      )
      .run(...touched.map((d) => patch[d.key] ?? null), now, stateId);
    if (!this.get(stateId)) {
      this.db.prepare('DELETE FROM t_char_profile WHERE state_id = ?').run(stateId);
    }
  }
  copy(sourceStateId: string, newStateId: string, newProjectId: string): void {
    const source = this.db
      .prepare('SELECT * FROM t_char_profile WHERE state_id = ?')
      .get(sourceStateId) as Record<string, unknown> | undefined;
    if (!source) return;
    const columns = PROFILE_FIELD_DEFINITIONS.map((definition) => definition.column);
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_char_profile (id, project_id, state_id, ${columns.join(', ')}, created_at, updated_at)
         VALUES (?, ?, ?, ${columns.map(() => '?').join(', ')}, ?, ?)`,
      )
      .run(
        generateUuid(),
        newProjectId,
        newStateId,
        ...columns.map((column) => source[column] ?? null),
        now,
        now,
      );
  }
}

import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import {
  assertWorkCharacterSnapshot,
  type WorkCharacterSnapshot,
} from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { readCharacterProjection } from './character-source';

function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid saved work character snapshot.',
  );
}
function decode(row: unknown, projectId: string): WorkCharacterSnapshot {
  if (!row || typeof row !== 'object' || Array.isArray(row)) invalid();
  const data = row as Record<string, unknown>;
  if (typeof data['snapshot_json'] !== 'string') invalid();
  let value: unknown;
  try {
    value = JSON.parse(data['snapshot_json']);
  } catch {
    invalid();
  }
  assertWorkCharacterSnapshot(value, projectId);
  if (
    value.id !== data['id'] ||
    value.projectId !== data['project_id'] ||
    value.workId !== data['work_id'] ||
    value.characterId !== data['character_id'] ||
    value.version !== data['version']
  )
    invalid();
  return value;
}
export class WorkCharacterSnapshotRepository {
  constructor(private readonly db: Database.Database) {}
  history(projectId: string, workId: string, characterId: string): WorkCharacterSnapshot[] {
    return this.db
      .prepare(
        'SELECT * FROM t_portfolio_character_snapshot WHERE project_id=? AND work_id=? AND character_id=? ORDER BY version',
      )
      .all(projectId, workId, characterId)
      .map((row: unknown) => decode(row, projectId));
  }
  get(
    projectId: string,
    workId: string,
    characterId: string,
    id: string,
  ): WorkCharacterSnapshot | null {
    const row: unknown = this.db
      .prepare(
        'SELECT * FROM t_portfolio_character_snapshot WHERE project_id=? AND work_id=? AND character_id=? AND id=?',
      )
      .get(projectId, workId, characterId, id);
    return row === undefined ? null : decode(row, projectId);
  }
  capture(
    projectId: string,
    workId: string,
    characterId: string,
    refresh: boolean,
    stateId?: string,
  ): WorkCharacterSnapshot {
    const source = readCharacterProjection(this.db, projectId, characterId, stateId);
    const history = this.history(projectId, workId, characterId);
    const previous = stateId
      ? history.filter((item) => item.stateId === stateId).at(-1)
      : history.at(-1);
    if (previous && (!refresh || previous.sourceFingerprint === source.sourceFingerprint))
      return previous;
    const value: WorkCharacterSnapshot = {
      schemaVersion: 'hairuibo-work-character/1',
      id: randomUUID(),
      projectId,
      workId,
      characterId,
      version: (history.at(-1)?.version ?? 0) + 1,
      ...source,
      createdAt: nowIso(),
    };
    assertWorkCharacterSnapshot(value, projectId);
    this.db
      .prepare(
        'INSERT INTO t_portfolio_character_snapshot (id,project_id,work_id,character_id,version,snapshot_json) VALUES (?,?,?,?,?,?)',
      )
      .run(value.id, projectId, workId, characterId, value.version, JSON.stringify(value));
    return value;
  }
}

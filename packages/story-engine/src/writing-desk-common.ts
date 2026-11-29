/**
 * Writing Desk — shared rules (Pre-M14 DEC-01 + G-11)
 *
 * Canon / origin rules, text cleaning and the ownership checks every Writing Desk service uses.
 * The design is in `docs/pre-m14/PRE_M14_WRITING_DESK_PROFESSIONAL_DESIGN.md`.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';

export const WD_STATUSES = ['CANONICAL', 'DRAFT', 'SUPERSEDED'] as const;
export type WdStatus = (typeof WD_STATUSES)[number];
export const WD_ORIGINS = ['USER', 'IMPORTED', 'AI_SUGGESTION'] as const;
export type WdOrigin = (typeof WD_ORIGINS)[number];

export const WD_LIMITS = {
  title: 200,
  body: 20_000,
  noteBody: 50_000,
  short: 100,
} as const;

export function wdInvalid(field: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_INVALID, '写作内容不符合要求', { field });
}

/** Required text: trimmed, 1..max characters. */
export function requiredText(field: string, value: unknown, max: number): string {
  if (typeof value !== 'string') throw wdInvalid(field);
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > max) throw wdInvalid(field);
  return trimmed;
}

/** Optional text: undefined keeps, null / blank clears, otherwise trimmed and bounded. */
export function optionalText(field: string, value: unknown, max: number): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw wdInvalid(field);
  const trimmed = value.trim();
  if (trimmed.length > max) throw wdInvalid(field);
  return trimmed === '' ? null : trimmed;
}

export function oneOfValue<T extends string>(
  field: string,
  value: unknown,
  values: readonly T[],
): T {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    throw wdInvalid(field);
  }
  return value as T;
}

export function integerValue(field: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw wdInvalid(field);
  }
  return value;
}

export interface CanonFields {
  readonly status: WdStatus;
  readonly origin: WdOrigin;
  readonly confirmedAt: string | null;
}

/**
 * Status / origin of a NEW record. A model suggestion can only be created as a draft; confirmed
 * canon always carries the time of the author's confirmation.
 */
export function canonForCreate(
  input: { status?: unknown; origin?: unknown },
  now: string,
): CanonFields {
  const origin =
    input.origin === undefined ? 'USER' : oneOfValue('origin', input.origin, WD_ORIGINS);
  const status =
    input.status === undefined
      ? origin === 'AI_SUGGESTION'
        ? 'DRAFT'
        : 'CANONICAL'
      : oneOfValue('status', input.status, WD_STATUSES);
  if (origin === 'AI_SUGGESTION' && status !== 'DRAFT') {
    throw new HairuiboError(
      STORY_ERROR_CODES.WD_AI_CANON_FORBIDDEN,
      '模型建议不能直接成为已确认设定，请先由作者确认',
    );
  }
  return { status, origin, confirmedAt: status === 'CANONICAL' ? now : null };
}

/** Status change of an existing record: only an explicit update promotes a draft. */
export function canonForUpdate(
  current: { status: WdStatus; confirmedAt: string | null },
  nextStatus: unknown,
  now: string,
): { status: WdStatus; confirmedAt: string | null } {
  const status = oneOfValue('status', nextStatus, WD_STATUSES);
  if (status === 'CANONICAL') {
    return { status, confirmedAt: current.status === 'CANONICAL' ? current.confirmedAt : now };
  }
  if (status === 'SUPERSEDED') return { status, confirmedAt: current.confirmedAt };
  return { status, confirmedAt: null };
}

export function requireLiveStory(db: Database.Database, projectId: string, storyId: string): void {
  const story = db
    .prepare('SELECT id FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
    .get(storyId, projectId);
  if (story === undefined) {
    throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '故事不存在', { storyId });
  }
}

export function targetInvalid(kind: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_TARGET_INVALID, '关联对象不属于当前作品或项目', {
    target: kind,
  });
}

export function requireCharacter(
  db: Database.Database,
  projectId: string,
  characterId: string,
): void {
  const row = db
    .prepare('SELECT id FROM t_character WHERE id = ? AND project_id = ?')
    .get(characterId, projectId);
  if (row === undefined) throw targetInvalid('character');
}

export function requireLocation(
  db: Database.Database,
  projectId: string,
  locationId: string,
): void {
  const row = db
    .prepare('SELECT id FROM t_location WHERE id = ? AND project_id = ?')
    .get(locationId, projectId);
  if (row === undefined) throw targetInvalid('location');
}

/** The scene belongs to the story (through sequence → act). */
export function requireStoryScene(
  db: Database.Database,
  projectId: string,
  storyId: string,
  sceneId: string,
): void {
  const row = db
    .prepare(
      `SELECT sc.id FROM t_story_scene sc
       JOIN t_story_sequence q ON q.id = sc.sequence_id AND q.deleted_at IS NULL
       JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
       WHERE sc.id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL AND a.story_id = ?`,
    )
    .get(sceneId, projectId, storyId);
  if (row === undefined) throw targetInvalid('scene');
}

/** The beat belongs to a scene of the story. Returns the beat's scene id. */
export function requireStoryBeat(
  db: Database.Database,
  projectId: string,
  storyId: string,
  beatId: string,
): string {
  const row = db
    .prepare(
      `SELECT b.scene_id AS scene_id FROM t_story_beat b WHERE b.id = ? AND b.project_id = ? AND b.deleted_at IS NULL`,
    )
    .get(beatId, projectId) as { scene_id: string } | undefined;
  if (row === undefined) throw targetInvalid('beat');
  requireStoryScene(db, projectId, storyId, row.scene_id);
  return row.scene_id;
}

/** sceneId → 1-based position among the story's live scenes, in outline order. */
export function storySceneOrder(
  db: Database.Database,
  projectId: string,
  storyId: string,
): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT sc.id AS id FROM t_story_scene sc
       JOIN t_story_sequence q ON q.id = sc.sequence_id AND q.deleted_at IS NULL
       JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
       WHERE a.story_id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL
       ORDER BY a.sort_order ASC, a.rowid ASC, q.sort_order ASC, q.rowid ASC, sc.sort_order ASC, sc.rowid ASC`,
    )
    .all(storyId, projectId) as Array<{ id: string }>;
  return new Map(rows.map((row, index) => [row.id, index + 1]));
}

export function listFilterStatuses(
  status: unknown,
  includeSuperseded: unknown,
): readonly WdStatus[] {
  if (status !== undefined) return [oneOfValue('status', status, WD_STATUSES)];
  return includeSuperseded === true ? WD_STATUSES : ['CANONICAL', 'DRAFT'];
}

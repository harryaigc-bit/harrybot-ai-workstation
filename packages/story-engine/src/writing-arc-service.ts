/**
 * Writing Desk — character arc points (Pre-M14 DEC-01 + G-11)
 *
 * 时间线 → 角色状态变化. An arc point is a DRAMATIC change of a character inside one story
 * (信任 → 怀疑, 目标 → 放弃, …). It is not the library's `CharacterState` (a full appearance /
 * profile snapshot) and has nothing to do with FACS facial-action intensity. Optional references
 * connect it to the event that caused it, the scene that shows it, the library state it
 * corresponds to and the G-08 relation that changes with it; each one is checked to belong to the
 * same Project (and to the same character where that applies).
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import {
  WD_LIMITS,
  canonForCreate,
  canonForUpdate,
  integerValue,
  listFilterStatuses,
  oneOfValue,
  optionalText,
  requireCharacter,
  requireLiveStory,
  requireStoryScene,
  requiredText,
  storySceneOrder,
  targetInvalid,
  type WdOrigin,
  type WdStatus,
} from './writing-desk-common';

export const ARC_DIMENSIONS = [
  'EMOTION',
  'GOAL',
  'BELIEF',
  'RELATIONSHIP',
  'STATUS',
  'PHYSICAL',
  'OTHER',
] as const;
export type ArcDimension = (typeof ARC_DIMENSIONS)[number];

export interface ArcPointView {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  readonly characterName: string;
  readonly dimension: ArcDimension;
  readonly label: string;
  readonly description: string | null;
  /** Order inside the character's lane (author controlled). */
  readonly ordinal: number;
  readonly eventId: string | null;
  readonly eventTitle: string | null;
  readonly sceneId: string | null;
  readonly sceneTitle: string | null;
  /** Outline position of the scene (or of the event's first scene); null when unlinked. */
  readonly narrativeOrder: number | null;
  readonly relationId: string | null;
  readonly characterStateId: string | null;
  readonly status: WdStatus;
  readonly origin: WdOrigin;
  readonly confirmedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ArcPointCreate {
  readonly characterId: string;
  readonly label: unknown;
  readonly dimension?: unknown;
  readonly description?: unknown;
  readonly ordinal?: unknown;
  readonly eventId?: string | null;
  readonly sceneId?: string | null;
  readonly relationId?: string | null;
  readonly characterStateId?: string | null;
  readonly status?: unknown;
  /** Service-level only; the IPC layer never passes it (always USER). */
  readonly origin?: unknown;
}

export interface ArcPointPatch {
  readonly label?: unknown;
  readonly dimension?: unknown;
  readonly description?: unknown;
  readonly ordinal?: unknown;
  readonly eventId?: string | null;
  readonly sceneId?: string | null;
  readonly relationId?: string | null;
  readonly characterStateId?: string | null;
  readonly status?: unknown;
}

interface ArcRow {
  id: string;
  project_id: string;
  story_id: string;
  character_id: string;
  event_id: string | null;
  scene_id: string | null;
  relation_id: string | null;
  character_state_id: string | null;
  dimension: ArcDimension;
  label: string;
  description: string | null;
  ordinal: number;
  status: WdStatus;
  origin: WdOrigin;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  character_name: string;
  event_title: string | null;
  scene_title: string | null;
  live_scene_id: string | null;
}

const SELECT = `
  SELECT a.*, c.name AS character_name, e.title AS event_title, sc.title AS scene_title,
         sc.id AS live_scene_id
  FROM t_wd_arc_point a
  JOIN t_character c ON c.id = a.character_id
  JOIN t_story s ON s.id = a.story_id AND s.deleted_at IS NULL
  LEFT JOIN t_wd_event e ON e.id = a.event_id
  LEFT JOIN t_story_scene sc ON sc.id = a.scene_id AND sc.deleted_at IS NULL`;

export class WritingArcService {
  constructor(private readonly db: Database.Database) {}

  /** Lane order: by character (creation), then ordinal. */
  list(
    projectId: string,
    storyId: string,
    filter: { characterId?: unknown; status?: unknown; includeSuperseded?: unknown } = {},
  ): ArcPointView[] {
    requireLiveStory(this.db, projectId, storyId);
    const statuses = listFilterStatuses(filter.status, filter.includeSuperseded);
    const params: unknown[] = [projectId, storyId, ...statuses];
    let characterClause = '';
    if (filter.characterId !== undefined) {
      if (typeof filter.characterId !== 'string') throw targetInvalid('character');
      characterClause = ' AND a.character_id = ?';
      params.push(filter.characterId);
    }
    const rows = this.db
      .prepare(
        `${SELECT} WHERE a.project_id = ? AND a.story_id = ? AND a.status IN (${statuses
          .map(() => '?')
          .join(',')})${characterClause}
         ORDER BY c.rowid ASC, a.ordinal ASC, a.rowid ASC`,
      )
      .all(...params) as ArcRow[];
    const order = storySceneOrder(this.db, projectId, storyId);
    return rows.map((row) => this.toView(row, order));
  }

  get(projectId: string, arcId: string): ArcPointView {
    const row = this.row(projectId, arcId);
    return this.toView(row, storySceneOrder(this.db, projectId, row.story_id));
  }

  create(projectId: string, storyId: string, input: ArcPointCreate): ArcPointView {
    requireLiveStory(this.db, projectId, storyId);
    requireCharacter(this.db, projectId, input.characterId);
    const label = requiredText('label', input.label, WD_LIMITS.title);
    const dimension =
      input.dimension === undefined
        ? 'OTHER'
        : oneOfValue('dimension', input.dimension, ARC_DIMENSIONS);
    const description =
      input.description === undefined
        ? null
        : optionalText('description', input.description, WD_LIMITS.body);
    this.checkReferences(projectId, storyId, input.characterId, input);
    const now = nowIso();
    const canon = canonForCreate(input, now);
    const id = generateUuid();
    this.db.transaction(() => {
      const ordinal =
        input.ordinal === undefined
          ? (
              this.db
                .prepare(
                  `SELECT COALESCE(MAX(ordinal), -1) + 1 AS next FROM t_wd_arc_point
                   WHERE story_id = ? AND character_id = ?`,
                )
                .get(storyId, input.characterId) as { next: number }
            ).next
          : integerValue('ordinal', input.ordinal, 0, 1_000_000);
      this.db
        .prepare(
          `INSERT INTO t_wd_arc_point
             (id, project_id, story_id, character_id, event_id, scene_id, relation_id, character_state_id,
              dimension, label, description, ordinal, status, origin, confirmed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          storyId,
          input.characterId,
          input.eventId ?? null,
          input.sceneId ?? null,
          input.relationId ?? null,
          input.characterStateId ?? null,
          dimension,
          label,
          description,
          ordinal,
          canon.status,
          canon.origin,
          canon.confirmedAt,
          now,
          now,
        );
    })();
    return this.get(projectId, id);
  }

  update(projectId: string, arcId: string, patch: ArcPointPatch): ArcPointView {
    const row = this.row(projectId, arcId);
    const label =
      patch.label === undefined ? row.label : requiredText('label', patch.label, WD_LIMITS.title);
    const dimension =
      patch.dimension === undefined
        ? row.dimension
        : oneOfValue('dimension', patch.dimension, ARC_DIMENSIONS);
    const description =
      patch.description === undefined
        ? row.description
        : optionalText('description', patch.description, WD_LIMITS.body);
    const ordinal =
      patch.ordinal === undefined
        ? row.ordinal
        : integerValue('ordinal', patch.ordinal, 0, 1_000_000);
    const references = {
      eventId: patch.eventId === undefined ? row.event_id : patch.eventId,
      sceneId: patch.sceneId === undefined ? row.scene_id : patch.sceneId,
      relationId: patch.relationId === undefined ? row.relation_id : patch.relationId,
      characterStateId:
        patch.characterStateId === undefined ? row.character_state_id : patch.characterStateId,
    };
    this.checkReferences(projectId, row.story_id, row.character_id, references);
    const now = nowIso();
    const canon =
      patch.status === undefined
        ? { status: row.status, confirmedAt: row.confirmed_at }
        : canonForUpdate({ status: row.status, confirmedAt: row.confirmed_at }, patch.status, now);
    this.db
      .prepare(
        `UPDATE t_wd_arc_point SET label = ?, dimension = ?, description = ?, ordinal = ?, event_id = ?, scene_id = ?,
           relation_id = ?, character_state_id = ?, status = ?, confirmed_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
      )
      .run(
        label,
        dimension,
        description,
        ordinal,
        references.eventId,
        references.sceneId,
        references.relationId,
        references.characterStateId,
        canon.status,
        canon.confirmedAt,
        now,
        arcId,
        projectId,
      );
    return this.get(projectId, arcId);
  }

  delete(projectId: string, arcId: string): void {
    this.row(projectId, arcId);
    this.db
      .prepare('DELETE FROM t_wd_arc_point WHERE id = ? AND project_id = ?')
      .run(arcId, projectId);
  }

  private checkReferences(
    projectId: string,
    storyId: string,
    characterId: string,
    refs: {
      eventId?: string | null;
      sceneId?: string | null;
      relationId?: string | null;
      characterStateId?: string | null;
    },
  ): void {
    if (typeof refs.eventId === 'string') {
      const event = this.db
        .prepare('SELECT id FROM t_wd_event WHERE id = ? AND project_id = ? AND story_id = ?')
        .get(refs.eventId, projectId, storyId);
      if (event === undefined) throw targetInvalid('event');
    }
    if (typeof refs.sceneId === 'string') {
      requireStoryScene(this.db, projectId, storyId, refs.sceneId);
    }
    if (typeof refs.relationId === 'string') {
      const relation = this.db
        .prepare(
          `SELECT from_character_id, to_character_id FROM t_char_relation WHERE id = ? AND project_id = ?`,
        )
        .get(refs.relationId, projectId) as
        { from_character_id: string; to_character_id: string } | undefined;
      if (relation === undefined) throw targetInvalid('relation');
      if (relation.from_character_id !== characterId && relation.to_character_id !== characterId) {
        throw new HairuiboError(STORY_ERROR_CODES.WD_RELATION_MISMATCH, '所选人物关系与该角色无关');
      }
    }
    if (typeof refs.characterStateId === 'string') {
      const state = this.db
        .prepare(
          'SELECT id FROM t_character_state WHERE id = ? AND project_id = ? AND character_id = ?',
        )
        .get(refs.characterStateId, projectId, characterId);
      if (state === undefined) throw targetInvalid('characterState');
    }
  }

  private row(projectId: string, arcId: string): ArcRow {
    const row = this.db
      .prepare(`${SELECT} WHERE a.id = ? AND a.project_id = ?`)
      .get(arcId, projectId) as ArcRow | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_ARC_NOT_FOUND, '角色状态变化不存在', { arcId });
    }
    return row;
  }

  private toView(row: ArcRow, order: ReadonlyMap<string, number>): ArcPointView {
    let narrativeOrder: number | null =
      row.live_scene_id !== null ? (order.get(row.live_scene_id) ?? null) : null;
    if (narrativeOrder === null && row.event_id !== null) {
      const scenes = this.db
        .prepare(
          `SELECT COALESCE(l.scene_id, b.scene_id) AS scene_id FROM t_wd_event_link l
           LEFT JOIN t_story_beat b ON b.id = l.beat_id
           WHERE l.event_id = ? AND (l.scene_id IS NOT NULL OR l.beat_id IS NOT NULL)`,
        )
        .all(row.event_id) as Array<{ scene_id: string | null }>;
      const positions = scenes
        .map((scene) => (scene.scene_id === null ? undefined : order.get(scene.scene_id)))
        .filter((position): position is number => position !== undefined);
      narrativeOrder = positions.length === 0 ? null : Math.min(...positions);
    }
    return {
      id: row.id,
      projectId: row.project_id,
      storyId: row.story_id,
      characterId: row.character_id,
      characterName: row.character_name,
      dimension: row.dimension,
      label: row.label,
      description: row.description,
      ordinal: row.ordinal,
      eventId: row.event_id,
      eventTitle: row.event_title,
      sceneId: row.live_scene_id,
      sceneTitle: row.scene_title,
      narrativeOrder,
      relationId: row.relation_id,
      characterStateId: row.character_state_id,
      status: row.status,
      origin: row.origin,
      confirmedAt: row.confirmed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

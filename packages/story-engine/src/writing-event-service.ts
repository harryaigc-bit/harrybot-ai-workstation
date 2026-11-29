/**
 * Writing Desk — story events (Pre-M14 DEC-01 + G-11)
 *
 * 时间线 → 故事事件. An event has a free story-time label and an author-controlled chronological
 * key (`chrono_order`); NO absolute date is invented. Its position in the narrative is DERIVED from
 * the outline order of the scenes it is linked to and is never stored. Links to scenes, beats and
 * characters are real foreign keys. The M05 character timeline and the 作品集 timeline Segments are
 * different things and are neither read nor written here.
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
  optionalText,
  requireCharacter,
  requireLiveStory,
  requireStoryBeat,
  requireStoryScene,
  requiredText,
  storySceneOrder,
  wdInvalid,
  type WdOrigin,
  type WdStatus,
} from './writing-desk-common';

export interface EventLinkView {
  readonly id: string;
  readonly sceneId: string | null;
  readonly sceneTitle: string | null;
  readonly beatId: string | null;
  readonly characterId: string | null;
  readonly characterName: string | null;
}

export interface EventView {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly description: string | null;
  readonly consequences: string | null;
  readonly timeLabel: string | null;
  /** Chronological story order key (author controlled). */
  readonly chronoOrder: number;
  /** Narrative presentation order: smallest outline position of the linked scenes; null if none. */
  readonly narrativeOrder: number | null;
  readonly status: WdStatus;
  readonly origin: WdOrigin;
  readonly confirmedAt: string | null;
  readonly links: readonly EventLinkView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EventCreate {
  readonly title: unknown;
  readonly description?: unknown;
  readonly consequences?: unknown;
  readonly timeLabel?: unknown;
  readonly chronoOrder?: unknown;
  readonly status?: unknown;
  /** Service-level only; the IPC layer never passes it (always USER). */
  readonly origin?: unknown;
}

export interface EventPatch {
  readonly title?: unknown;
  readonly description?: unknown;
  readonly consequences?: unknown;
  readonly timeLabel?: unknown;
  readonly chronoOrder?: unknown;
  readonly status?: unknown;
}

export interface EventLinkInput {
  readonly sceneId?: string;
  readonly beatId?: string;
  readonly characterId?: string;
}

interface EventRow {
  id: string;
  project_id: string;
  story_id: string;
  title: string;
  description: string | null;
  consequences: string | null;
  time_label: string | null;
  chrono_order: number;
  status: WdStatus;
  origin: WdOrigin;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

function notFound(eventId: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_EVENT_NOT_FOUND, '故事事件不存在', { eventId });
}

export class WritingEventService {
  constructor(private readonly db: Database.Database) {}

  /** Events in chronological order (ties by creation). */
  list(
    projectId: string,
    storyId: string,
    filter: { status?: unknown; includeSuperseded?: unknown } = {},
  ): EventView[] {
    requireLiveStory(this.db, projectId, storyId);
    const statuses = listFilterStatuses(filter.status, filter.includeSuperseded);
    const rows = this.db
      .prepare(
        `SELECT * FROM t_wd_event WHERE project_id = ? AND story_id = ?
           AND status IN (${statuses.map(() => '?').join(',')})
         ORDER BY chrono_order ASC, rowid ASC`,
      )
      .all(projectId, storyId, ...statuses) as EventRow[];
    const order = storySceneOrder(this.db, projectId, storyId);
    return rows.map((row) => this.toView(row, order));
  }

  get(projectId: string, eventId: string): EventView {
    const row = this.row(projectId, eventId);
    return this.toView(row, storySceneOrder(this.db, projectId, row.story_id));
  }

  create(projectId: string, storyId: string, input: EventCreate): EventView {
    requireLiveStory(this.db, projectId, storyId);
    const title = requiredText('title', input.title, WD_LIMITS.title);
    const description =
      input.description === undefined
        ? null
        : optionalText('description', input.description, WD_LIMITS.body);
    const consequences =
      input.consequences === undefined
        ? null
        : optionalText('consequences', input.consequences, WD_LIMITS.body);
    const timeLabel =
      input.timeLabel === undefined
        ? null
        : optionalText('timeLabel', input.timeLabel, WD_LIMITS.short);
    const now = nowIso();
    const canon = canonForCreate(input, now);
    const id = generateUuid();
    this.db.transaction(() => {
      const chronoOrder =
        input.chronoOrder === undefined
          ? (
              this.db
                .prepare(
                  'SELECT COALESCE(MAX(chrono_order), -1) + 1 AS next FROM t_wd_event WHERE story_id = ?',
                )
                .get(storyId) as { next: number }
            ).next
          : integerValue('chronoOrder', input.chronoOrder, 0, 1_000_000);
      this.db
        .prepare(
          `INSERT INTO t_wd_event
             (id, project_id, story_id, title, description, consequences, time_label, chrono_order, status, origin, confirmed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          storyId,
          title,
          description,
          consequences,
          timeLabel,
          chronoOrder,
          canon.status,
          canon.origin,
          canon.confirmedAt,
          now,
          now,
        );
    })();
    return this.get(projectId, id);
  }

  update(projectId: string, eventId: string, patch: EventPatch): EventView {
    const row = this.row(projectId, eventId);
    const title =
      patch.title === undefined ? row.title : requiredText('title', patch.title, WD_LIMITS.title);
    const description =
      patch.description === undefined
        ? row.description
        : optionalText('description', patch.description, WD_LIMITS.body);
    const consequences =
      patch.consequences === undefined
        ? row.consequences
        : optionalText('consequences', patch.consequences, WD_LIMITS.body);
    const timeLabel =
      patch.timeLabel === undefined
        ? row.time_label
        : optionalText('timeLabel', patch.timeLabel, WD_LIMITS.short);
    const chronoOrder =
      patch.chronoOrder === undefined
        ? row.chrono_order
        : integerValue('chronoOrder', patch.chronoOrder, 0, 1_000_000);
    const now = nowIso();
    const canon =
      patch.status === undefined
        ? { status: row.status, confirmedAt: row.confirmed_at }
        : canonForUpdate({ status: row.status, confirmedAt: row.confirmed_at }, patch.status, now);
    this.db
      .prepare(
        `UPDATE t_wd_event SET title = ?, description = ?, consequences = ?, time_label = ?, chrono_order = ?,
           status = ?, confirmed_at = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(
        title,
        description,
        consequences,
        timeLabel,
        chronoOrder,
        canon.status,
        canon.confirmedAt,
        now,
        eventId,
        projectId,
      );
    return this.get(projectId, eventId);
  }

  delete(projectId: string, eventId: string): void {
    this.row(projectId, eventId);
    this.db
      .prepare('DELETE FROM t_wd_event WHERE id = ? AND project_id = ?')
      .run(eventId, projectId);
  }

  addLink(projectId: string, eventId: string, input: EventLinkInput): EventView {
    const event = this.row(projectId, eventId);
    const targets = [input.sceneId, input.beatId, input.characterId].filter(
      (value) => typeof value === 'string',
    );
    if (targets.length !== 1) throw wdInvalid('target');
    let column: 'scene_id' | 'beat_id' | 'character_id';
    let targetId: string;
    if (typeof input.sceneId === 'string') {
      requireStoryScene(this.db, projectId, event.story_id, input.sceneId);
      column = 'scene_id';
      targetId = input.sceneId;
    } else if (typeof input.beatId === 'string') {
      requireStoryBeat(this.db, projectId, event.story_id, input.beatId);
      column = 'beat_id';
      targetId = input.beatId;
    } else {
      requireCharacter(this.db, projectId, input.characterId as string);
      column = 'character_id';
      targetId = input.characterId as string;
    }
    const exists = this.db
      .prepare(`SELECT id FROM t_wd_event_link WHERE event_id = ? AND ${column} = ?`)
      .get(eventId, targetId);
    if (exists !== undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_EXISTS, '该关联已存在', { eventId });
    }
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_wd_event_link (id, project_id, event_id, ${column}, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(generateUuid(), projectId, eventId, targetId, now);
    this.db.prepare('UPDATE t_wd_event SET updated_at = ? WHERE id = ?').run(now, eventId);
    return this.get(projectId, eventId);
  }

  removeLink(projectId: string, linkId: string): EventView {
    const link = this.db
      .prepare('SELECT event_id FROM t_wd_event_link WHERE id = ? AND project_id = ?')
      .get(linkId, projectId) as { event_id: string } | undefined;
    if (link === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_NOT_FOUND, '关联不存在', { linkId });
    }
    this.db.prepare('DELETE FROM t_wd_event_link WHERE id = ?').run(linkId);
    this.db
      .prepare('UPDATE t_wd_event SET updated_at = ? WHERE id = ?')
      .run(nowIso(), link.event_id);
    return this.get(projectId, link.event_id);
  }

  private row(projectId: string, eventId: string): EventRow {
    const row = this.db
      .prepare(
        `SELECT e.* FROM t_wd_event e
         JOIN t_story s ON s.id = e.story_id AND s.deleted_at IS NULL
         WHERE e.id = ? AND e.project_id = ?`,
      )
      .get(eventId, projectId) as EventRow | undefined;
    if (row === undefined) throw notFound(eventId);
    return row;
  }

  private toView(row: EventRow, order: ReadonlyMap<string, number>): EventView {
    const links = this.db
      .prepare(
        `SELECT l.id AS id, l.scene_id AS scene_id, sc.title AS scene_title, l.beat_id AS beat_id,
                b.scene_id AS beat_scene_id, l.character_id AS character_id, c.name AS character_name
         FROM t_wd_event_link l
         LEFT JOIN t_story_scene sc ON sc.id = l.scene_id
         LEFT JOIN t_story_beat b ON b.id = l.beat_id
         LEFT JOIN t_character c ON c.id = l.character_id
         WHERE l.event_id = ? AND (l.scene_id IS NULL OR sc.deleted_at IS NULL)
           AND (l.beat_id IS NULL OR b.deleted_at IS NULL) ORDER BY l.rowid ASC`,
      )
      .all(row.id) as Array<{
      id: string;
      scene_id: string | null;
      scene_title: string | null;
      beat_id: string | null;
      beat_scene_id: string | null;
      character_id: string | null;
      character_name: string | null;
    }>;
    const positions = links
      .map((link) => link.scene_id ?? link.beat_scene_id)
      .filter((sceneId): sceneId is string => sceneId !== null)
      .map((sceneId) => order.get(sceneId))
      .filter((position): position is number => position !== undefined);
    return {
      id: row.id,
      projectId: row.project_id,
      storyId: row.story_id,
      title: row.title,
      description: row.description,
      consequences: row.consequences,
      timeLabel: row.time_label,
      chronoOrder: row.chrono_order,
      narrativeOrder: positions.length === 0 ? null : Math.min(...positions),
      status: row.status,
      origin: row.origin,
      confirmedAt: row.confirmed_at,
      links: links.map((link) => ({
        id: link.id,
        sceneId: link.scene_id,
        sceneTitle: link.scene_title,
        beatId: link.beat_id,
        characterId: link.character_id,
        characterName: link.character_name,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

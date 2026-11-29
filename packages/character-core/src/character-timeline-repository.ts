/**
 * Character Timeline Event Repository
 *
 * Data access layer for CharacterTimelineEvent and CharacterTimelineEventParticipant
 * entities in project.db.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CreateTimelineEventInput,
  UpdateTimelineEventInput,
  AddTimelineParticipantInput,
  TimelineEventListFilter,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Timeline Event Repository ----

export class CharacterTimelineEventRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_timeline_event';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): CharacterTimelineEvent {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      eventType: row['event_type'] as string,
      title: row['title'] as string,
      description: row['description'] as string | null,
      storyTimeLabel: row['story_time_label'] as string | null,
      exactDate: row['exact_date'] as string | null,
      orderIndex: row['order_index'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): CharacterTimelineEvent | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): CharacterTimelineEvent | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  list(filter: TimelineEventListFilter & { projectId: string }): CharacterTimelineEvent[] {
    const conditions: string[] = ['e.project_id = ?'];
    const params: unknown[] = [filter.projectId];

    if (filter.eventType) {
      conditions.push('e.event_type = ?');
      params.push(filter.eventType);
    }

    // Filter by character participation (subquery)
    if (filter.characterId) {
      conditions.push(
        `e.id IN (SELECT event_id FROM t_character_timeline_event_participant WHERE character_id = ?)`,
      );
      params.push(filter.characterId);
    }

    let sql = `SELECT e.* FROM ${this.tableName} e WHERE ${conditions.join(' AND ')} ORDER BY e.order_index ASC, e.created_at ASC`;

    if (filter.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(filter.limit);
      if (filter.offset !== undefined) {
        sql += ' OFFSET ?';
        params.push(filter.offset);
      }
    }

    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  countByProject(projectId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE project_id = ?`)
      .get(projectId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }

  create(input: CreateTimelineEventInput): CharacterTimelineEvent {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, event_type, title, description, story_time_label, exact_date, order_index, metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.eventType,
        input.title,
        input.description ?? null,
        input.storyTimeLabel ?? null,
        input.exactDate ?? null,
        input.orderIndex ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-timeline-repository.ts',
    );
  }

  update(id: string, projectId: string, input: UpdateTimelineEventInput): CharacterTimelineEvent {
    const existing = this.findByIdAndProject(id, projectId);
    if (!existing) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.TIMELINE_EVENT_NOT_FOUND,
        `Timeline event not found: ${id}`,
      );
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.storyTimeLabel !== undefined) {
      sets.push('story_time_label = ?');
      params.push(input.storyTimeLabel);
    }
    if (input.exactDate !== undefined) {
      sets.push('exact_date = ?');
      params.push(input.exactDate);
    }
    if (input.orderIndex !== undefined) {
      sets.push('order_index = ?');
      params.push(input.orderIndex);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }

    if (sets.length === 0) return existing;

    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);
    params.push(projectId);

    this.db
      .prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`)
      .run(...params);
    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-timeline-repository.ts',
    );
  }

  reorder(id: string, projectId: string, newOrderIndex: number): CharacterTimelineEvent {
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET order_index = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(newOrderIndex, nowIso(), id, projectId);
    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-timeline-repository.ts',
    );
  }

  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}

// ---- Timeline Participant Repository ----

export class CharacterTimelineParticipantRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_timeline_event_participant';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): CharacterTimelineEventParticipant {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      eventId: row['event_id'] as string,
      characterId: row['character_id'] as string,
      resultingStateId: row['resulting_state_id'] as string | null,
      participantRole: row['participant_role'] as string | null,
      note: row['note'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
    };
  }

  findById(id: string): CharacterTimelineEventParticipant | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByEventId(eventId: string): CharacterTimelineEventParticipant[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE event_id = ? ORDER BY created_at ASC`)
      .all(eventId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByCharacterId(characterId: string): CharacterTimelineEventParticipant[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE character_id = ? ORDER BY created_at ASC`)
      .all(characterId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  add(input: AddTimelineParticipantInput): CharacterTimelineEventParticipant {
    const id = generateUuid();
    const now = nowIso();

    // Validate resultingStateId belongs to the same character
    if (input.resultingStateId) {
      const state = this.db
        .prepare(`SELECT character_id FROM t_character_state WHERE id = ?`)
        .get(input.resultingStateId) as Record<string, unknown> | undefined;
      if (!state || state['character_id'] !== input.characterId) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.RESULT_STATE_MISMATCH,
          `resultingStateId does not belong to character ${input.characterId}`,
        );
      }
    }

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, event_id, character_id, resulting_state_id, participant_role, note, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.eventId,
        input.characterId,
        input.resultingStateId ?? null,
        input.participantRole ?? null,
        input.note ?? null,
        input.metadata ?? null,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-timeline-repository.ts',
    );
  }

  remove(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }

  countByEvent(eventId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE event_id = ?`)
      .get(eventId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }
}

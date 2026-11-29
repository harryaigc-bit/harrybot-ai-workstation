/**
 * Action Participant Track Repository (M08-A14)
 *
 * Data access layer for ActionParticipantTrack entities.
 * 1:1 with ParticipantSlot by default (one track per participant).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionParticipantTrack } from '@hairuibo/shared-types';
import type { CreateActionParticipantTrackInput, UpdateActionParticipantTrackInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionParticipantTrackRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_participant_track';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionParticipantTrack {
    return {
      id: row['id'] as string,
      sequenceId: row['sequence_id'] as string,
      slotId: row['slot_id'] as string,
      name: row['name'] as string | null,
      description: row['description'] as string | null,
      orderIndex: row['order_index'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionParticipantTrack | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findBySequenceId(sequenceId: string): ActionParticipantTrack[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? ORDER BY order_index ASC`)
      .all(sequenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findBySequenceIdAndSlotId(sequenceId: string, slotId: string): ActionParticipantTrack | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? AND slot_id = ?`)
      .get(sequenceId, slotId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateActionParticipantTrackInput): ActionParticipantTrack {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, sequence_id, slot_id, name, description, order_index, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sequenceId,
        input.slotId,
        input.name ?? null,
        input.description ?? null,
        input.orderIndex ?? 0,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-participant-track-repository.ts',
    );
  }

  update(id: string, input: UpdateActionParticipantTrackInput): ActionParticipantTrack {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantTrack not found: ${id}`,
      );
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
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
    params.push(now);
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-participant-track-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteBySequenceId(sequenceId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE sequence_id = ?`).run(sequenceId);
  }
}

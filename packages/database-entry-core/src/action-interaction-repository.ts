/**
 * Action Interaction Repository (M08-A15)
 *
 * Data access layer for ActionInteractionPoint entities.
 * Interaction points describe structured interactions between participants
 * on the shared timeline of an ActionSequence.
 *
 * HARD CONSTRAINTS (enforced by Service, not Repository):
 * - sourceSlotId != targetSlotId
 * - Both slots must belong to the same ActionSequence
 * - 0 <= time <= ActionSequence.duration
 * - distance >= 0 (null = unspecified)
 * - targetBodyPart must be valid ActionBodyPart
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionInteractionPoint } from '@hairuibo/shared-types';
import type { CreateActionInteractionPointInput, UpdateActionInteractionPointInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionInteractionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_interaction_point';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionInteractionPoint {
    return {
      id: row['id'] as string,
      sequenceId: row['sequence_id'] as string,
      sourceSlotId: row['source_slot_id'] as string,
      targetSlotId: row['target_slot_id'] as string,
      interactionType: row['interaction_type'] as ActionInteractionPoint['interactionType'],
      time: row['time'] as number,
      targetBodyPart: row['target_body_part'] as ActionInteractionPoint['targetBodyPart'],
      distance: row['distance'] as number | null,
      facing: row['facing'] as string | null,
      relativePosition: row['relative_position'] as string | null,
      notes: row['notes'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionInteractionPoint | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findBySequenceId(sequenceId: string): ActionInteractionPoint[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? ORDER BY time ASC, id ASC`)
      .all(sequenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findBySequenceIdAndSlotId(sequenceId: string, slotId: string): ActionInteractionPoint[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE sequence_id = ? AND (source_slot_id = ? OR target_slot_id = ?) ORDER BY time ASC`,
      )
      .all(sequenceId, slotId, slotId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  existsBySequenceIdAndSlotId(sequenceId: string, slotId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM ${this.tableName} WHERE sequence_id = ? AND (source_slot_id = ? OR target_slot_id = ?) LIMIT 1`,
      )
      .get(sequenceId, slotId, slotId);
    return row !== undefined;
  }

  countBySequenceId(sequenceId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE sequence_id = ?`)
      .get(sequenceId) as Record<string, unknown>;
    return (row['cnt'] as number | null) ?? 0;
  }

  create(input: CreateActionInteractionPointInput): ActionInteractionPoint {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, sequence_id, source_slot_id, target_slot_id, interaction_type, time, target_body_part, distance, facing, relative_position, notes, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sequenceId,
        input.sourceSlotId,
        input.targetSlotId,
        input.interactionType,
        input.time,
        input.targetBodyPart ?? null,
        input.distance ?? null,
        input.facing ?? null,
        input.relativePosition ?? null,
        input.notes ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-interaction-repository.ts',
    );
  }

  update(id: string, input: UpdateActionInteractionPointInput): ActionInteractionPoint {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NOT_FOUND,
        `ActionInteractionPoint not found: ${id}`,
      );
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.interactionType !== undefined) {
      sets.push('interaction_type = ?');
      params.push(input.interactionType);
    }
    if (input.time !== undefined) {
      sets.push('time = ?');
      params.push(input.time);
    }
    if (input.targetBodyPart !== undefined) {
      sets.push('target_body_part = ?');
      params.push(input.targetBodyPart);
    }
    if (input.distance !== undefined) {
      sets.push('distance = ?');
      params.push(input.distance);
    }
    if (input.facing !== undefined) {
      sets.push('facing = ?');
      params.push(input.facing);
    }
    if (input.relativePosition !== undefined) {
      sets.push('relative_position = ?');
      params.push(input.relativePosition);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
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
      'Expected defined value (this.findById(id)) in action-interaction-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteBySequenceId(sequenceId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE sequence_id = ?`).run(sequenceId);
  }
}

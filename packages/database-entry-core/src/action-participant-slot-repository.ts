/**
 * Action Participant Slot Repository (M08-A14)
 *
 * Data access layer for ActionParticipantSlot entities.
 * N participants per ActionSequence. slotId is stable identity.
 * Does NOT contain Character.id.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionParticipantSlot } from '@hairuibo/shared-types';
import type { CreateActionParticipantSlotInput, UpdateActionParticipantSlotInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionParticipantSlotRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_participant_slot';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionParticipantSlot {
    return {
      id: row['id'] as string,
      sequenceId: row['sequence_id'] as string,
      slotId: row['slot_id'] as string,
      label: row['label'] as string,
      role: row['role'] as string,
      description: row['description'] as string | null,
      orderIndex: row['order_index'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionParticipantSlot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findBySequenceId(sequenceId: string): ActionParticipantSlot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? ORDER BY order_index ASC`)
      .all(sequenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findBySequenceIdAndSlotId(sequenceId: string, slotId: string): ActionParticipantSlot | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? AND slot_id = ?`)
      .get(sequenceId, slotId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  existsBySequenceIdAndSlotId(sequenceId: string, slotId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE sequence_id = ? AND slot_id = ? LIMIT 1`)
      .get(sequenceId, slotId);
    return row !== undefined;
  }

  create(input: CreateActionParticipantSlotInput): ActionParticipantSlot {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, sequence_id, slot_id, label, role, description, order_index, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sequenceId,
        input.slotId,
        input.label,
        input.role,
        input.description ?? null,
        input.orderIndex ?? 0,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-participant-slot-repository.ts',
    );
  }

  update(id: string, input: UpdateActionParticipantSlotInput): ActionParticipantSlot {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantSlot not found: ${id}`,
      );
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.label !== undefined) {
      sets.push('label = ?');
      params.push(input.label);
    }
    if (input.role !== undefined) {
      sets.push('role = ?');
      params.push(input.role);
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
      'Expected defined value (this.findById(id)) in action-participant-slot-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteBySequenceId(sequenceId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE sequence_id = ?`).run(sequenceId);
  }
}

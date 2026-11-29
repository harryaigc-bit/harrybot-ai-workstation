/**
 * Dialogue Participant Slot Repository (M08-A16)
 *
 * Data access layer for DialogueParticipantSlot entities.
 * Participant slots represent role/identity positions within a DialogueCase.
 *
 * HARD CONSTRAINTS (enforced by Service, not Repository):
 * - slotId is unique within a DialogueCase
 * - No Character.id in Global Dialogue tables
 * - Cannot delete slot referenced by DialogueTurn.speakerSlotId
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DialogueParticipantSlot } from '@hairuibo/shared-types';
import type {
  CreateDialogueParticipantSlotInput,
  UpdateDialogueParticipantSlotInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DialogueParticipantSlotRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_dialogue_participant_slot';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): DialogueParticipantSlot {
    return {
      id: row['id'] as string,
      dialogueCaseId: row['dialogue_case_id'] as string,
      slotId: row['slot_id'] as string,
      label: row['label'] as string,
      role: row['role'] as string,
      description: row['description'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): DialogueParticipantSlot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id);
    return row ? this.mapRow(row as Record<string, unknown>) : null;
  }

  findByCaseId(dialogueCaseId: string): DialogueParticipantSlot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE dialogue_case_id = ? ORDER BY slot_id`)
      .all(dialogueCaseId);
    return (rows as Record<string, unknown>[]).map((r) => this.mapRow(r));
  }

  findByCaseIdAndSlotId(dialogueCaseId: string, slotId: string): DialogueParticipantSlot | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE dialogue_case_id = ? AND slot_id = ?`)
      .get(dialogueCaseId, slotId);
    return row ? this.mapRow(row as Record<string, unknown>) : null;
  }

  existsByCaseIdAndSlotId(dialogueCaseId: string, slotId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE dialogue_case_id = ? AND slot_id = ?`)
      .get(dialogueCaseId, slotId);
    return row !== undefined;
  }

  countByCaseId(dialogueCaseId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE dialogue_case_id = ?`)
      .get(dialogueCaseId);
    return (row as Record<string, unknown>)['cnt'] as number;
  }

  create(input: CreateDialogueParticipantSlotInput): DialogueParticipantSlot {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `
      INSERT INTO ${this.tableName} (id, dialogue_case_id, slot_id, label, role, description, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        id,
        input.dialogueCaseId,
        input.slotId,
        input.label,
        input.role,
        input.description ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in dialogue-participant-slot-repository.ts',
    );
  }

  update(id: string, input: UpdateDialogueParticipantSlotInput): DialogueParticipantSlot | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = [];
    const values: unknown[] = [];

    if (input.label !== undefined) {
      sets.push('label = ?');
      values.push(input.label);
    }
    if (input.role !== undefined) {
      sets.push('role = ?');
      values.push(input.role);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      values.push(input.description);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      values.push(input.metadata);
    }

    if (sets.length === 0) return existing;

    sets.push('updated_at = ?');
    values.push(now);
    values.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  deleteByCaseId(dialogueCaseId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE dialogue_case_id = ?`)
      .run(dialogueCaseId);
    return result.changes;
  }
}

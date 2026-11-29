/**
 * Dialogue Turn Repository (M08-A16)
 *
 * Data access layer for DialogueTurn entities.
 * Turns are ordered by `turn_index` within a DialogueCase.
 *
 * HARD CONSTRAINTS (enforced by Service, not Repository):
 * - turn_index must be unique within a DialogueCase
 * - speakerSlotId must reference a ParticipantSlot in the same DialogueCase
 * - responseToTurnId must reference a Turn in the same DialogueCase
 * - No self-reference, no circular response graph
 * - actionRef must reference DatabaseEntry(ACTION)
 * - expressionRef must reference DatabaseEntry(EXPRESSION)
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DialogueTurn } from '@hairuibo/shared-types';
import type { CreateDialogueTurnInput, UpdateDialogueTurnInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DialogueTurnRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_dialogue_turn';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): DialogueTurn {
    return {
      id: row['id'] as string,
      dialogueCaseId: row['dialogue_case_id'] as string,
      index: row['turn_index'] as number,
      speakerSlotId: row['speaker_slot_id'] as string,
      text: row['content'] as string,
      speechSpeed: row['speech_speed'] as number | null,
      pause: row['pause_duration'] as number | null,
      emphasis: row['emphasis'] as string | null,
      tone: row['tone'] as string | null,
      subtext: row['subtext'] as string | null,
      intention: row['intention'] as string | null,
      responseToTurnId: row['response_to_turn_id'] as string | null,
      actionRef: row['action_ref'] as string | null,
      expressionRef: row['expression_ref'] as string | null,
      gaze: row['gaze'] as string | null,
      breath: row['breath'] as string | null,
      performanceNote: row['performance_note'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): DialogueTurn | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id);
    return row ? this.mapRow(row as Record<string, unknown>) : null;
  }

  findByCaseId(dialogueCaseId: string): DialogueTurn[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE dialogue_case_id = ? ORDER BY turn_index`)
      .all(dialogueCaseId);
    return (rows as Record<string, unknown>[]).map((r) => this.mapRow(r));
  }

  countByCaseId(dialogueCaseId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE dialogue_case_id = ?`)
      .get(dialogueCaseId);
    return (row as Record<string, unknown>)['cnt'] as number;
  }

  existsByCaseIdAndIndex(dialogueCaseId: string, index: number): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE dialogue_case_id = ? AND turn_index = ?`)
      .get(dialogueCaseId, index);
    return row !== undefined;
  }

  countBySpeakerSlotId(dialogueCaseId: string, speakerSlotId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE dialogue_case_id = ? AND speaker_slot_id = ?`,
      )
      .get(dialogueCaseId, speakerSlotId);
    return (row as Record<string, unknown>)['cnt'] as number;
  }

  findByResponseToTurnId(turnId: string): DialogueTurn[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE response_to_turn_id = ?`)
      .all(turnId);
    return (rows as Record<string, unknown>[]).map((r) => this.mapRow(r));
  }

  create(input: CreateDialogueTurnInput): DialogueTurn {
    const id = generateUuid();
    const now = nowIso();
    // Migrated M08 schemas retain speaker_role; its authored owner is the slot.
    const hasLegacyRole = this.db
      .prepare(`PRAGMA table_info(${this.tableName})`)
      .all()
      .some((column) => (column as { name: string }).name === 'speaker_role');
    const legacyColumn = hasLegacyRole ? ', speaker_role' : '';
    const legacyValue = hasLegacyRole
      ? ', (SELECT role FROM t_dialogue_participant_slot WHERE dialogue_case_id = ? AND slot_id = ?)'
      : '';
    this.db
      .prepare(
        `
      INSERT INTO ${this.tableName} (
        id, dialogue_case_id, turn_index, speaker_slot_id, content,
        speech_speed, pause_duration, emphasis, tone, subtext, intention,
        response_to_turn_id, action_ref, expression_ref,
        gaze, breath, performance_note, metadata, created_at, updated_at${legacyColumn}
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${legacyValue})
    `,
      )
      .run(
        id,
        input.dialogueCaseId,
        input.index,
        input.speakerSlotId,
        input.text,
        input.speechSpeed ?? null,
        input.pause ?? null,
        input.emphasis ?? null,
        input.tone ?? null,
        input.subtext ?? null,
        input.intention ?? null,
        input.responseToTurnId ?? null,
        input.actionRef ?? null,
        input.expressionRef ?? null,
        input.gaze ?? null,
        input.breath ?? null,
        input.performanceNote ?? null,
        input.metadata ?? null,
        now,
        now,
        ...(hasLegacyRole ? [input.dialogueCaseId, input.speakerSlotId] : []),
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in dialogue-turn-repository.ts',
    );
  }

  update(id: string, input: UpdateDialogueTurnInput): DialogueTurn | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = [];
    const values: unknown[] = [];

    if (input.index !== undefined) {
      sets.push('turn_index = ?');
      values.push(input.index);
    }
    if (input.speakerSlotId !== undefined) {
      sets.push('speaker_slot_id = ?');
      values.push(input.speakerSlotId);
    }
    if (input.text !== undefined) {
      sets.push('content = ?');
      values.push(input.text);
    }
    if (input.speechSpeed !== undefined) {
      sets.push('speech_speed = ?');
      values.push(input.speechSpeed);
    }
    if (input.pause !== undefined) {
      sets.push('pause_duration = ?');
      values.push(input.pause);
    }
    if (input.emphasis !== undefined) {
      sets.push('emphasis = ?');
      values.push(input.emphasis);
    }
    if (input.tone !== undefined) {
      sets.push('tone = ?');
      values.push(input.tone);
    }
    if (input.subtext !== undefined) {
      sets.push('subtext = ?');
      values.push(input.subtext);
    }
    if (input.intention !== undefined) {
      sets.push('intention = ?');
      values.push(input.intention);
    }
    if (input.responseToTurnId !== undefined) {
      sets.push('response_to_turn_id = ?');
      values.push(input.responseToTurnId);
    }
    if (input.actionRef !== undefined) {
      sets.push('action_ref = ?');
      values.push(input.actionRef);
    }
    if (input.expressionRef !== undefined) {
      sets.push('expression_ref = ?');
      values.push(input.expressionRef);
    }
    if (input.gaze !== undefined) {
      sets.push('gaze = ?');
      values.push(input.gaze);
    }
    if (input.breath !== undefined) {
      sets.push('breath = ?');
      values.push(input.breath);
    }
    if (input.performanceNote !== undefined) {
      sets.push('performance_note = ?');
      values.push(input.performanceNote);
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

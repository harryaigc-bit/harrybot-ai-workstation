/**
 * Action Phase Repository (M08-A14)
 *
 * Data access layer for ActionPhase entities.
 * Time segments on the shared timeline. V1: no overlap.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionPhase } from '@hairuibo/shared-types';
import type { CreateActionPhaseInput, UpdateActionPhaseInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionPhaseRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_phase';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionPhase {
    return {
      id: row['id'] as string,
      sequenceId: row['sequence_id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      orderIndex: row['order_index'] as number,
      startTime: row['start_time'] as number,
      endTime: row['end_time'] as number,
      phaseType: row['phase_type'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionPhase | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findBySequenceId(sequenceId: string): ActionPhase[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? ORDER BY order_index ASC`)
      .all(sequenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findBySequenceIdOrderByTime(sequenceId: string): ActionPhase[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE sequence_id = ? ORDER BY start_time ASC`)
      .all(sequenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  existsBySequenceIdAndOrderIndex(sequenceId: string, orderIndex: number): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE sequence_id = ? AND order_index = ? LIMIT 1`)
      .get(sequenceId, orderIndex);
    return row !== undefined;
  }

  create(input: CreateActionPhaseInput): ActionPhase {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, sequence_id, name, description, order_index, start_time, end_time, phase_type, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sequenceId,
        input.name,
        input.description ?? null,
        input.orderIndex,
        input.startTime,
        input.endTime,
        input.phaseType ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-phase-repository.ts',
    );
  }

  update(id: string, input: UpdateActionPhaseInput): ActionPhase {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${id}`,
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
    if (input.startTime !== undefined) {
      sets.push('start_time = ?');
      params.push(input.startTime);
    }
    if (input.endTime !== undefined) {
      sets.push('end_time = ?');
      params.push(input.endTime);
    }
    if (input.phaseType !== undefined) {
      sets.push('phase_type = ?');
      params.push(input.phaseType);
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
      'Expected defined value (this.findById(id)) in action-phase-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteBySequenceId(sequenceId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE sequence_id = ?`).run(sequenceId);
  }
}

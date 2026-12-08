import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionSequence } from '@hairuibo/shared-types';
import type { CreateActionSequenceInput, UpdateActionSequenceInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export class ActionSequenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_sequence';
  constructor(db: Database.Database) {
    this.db = db;
  }
  private mapRow(row: Record<string, unknown>): ActionSequence {
    return {
      id: row['id'] as string,
      actionId: row['action_id'] as string,
      duration: row['duration'] as number,
      timelineUnit: row['timeline_unit'] as string as 'MILLISECONDS',
      description: row['description'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
  findById(id: string): ActionSequence | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByActionId(actionId: string): ActionSequence | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE action_id = ? AND deleted_at IS NULL`)
      .get(actionId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findAll(): ActionSequence[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY created_at ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  create(input: CreateActionSequenceInput): ActionSequence {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, action_id, duration, timeline_unit, description, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.actionId,
        input.duration ?? 0,
        'MILLISECONDS',
        input.description ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-sequence-repository.ts',
    );
  }
  update(id: string, input: UpdateActionSequenceInput): ActionSequence {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${id}`,
      );
    }
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.duration !== undefined) {
      sets.push('duration = ?');
      params.push(input.duration);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }
    if (sets.length === 0) {
      return existing;
    }
    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-sequence-repository.ts',
    );
  }
  softDelete(id: string): void {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, id);
  }
  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }
  existsByActionId(actionId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE action_id = ? AND deleted_at IS NULL LIMIT 1`)
      .get(actionId);
    return row !== undefined;
  }
}

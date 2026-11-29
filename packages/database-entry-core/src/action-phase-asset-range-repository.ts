/**
 * Action Phase Asset Range Repository (M08-A14)
 *
 * Data access layer for ActionPhaseAssetRange entities.
 * Links a phase to a source video time range via existing ActionAssetReference.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionPhaseAssetRange } from '@hairuibo/shared-types';
import type { CreateActionPhaseAssetRangeInput, UpdateActionPhaseAssetRangeInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionPhaseAssetRangeRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_phase_asset_range';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionPhaseAssetRange {
    return {
      id: row['id'] as string,
      phaseId: row['phase_id'] as string,
      assetReferenceId: row['asset_reference_id'] as string,
      sourceStartTime: row['source_start_time'] as number,
      sourceEndTime: row['source_end_time'] as number,
      notes: row['notes'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionPhaseAssetRange | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByPhaseId(phaseId: string): ActionPhaseAssetRange[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE phase_id = ?`)
      .all(phaseId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  create(input: CreateActionPhaseAssetRangeInput): ActionPhaseAssetRange {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, phase_id, asset_reference_id, source_start_time, source_end_time, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.phaseId,
        input.assetReferenceId,
        input.sourceStartTime,
        input.sourceEndTime,
        input.notes ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-phase-asset-range-repository.ts',
    );
  }

  update(id: string, input: UpdateActionPhaseAssetRangeInput): ActionPhaseAssetRange {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ASSET_RANGE_NOT_FOUND,
        `ActionPhaseAssetRange not found: ${id}`,
      );
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.sourceStartTime !== undefined) {
      sets.push('source_start_time = ?');
      params.push(input.sourceStartTime);
    }
    if (input.sourceEndTime !== undefined) {
      sets.push('source_end_time = ?');
      params.push(input.sourceEndTime);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
    }
    if (sets.length === 0) return existing;
    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-phase-asset-range-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByPhaseId(phaseId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE phase_id = ?`).run(phaseId);
  }
}

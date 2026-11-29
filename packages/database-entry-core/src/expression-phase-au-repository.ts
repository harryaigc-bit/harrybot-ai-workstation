/**
 * Expression Phase AU Repository (M08-A11)
 *
 * Data access layer for ExpressionPhaseAU entities.
 * Each row represents an AU intensity override for a specific phase.
 *
 * UNIQUE(phase_id, au_number) ensures one AU override per phase.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ExpressionPhaseAU } from '@hairuibo/shared-types';
import type { CreateExpressionPhaseAUInput, UpdateExpressionPhaseAUInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ExpressionPhaseAURepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_expression_phase_au';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ExpressionPhaseAU {
    return {
      id: row['id'] as string,
      phaseId: row['phase_id'] as string,
      auNumber: row['au_number'] as string,
      intensity: row['intensity'] as number,
      ...(typeof row['left_value'] === 'number' && typeof row['right_value'] === 'number'
        ? { leftValue: row['left_value'], rightValue: row['right_value'] }
        : {}),
      lateralityOverride: row['laterality_override'] as string | null,
      weight: row['weight'] as number | null,
      notes: row['notes'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ExpressionPhaseAU | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByPhaseId(phaseId: string): ExpressionPhaseAU[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE phase_id = ? ORDER BY au_number ASC`)
      .all(phaseId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByPhaseAndAu(phaseId: string, auNumber: string): ExpressionPhaseAU | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE phase_id = ? AND au_number = ?`)
      .get(phaseId, auNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateExpressionPhaseAUInput): ExpressionPhaseAU {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, phase_id, au_number, intensity, laterality_override, weight, notes, created_at, updated_at, left_value, right_value)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.phaseId,
        input.auNumber,
        input.intensity,
        input.lateralityOverride ?? null,
        input.weight ?? null,
        input.notes ?? null,
        now,
        now,
        input.leftValue ?? null,
        input.rightValue ?? null,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-phase-au-repository.ts',
    );
  }

  update(id: string, input: UpdateExpressionPhaseAUInput): ExpressionPhaseAU {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_AU_NOT_FOUND,
        `Expression Phase AU not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.leftValue !== undefined || input.rightValue !== undefined) {
      sets.push('left_value = ?', 'right_value = ?');
      params.push(input.leftValue ?? null, input.rightValue ?? null);
    } else if (input.intensity !== undefined || input.lateralityOverride !== undefined) {
      sets.push('left_value = NULL', 'right_value = NULL');
    }
    if (input.intensity !== undefined) {
      sets.push('intensity = ?');
      params.push(input.intensity);
    }
    if (input.lateralityOverride !== undefined) {
      sets.push('laterality_override = ?');
      params.push(input.lateralityOverride);
    }
    if (input.weight !== undefined) {
      sets.push('weight = ?');
      params.push(input.weight);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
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
      'Expected defined value (this.findById(id)) in expression-phase-au-repository.ts',
    );
  }

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByPhaseId(phaseId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE phase_id = ?`).run(phaseId);
  }
}

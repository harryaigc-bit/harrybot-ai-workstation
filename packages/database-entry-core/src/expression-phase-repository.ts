/**
 * Expression Phase Repository (M08-A11)
 *
 * Data access layer for ExpressionPhase entities (DYNAMIC expression phases).
 * Fixed professional order: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3).
 *
 * Override fields (gaze/blink/lips/jaw) inherit from Expression base when null.
 * UNIQUE(expression_id, phase_type) ensures one phase per type per expression.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ExpressionPhase } from '@hairuibo/shared-types';
import type { CreateExpressionPhaseInput, UpdateExpressionPhaseInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

const VALID_PHASE_TYPES = ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'] as const;
const PHASE_ORDER_MAP: Record<string, number> = { ONSET: 0, PEAK: 1, HOLD: 2, RECOVERY: 3 };

export class ExpressionPhaseRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_expression_phase';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ExpressionPhase {
    return {
      id: row['id'] as string,
      expressionId: row['expression_id'] as string,
      phaseType: row['phase_type'] as 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY',
      orderIndex: row['order_index'] as number,
      duration: row['duration'] as number | null,
      gazeDirectionOverride: row['gaze_direction_override'] as string | null,
      gazeIntensityOverride: row['gaze_intensity_override'] as number | null,
      blinkModeOverride: row['blink_mode_override'] as string | null,
      blinkRateOverride: row['blink_rate_override'] as number | null,
      lipsStateOverride: row['lips_state_override'] as string | null,
      lipsIntensityOverride: row['lips_intensity_override'] as number | null,
      jawStateOverride: row['jaw_state_override'] as string | null,
      jawIntensityOverride: row['jaw_intensity_override'] as number | null,
      performanceNote: row['performance_note'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  /** Get the canonical order index for a phase type */
  static getPhaseOrder(phaseType: string): number {
    return PHASE_ORDER_MAP[phaseType] ?? -1;
  }

  /** Validate phase type */
  static isValidPhaseType(phaseType: string): boolean {
    return VALID_PHASE_TYPES.includes(phaseType as (typeof VALID_PHASE_TYPES)[number]);
  }

  findById(id: string): ExpressionPhase | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByExpressionId(expressionId: string): ExpressionPhase[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE expression_id = ? ORDER BY order_index ASC`)
      .all(expressionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByExpressionAndPhaseType(expressionId: string, phaseType: string): ExpressionPhase | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE expression_id = ? AND phase_type = ?`)
      .get(expressionId, phaseType) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  countByExpressionId(expressionId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE expression_id = ?`)
      .get(expressionId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  create(input: CreateExpressionPhaseInput): ExpressionPhase {
    const id = generateUuid();
    const now = nowIso();
    const orderIndex =
      (input.orderIndex as number | undefined) ??
      ExpressionPhaseRepository.getPhaseOrder(input.phaseType);

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (
          id, expression_id, phase_type, order_index, duration,
          gaze_direction_override, gaze_intensity_override,
          blink_mode_override, blink_rate_override,
          lips_state_override, lips_intensity_override,
          jaw_state_override, jaw_intensity_override,
          performance_note, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.expressionId,
        input.phaseType,
        orderIndex,
        input.duration ?? null,
        input.gazeDirectionOverride ?? null,
        input.gazeIntensityOverride ?? null,
        input.blinkModeOverride ?? null,
        input.blinkRateOverride ?? null,
        input.lipsStateOverride ?? null,
        input.lipsIntensityOverride ?? null,
        input.jawStateOverride ?? null,
        input.jawIntensityOverride ?? null,
        input.performanceNote ?? null,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-phase-repository.ts',
    );
  }

  update(id: string, input: UpdateExpressionPhaseInput): ExpressionPhase {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_NOT_FOUND,
        `Expression Phase not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.duration !== undefined) {
      sets.push('duration = ?');
      params.push(input.duration);
    }
    if (input.gazeDirectionOverride !== undefined) {
      sets.push('gaze_direction_override = ?');
      params.push(input.gazeDirectionOverride);
    }
    if (input.gazeIntensityOverride !== undefined) {
      sets.push('gaze_intensity_override = ?');
      params.push(input.gazeIntensityOverride);
    }
    if (input.blinkModeOverride !== undefined) {
      sets.push('blink_mode_override = ?');
      params.push(input.blinkModeOverride);
    }
    if (input.blinkRateOverride !== undefined) {
      sets.push('blink_rate_override = ?');
      params.push(input.blinkRateOverride);
    }
    if (input.lipsStateOverride !== undefined) {
      sets.push('lips_state_override = ?');
      params.push(input.lipsStateOverride);
    }
    if (input.lipsIntensityOverride !== undefined) {
      sets.push('lips_intensity_override = ?');
      params.push(input.lipsIntensityOverride);
    }
    if (input.jawStateOverride !== undefined) {
      sets.push('jaw_state_override = ?');
      params.push(input.jawStateOverride);
    }
    if (input.jawIntensityOverride !== undefined) {
      sets.push('jaw_intensity_override = ?');
      params.push(input.jawIntensityOverride);
    }
    if (input.performanceNote !== undefined) {
      sets.push('performance_note = ?');
      params.push(input.performanceNote);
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
      'Expected defined value (this.findById(id)) in expression-phase-repository.ts',
    );
  }

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByExpressionId(expressionId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE expression_id = ?`).run(expressionId);
  }
}

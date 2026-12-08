import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ExpressionAction,
  ExpressionActionRelationType,
  ExpressionActionPhaseAlignment,
} from '@hairuibo/shared-types';
import type { CreateExpressionActionInput, UpdateExpressionActionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export class ExpressionActionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_expression_action';
  constructor(db: Database.Database) {
    this.db = db;
  }
  private mapRow(row: Record<string, unknown>): ExpressionAction {
    return {
      id: row['id'] as string,
      entryId: row['entry_id'] as string,
      expressionId: row['expression_id'] as string,
      actionId: row['action_id'] as string,
      relationType: row['relation_type'] as ExpressionActionRelationType,
      intensity: row['intensity'] as number,
      phaseAlignment: row['phase_alignment'] as ExpressionActionPhaseAlignment,
      phaseOffsetMs: row['phase_offset_ms'] as number | null,
      emotionContext: row['emotion_context'] as string | null,
      performanceNotes: row['performance_notes'] as string | null,
      promptDescription: row['prompt_description'] as string | null,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: row['deleted_at'] as string | null,
    };
  }
  findById(id: string): ExpressionAction | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByEntryId(entryId: string): ExpressionAction | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND deleted_at IS NULL`)
      .get(entryId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByExpressionAndAction(expressionId: string, actionId: string): ExpressionAction | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE expression_id = ? AND action_id = ? AND deleted_at IS NULL`,
      )
      .get(expressionId, actionId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByExpressionId(expressionId: string): ExpressionAction[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE expression_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(expressionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  findByActionId(actionId: string): ExpressionAction[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE action_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(actionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  findByRelationType(relationType: ExpressionActionRelationType): ExpressionAction[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE relation_type = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(relationType) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  findAll(limit = 100, offset = 0): ExpressionAction[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  count(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE deleted_at IS NULL`)
      .get() as Record<string, unknown>;
    return (row['cnt'] ?? 0) as number;
  }
  create(input: CreateExpressionActionInput): ExpressionAction {
    const id = generateUuid();
    const now = nowIso();
    const intensity = input.intensity ?? 1.0;
    const phaseAlignment = input.phaseAlignment ?? 'NONE';
    const sortOrder = input.sortOrder ?? 0;
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (
          id, entry_id, expression_id, action_id, relation_type, intensity,
          phase_alignment, phase_offset_ms, emotion_context, performance_notes,
          prompt_description, sort_order, metadata, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.entryId,
        input.expressionId,
        input.actionId,
        input.relationType,
        intensity,
        phaseAlignment,
        input.phaseOffsetMs ?? null,
        input.emotionContext ?? null,
        input.performanceNotes ?? null,
        input.promptDescription ?? null,
        sortOrder,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-action-repository.ts',
    );
  }
  update(id: string, input: UpdateExpressionActionInput): ExpressionAction {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_NOT_FOUND,
        `ExpressionAction not found: ${id}`,
      );
    }
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.relationType !== undefined) {
      sets.push('relation_type = ?');
      params.push(input.relationType);
    }
    if (input.intensity !== undefined) {
      sets.push('intensity = ?');
      params.push(input.intensity);
    }
    if (input.phaseAlignment !== undefined) {
      sets.push('phase_alignment = ?');
      params.push(input.phaseAlignment);
    }
    if (input.phaseOffsetMs !== undefined) {
      sets.push('phase_offset_ms = ?');
      params.push(input.phaseOffsetMs);
    }
    if (input.emotionContext !== undefined) {
      sets.push('emotion_context = ?');
      params.push(input.emotionContext);
    }
    if (input.performanceNotes !== undefined) {
      sets.push('performance_notes = ?');
      params.push(input.performanceNotes);
    }
    if (input.promptDescription !== undefined) {
      sets.push('prompt_description = ?');
      params.push(input.promptDescription);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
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
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
      )
      .run(...params);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-action-repository.ts',
    );
  }
  softDelete(id: string): void {
    const now = nowIso();
    const result = this.db
      .prepare(
        `UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
      )
      .run(now, now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_NOT_FOUND,
        `ExpressionAction not found or already deleted: ${id}`,
      );
    }
  }
  hardDelete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }
  existsByExpressionId(expressionId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM ${this.tableName} WHERE expression_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .get(expressionId);
    return row !== undefined;
  }
  existsByActionId(actionId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM ${this.tableName} WHERE action_id = ? AND deleted_at IS NULL LIMIT 1`)
      .get(actionId);
    return row !== undefined;
  }
  existsPair(expressionId: string, actionId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM ${this.tableName} WHERE expression_id = ? AND action_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .get(expressionId, actionId);
    return row !== undefined;
  }
}

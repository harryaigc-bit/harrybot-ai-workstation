/**
 * Expression Asset Reference Repository (M08-A11)
 *
 * Data access layer for ExpressionAssetReference entities.
 * Links Expression to M04 Asset Engine assets.
 * All media goes through Asset Engine — no BLOB, no file path.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ExpressionAssetReference } from '@hairuibo/shared-types';
import type {
  CreateExpressionAssetReferenceInput,
  UpdateExpressionAssetReferenceInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ExpressionAssetReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_expression_asset_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ExpressionAssetReference {
    return {
      id: row['id'] as string,
      expressionId: row['expression_id'] as string,
      assetId: row['asset_id'] as string,
      role: row['role'] as 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER',
      notes: row['notes'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ExpressionAssetReference | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByExpressionId(expressionId: string): ExpressionAssetReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE expression_id = ? ORDER BY role ASC, created_at ASC`,
      )
      .all(expressionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByExpressionAndRole(expressionId: string, role: string): ExpressionAssetReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE expression_id = ? AND role = ? ORDER BY created_at ASC`,
      )
      .all(expressionId, role) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  create(input: CreateExpressionAssetReferenceInput): ExpressionAssetReference {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, expression_id, asset_id, role, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.expressionId, input.assetId, input.role, input.notes ?? null, now, now);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-asset-reference-repository.ts',
    );
  }

  update(id: string, input: UpdateExpressionAssetReferenceInput): ExpressionAssetReference {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ASSET_NOT_FOUND,
        `Expression Asset Reference not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.role !== undefined) {
      sets.push('role = ?');
      params.push(input.role);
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
      'Expected defined value (this.findById(id)) in expression-asset-reference-repository.ts',
    );
  }

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByExpressionId(expressionId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE expression_id = ?`).run(expressionId);
  }
}

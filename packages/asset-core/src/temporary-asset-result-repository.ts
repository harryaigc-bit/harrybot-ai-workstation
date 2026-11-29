/**
 * Temporary Asset Result Repository
 *
 * Data access layer for TemporaryAssetResult entities in project.db.
 * Independent status system from formal Asset lifecycle.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  TemporaryAssetResult,
  CreateTemporaryAssetResultInput,
  UpdateTemporaryAssetResultInput,
} from './types';

export class TemporaryAssetResultRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_temporary_asset_result';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemporaryAssetResult {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      tempPath: row['temp_path'] as string,
      type: row['type'] as string,
      mime: row['mime'] as string | null,
      size: row['size'] as number | null,
      hash: row['hash'] as string | null,
      generationProvenanceDraft: row['generation_provenance_draft'] as string | null,
      status: row['status'] as string,
      promotedAssetId: row['promoted_asset_id'] as string | null,
      expiresAt: row['expires_at'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): TemporaryAssetResult | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): TemporaryAssetResult | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listByProject(projectId: string, limit = 100, offset = 0): TemporaryAssetResult[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(projectId, limit, offset) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  listExpired(projectId: string): TemporaryAssetResult[] {
    const now = nowIso();
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? AND status = 'ACTIVE' AND expires_at <= ?`,
      )
      .all(projectId, now) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  create(input: CreateTemporaryAssetResultInput): TemporaryAssetResult {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (
          id, project_id, temp_path, type, mime, size, hash,
          generation_provenance_draft, status, promoted_asset_id, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.tempPath,
        input.type,
        input.mime ?? null,
        input.size ?? null,
        input.hash ?? null,
        input.generationProvenanceDraft ?? null,
        'ACTIVE',
        null,
        input.expiresAt,
        now,
        now,
      );

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.TEMP_ASSET_NOT_FOUND,
        `Created temp result not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  update(id: string, input: UpdateTemporaryAssetResultInput): TemporaryAssetResult | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.status !== undefined) {
      sets.push('status = ?');
      params.push(input.status);
    }
    if (input.promotedAssetId !== undefined) {
      sets.push('promoted_asset_id = ?');
      params.push(input.promotedAssetId);
    }

    const sql = `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`;
    params.push(id);

    this.db.prepare(sql).run(...params);
    return this.findById(id);
  }

  deleteById(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  deleteByProjectId(projectId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE project_id = ?`)
      .run(projectId);
    return result.changes;
  }
}

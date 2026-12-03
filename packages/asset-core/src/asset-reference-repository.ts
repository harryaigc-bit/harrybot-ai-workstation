/**
 * Asset Reference Repository
 *
 * Data access layer for AssetReference entities in project.db.
 * Universal reference model: one Asset can be referenced by multiple targets.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { AssetReference, CreateAssetReferenceInput, AssetQueryResult } from './types';

export class AssetReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): AssetReference {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      assetId: row['asset_id'] as string,
      domainType: row['domain_type'] as string,
      targetType: row['target_type'] as string,
      targetId: row['target_id'] as string,
      role: row['role'] as string,
      context: row['context'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): AssetReference | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByAssetId(assetId: string): AssetQueryResult<AssetReference> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE asset_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE asset_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(assetId) as { total: number };
    const rows = this.db.prepare(dataSql).all(assetId) as Record<string, unknown>[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  findByTarget(targetType: string, targetId: string, projectId: string): AssetQueryResult<AssetReference> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE target_type = ? AND target_id = ? AND project_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE target_type = ? AND target_id = ? AND project_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(targetType, targetId, projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(targetType, targetId, projectId) as Record<string, unknown>[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  findByRole(role: string, projectId: string): AssetQueryResult<AssetReference> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE role = ? AND project_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE role = ? AND project_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(role, projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(role, projectId) as Record<string, unknown>[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  countByAssetId(assetId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE asset_id = ?`)
      .get(assetId) as { count: number };
    return row.count;
  }

  create(input: CreateAssetReferenceInput): AssetReference {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, project_id, asset_id, domain_type, target_type, target_id, role, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          input.assetId,
          input.domainType,
          input.targetType,
          input.targetId,
          input.role,
          input.context ?? null,
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REFERENCE_ATTACH_FAILED,
        `Failed to attach reference: ${message}`,
        { assetId: input.assetId, targetType: input.targetType, targetId: input.targetId },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REFERENCE_ATTACH_FAILED,
        `Created reference not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  deleteById(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  deleteByAssetId(assetId: string): number {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE asset_id = ?`).run(assetId);
    return result.changes;
  }
}

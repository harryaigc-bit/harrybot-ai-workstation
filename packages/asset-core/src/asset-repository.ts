/**
 * Asset Repository
 *
 * Data access layer for Asset entities in project.db.
 * Provides CRUD, filtering, and lifecycle state queries.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  Asset,
  CreateAssetInput,
  UpdateAssetInput,
  AssetListFilter,
  AssetQueryResult,
} from './types';

// ---- Asset Repository ----

export class AssetRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): Asset {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      type: row['type'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      mimeType: row['mime_type'] as string,
      storagePath: row['storage_path'] as string,
      sizeBytes: row['size_bytes'] as number,
      hashSha256: row['hash_sha256'] as string,
      width: row['width'] as number | null,
      height: row['height'] as number | null,
      durationMs: row['duration_ms'] as number | null,
      metadata: row['metadata'] as string | null,
      lifecycleState: row['lifecycle_state'] as string,
      healthState: row['health_state'] as string,
      currentVersionId: row['current_version_id'] as string | null,
      previousVersionId: row['previous_version_id'] as string | null,
      recycledAt: row['recycled_at'] as string | null,
      purgeAfter: row['purge_after'] as string | null,
      deletedAt: row['deleted_at'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): Asset | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string, includeDeleted = false): Asset | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND (? OR deleted_at IS NULL)`)
      .get(id, projectId, includeDeleted ? 1 : 0) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByHash(hashSha256: string, projectId: string): Asset | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE hash_sha256 = ? AND project_id = ? AND lifecycle_state = 'ACTIVE'`,
      )
      .get(hashSha256, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  list(
    projectId: string,
    filter?: AssetListFilter,
    limit = 100,
    offset = 0,
  ): AssetQueryResult<Asset> {
    const conditions: string[] = ['project_id = ?', 'deleted_at IS NULL'];
    const params: unknown[] = [projectId];

    if (filter?.type) {
      conditions.push('type = ?');
      params.push(filter.type);
    }
    if (filter?.lifecycleState) {
      conditions.push('lifecycle_state = ?');
      params.push(filter.lifecycleState);
    }
    if (filter?.healthState) {
      conditions.push('health_state = ?');
      params.push(filter.healthState);
    }
    if (filter?.hashSha256) {
      conditions.push('hash_sha256 = ?');
      params.push(filter.hashSha256);
    }
    if (filter?.nameContains) {
      conditions.push('name LIKE ?');
      params.push(`%${filter.nameContains}%`);
    }
    if (filter?.tag) {
      conditions.push(
        `id IN (SELECT asset_id FROM t_asset_tag WHERE namespace || ':' || name = ?)`,
      );
      params.push(filter.tag);
    }

    const whereClause = conditions.join(' AND ');
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE ${whereClause} ORDER BY updated_at DESC LIMIT ? OFFSET ?`;

    const countRow = this.db.prepare(countSql).get(...params) as { total: number };
    const rows = this.db.prepare(dataSql).all(...params, limit, offset) as Record<
      string,
      unknown
    >[];

    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }

  listRecycled(projectId: string, limit = 100, offset = 0): AssetQueryResult<Asset> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL AND lifecycle_state = 'RECYCLED'`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL AND lifecycle_state = 'RECYCLED' ORDER BY recycled_at DESC LIMIT ? OFFSET ?`;

    const countRow = this.db.prepare(countSql).get(projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(projectId, limit, offset) as Record<
      string,
      unknown
    >[];

    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }

  listByHealth(
    projectId: string,
    healthState: string,
    limit = 100,
    offset = 0,
  ): AssetQueryResult<Asset> {
    const where = 'project_id = ? AND health_state = ? AND deleted_at IS NULL';
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${where}`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`;

    const countRow = this.db.prepare(countSql).get(projectId, healthState) as { total: number };
    const rows = this.db.prepare(dataSql).all(projectId, healthState, limit, offset) as Record<
      string,
      unknown
    >[];

    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }

  countActiveReferences(assetId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM t_asset_reference WHERE asset_id = ?`)
      .get(assetId) as { count: number };
    return row.count;
  }

  // ---- Create ----

  create(input: CreateAssetInput): Asset {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (
            id, project_id, type, name, description, mime_type, storage_path,
            size_bytes, hash_sha256, width, height, duration_ms, metadata,
            lifecycle_state, health_state, current_version_id, previous_version_id,
            recycled_at, purge_after, deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          input.type,
          input.name,
          input.description ?? null,
          input.mimeType,
          input.storagePath,
          input.sizeBytes,
          input.hashSha256,
          input.width ?? null,
          input.height ?? null,
          input.durationMs ?? null,
          input.metadata ?? null,
          input.lifecycleState ?? 'ACTIVE',
          input.healthState ?? 'UNKNOWN',
          null, // currentVersionId
          null, // previousVersionId
          null, // recycledAt
          null, // purgeAfter
          null, // deletedAt
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
          `Asset already exists: ${id}`,
          {
            table: this.tableName,
            id,
          },
        );
      }
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
        `Failed to create asset: ${message}`,
        {
          table: this.tableName,
        },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, `Created asset not found: ${id}`, {
        id,
      });
    }
    return created;
  }

  // ---- Update ----

  update(id: string, input: UpdateAssetInput): Asset {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, `Asset not found: ${id}`, { id });
    }

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }
    if (input.lifecycleState !== undefined) {
      sets.push('lifecycle_state = ?');
      params.push(input.lifecycleState);
    }
    if (input.healthState !== undefined) {
      sets.push('health_state = ?');
      params.push(input.healthState);
    }
    if (input.storagePath !== undefined) {
      sets.push('storage_path = ?');
      params.push(input.storagePath);
    }
    if (input.hashSha256 !== undefined) {
      sets.push('hash_sha256 = ?');
      params.push(input.hashSha256);
    }
    if (input.sizeBytes !== undefined) {
      sets.push('size_bytes = ?');
      params.push(input.sizeBytes);
    }
    if (input.mimeType !== undefined) {
      sets.push('mime_type = ?');
      params.push(input.mimeType);
    }
    if (input.width !== undefined) {
      sets.push('width = ?');
      params.push(input.width);
    }
    if (input.height !== undefined) {
      sets.push('height = ?');
      params.push(input.height);
    }
    if (input.durationMs !== undefined) {
      sets.push('duration_ms = ?');
      params.push(input.durationMs);
    }
    if (input.currentVersionId !== undefined) {
      sets.push('current_version_id = ?');
      params.push(input.currentVersionId);
    }
    if (input.previousVersionId !== undefined) {
      sets.push('previous_version_id = ?');
      params.push(input.previousVersionId);
    }
    if (input.recycledAt !== undefined) {
      sets.push('recycled_at = ?');
      params.push(input.recycledAt);
    }
    if (input.purgeAfter !== undefined) {
      sets.push('purge_after = ?');
      params.push(input.purgeAfter);
    }
    if (input.deletedAt !== undefined) {
      sets.push('deleted_at = ?');
      params.push(input.deletedAt);
    }

    const sql = `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`;
    params.push(id);

    const result = this.db.prepare(sql).run(...params);
    if (result.changes === 0) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `No changes applied to asset: ${id}`,
        { id },
      );
    }

    const updated = this.findById(id);
    if (!updated) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, `Updated asset not found: ${id}`, {
        id,
      });
    }
    return updated;
  }

  // ---- Transaction ----

  transaction<T>(fn: () => T): T {
    const txn = this.db.transaction(fn);
    return txn();
  }
}

/**
 * External Asset Link Repository
 *
 * Data access layer for ExternalAssetLink entities in project.db.
 * Provider-neutral / scope-neutral link between local Asset and external entity.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ExternalAssetLink,
  CreateExternalAssetLinkInput,
  UpdateExternalAssetLinkInput,
  AssetQueryResult,
} from './types';

export class ExternalAssetLinkRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset_link';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ExternalAssetLink {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      localAssetId: row['local_asset_id'] as string,
      externalScope: row['external_scope'] as string,
      externalEntityType: row['external_entity_type'] as string,
      externalEntityId: row['external_entity_id'] as string,
      externalVersionId: row['external_version_id'] as string | null,
      relationshipType: row['relationship_type'] as string,
      linkState: row['link_state'] as string,
      lastSyncedLocalHash: row['last_synced_local_hash'] as string | null,
      lastSyncedExternalHash: row['last_synced_external_hash'] as string | null,
      lastSyncedAt: row['last_synced_at'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ExternalAssetLink | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByLocalAssetId(localAssetId: string): AssetQueryResult<ExternalAssetLink> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE local_asset_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE local_asset_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(localAssetId) as { total: number };
    const rows = this.db.prepare(dataSql).all(localAssetId) as Record<string, unknown>[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  findByScope(externalScope: string, projectId: string): AssetQueryResult<ExternalAssetLink> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE external_scope = ? AND project_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE external_scope = ? AND project_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(externalScope, projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(externalScope, projectId) as Record<
      string,
      unknown
    >[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  findByLinkState(linkState: string, projectId: string): AssetQueryResult<ExternalAssetLink> {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE link_state = ? AND project_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE link_state = ? AND project_id = ? ORDER BY created_at DESC`;

    const countRow = this.db.prepare(countSql).get(linkState, projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(linkState, projectId) as Record<string, unknown>[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  create(input: CreateExternalAssetLinkInput): ExternalAssetLink {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (
            id, project_id, local_asset_id, external_scope, external_entity_type,
            external_entity_id, external_version_id, relationship_type, link_state,
            last_synced_local_hash, last_synced_external_hash, last_synced_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          input.localAssetId,
          input.externalScope,
          input.externalEntityType,
          input.externalEntityId,
          input.externalVersionId ?? null,
          input.relationshipType,
          'LINKED',
          null,
          null,
          null,
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_LINK_NOT_FOUND,
          `Link already exists for this asset+scope+entity`,
          {
            localAssetId: input.localAssetId,
            externalScope: input.externalScope,
            externalEntityId: input.externalEntityId,
          },
        );
      }
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_LINK_NOT_FOUND,
        `Failed to create link: ${message}`,
        {
          localAssetId: input.localAssetId,
        },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_LINK_NOT_FOUND,
        `Created link not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  update(id: string, input: UpdateExternalAssetLinkInput): ExternalAssetLink | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.linkState !== undefined) {
      sets.push('link_state = ?');
      params.push(input.linkState);
    }
    if (input.lastSyncedLocalHash !== undefined) {
      sets.push('last_synced_local_hash = ?');
      params.push(input.lastSyncedLocalHash);
    }
    if (input.lastSyncedExternalHash !== undefined) {
      sets.push('last_synced_external_hash = ?');
      params.push(input.lastSyncedExternalHash);
    }
    if (input.lastSyncedAt !== undefined) {
      sets.push('last_synced_at = ?');
      params.push(input.lastSyncedAt);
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

  deleteByLocalAssetId(localAssetId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE local_asset_id = ?`)
      .run(localAssetId);
    return result.changes;
  }
}

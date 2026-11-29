/**
 * Asset Tag Repository
 *
 * Data access layer for AssetTag entities in project.db.
 * Supports multiple tags per Asset with namespace separation.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { AssetTag, CreateAssetTagInput } from './types';

export class AssetTagRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset_tag';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): AssetTag {
    return {
      id: row['id'] as string,
      assetId: row['asset_id'] as string,
      namespace: row['namespace'] as string,
      name: row['name'] as string,
      createdAt: row['created_at'] as string,
    };
  }

  findByAssetId(assetId: string): AssetTag[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE asset_id = ? ORDER BY namespace, name`)
      .all(assetId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findById(id: string): AssetTag | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByNamespaceAndName(namespace: string, name: string): AssetTag[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE namespace = ? AND name = ?`)
      .all(namespace, name) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  create(input: CreateAssetTagInput): AssetTag {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, asset_id, namespace, name, created_at) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, input.assetId, input.namespace, input.name, now);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_TAG_INVALID,
          `Tag already exists: ${input.namespace}:${input.name}`,
          {
            assetId: input.assetId,
            namespace: input.namespace,
            name: input.name,
          },
        );
      }
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_TAG_INVALID,
        `Failed to create tag: ${message}`,
        {
          assetId: input.assetId,
        },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_TAG_INVALID, `Created tag not found: ${id}`, {
        id,
      });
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

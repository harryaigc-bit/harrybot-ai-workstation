/**
 * Asset Version Repository
 *
 * Data access layer for AssetVersion entities in project.db.
 * Two-version model: only current + previous retained.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { Asset, AssetVersion, CreateAssetVersionInput } from './types';

export class AssetVersionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset_version';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): AssetVersion {
    return {
      id: row['id'] as string,
      assetId: row['asset_id'] as string,
      versionNumber: row['version_number'] as number,
      storagePath: row['storage_path'] as string,
      hashSha256: row['hash_sha256'] as string,
      sizeBytes: row['size_bytes'] as number,
      mimeType: row['mime_type'] as string,
      width: row['width'] as number | null,
      height: row['height'] as number | null,
      durationMs: row['duration_ms'] as number | null,
      createdByOperation: row['created_by_operation'] as string,
      metadataSnapshot: row['metadata_snapshot'] as string | null,
      createdAt: row['created_at'] as string,
    };
  }

  findById(id: string): AssetVersion | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByAssetId(assetId: string): AssetVersion[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE asset_id = ? ORDER BY version_number DESC`)
      .all(assetId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findCurrentByAssetId(_assetId: string, currentVersionId: string): AssetVersion | null {
    if (!currentVersionId) return null;
    return this.findById(currentVersionId);
  }

  findPreviousByAssetId(_assetId: string, previousVersionId: string | null): AssetVersion | null {
    if (!previousVersionId) return null;
    return this.findById(previousVersionId);
  }

  createInitial(asset: Asset, createdByOperation: 'IMPORT' | 'PROMOTE' | 'FORK'): AssetVersion {
    return this.create({
      assetId: asset.id,
      versionNumber: this.getNextVersionNumber(asset.id),
      storagePath: asset.storagePath,
      hashSha256: asset.hashSha256,
      sizeBytes: asset.sizeBytes,
      mimeType: asset.mimeType,
      width: asset.width ?? undefined,
      height: asset.height ?? undefined,
      durationMs: asset.durationMs ?? undefined,
      metadataSnapshot: asset.metadata ?? undefined,
      createdByOperation,
    });
  }

  create(input: CreateAssetVersionInput): AssetVersion {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (
          id, asset_id, version_number, storage_path, hash_sha256, size_bytes,
          mime_type, width, height, duration_ms, created_by_operation,
          metadata_snapshot, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.assetId,
        input.versionNumber,
        input.storagePath,
        input.hashSha256,
        input.sizeBytes,
        input.mimeType,
        input.width ?? null,
        input.height ?? null,
        input.durationMs ?? null,
        input.createdByOperation,
        input.metadataSnapshot ?? null,
        now,
      );

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_VERSION_CREATE_FAILED,
        `Created version not found: ${id}`,
        {
          id,
        },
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

  getNextVersionNumber(assetId: string): number {
    const row = this.db
      .prepare(`SELECT MAX(version_number) as max_ver FROM ${this.tableName} WHERE asset_id = ?`)
      .get(assetId) as { max_ver: number | null };
    return (row.max_ver ?? 0) + 1;
  }
}

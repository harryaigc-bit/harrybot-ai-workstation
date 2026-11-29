/**
 * Terrain source pinning — Pre-M14 World Map integration reservation
 *
 * Pins every source a terrain is normalized from to an Asset VERSION, so the terrain
 * keeps pointing at the exact bytes it was derived from even after the Asset is
 * replaced (AssetService.replace keeps older t_asset_version rows and their files).
 *
 * Rules:
 * - A bound source cannot silently change: if the Asset's current hash differs from the
 *   hash recorded when the source was bound (B06 descriptor), pinning is refused with
 *   TERRAIN_SOURCE_VERSION_CONFLICT. The caller must re-bind (re-inspect) first.
 * - Assets imported before any replace have no version row (M04 import records the file
 *   on t_asset only). Pinning then records the CURRENT content as the Asset's first
 *   version row and sets t_asset.current_version_id — exactly the record a later
 *   AssetService.replace keeps as the previous version. An existing current_version_id is
 *   never changed, and the Asset's bytes, path, hash and lifecycle are never touched.
 *
 * Split into a read-only plan (validates, may throw) and an apply step (writes, run
 * inside the caller's transaction; never opens a nested transaction).
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { WorldMap3DSourceBinding } from './world-map-3d-import-service';
import type { CreateTerrainVersionSourceInput } from '../repositories/terrain-version-repository';
import { generateUuid } from '../repositories/uuid';
import { nowIso } from '../repositories/timestamp';

/** created_by_operation of an asset version row recorded by terrain source pinning. */
export const TERRAIN_SOURCE_PIN_OPERATION = 'TERRAIN_SOURCE_PIN';

interface PinAssetRow {
  readonly id: string;
  readonly storagePath: string;
  readonly hashSha256: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly currentVersionId: string | null;
}

/** One validated pin, not yet written. */
export interface TerrainSourcePinPlan {
  readonly binding: WorldMap3DSourceBinding;
  readonly asset: PinAssetRow;
  /** The asset version to pin; null = the current content has no version row yet. */
  readonly existingVersion: { readonly id: string; readonly versionNumber: number } | null;
}

function notPinnable(message: string, context: Record<string, unknown>): HairuiboError {
  return new HairuiboError(WORLD_MAP_ERROR_CODES.TERRAIN_SOURCE_NOT_PINNABLE, message, context);
}

/** Validate that every bound source can be pinned (read-only). */
export function planTerrainSourcePins(
  db: Database.Database,
  projectId: string,
  bindings: readonly WorldMap3DSourceBinding[],
): TerrainSourcePinPlan[] {
  return bindings.map((binding) => {
    const row = db
      .prepare(
        `SELECT id, project_id, storage_path, hash_sha256, size_bytes, mime_type, width, height, duration_ms, current_version_id, lifecycle_state, deleted_at FROM t_asset WHERE id = ?`,
      )
      .get(binding.assetId) as Record<string, unknown> | undefined;
    if (
      row === undefined ||
      row['project_id'] !== projectId ||
      row['deleted_at'] !== null ||
      row['lifecycle_state'] !== 'ACTIVE'
    ) {
      throw notPinnable(`Source Asset ${binding.assetId} is not an ACTIVE Asset of this project`, {
        assetId: binding.assetId,
        projectId,
      });
    }
    const asset: PinAssetRow = {
      id: row['id'] as string,
      storagePath: row['storage_path'] as string,
      hashSha256: row['hash_sha256'] as string,
      sizeBytes: row['size_bytes'] as number,
      mimeType: row['mime_type'] as string,
      width: (row['width'] as number | null) ?? null,
      height: (row['height'] as number | null) ?? null,
      durationMs: (row['duration_ms'] as number | null) ?? null,
      currentVersionId: (row['current_version_id'] as string | null) ?? null,
    };

    const boundHash = binding.descriptor.provenance.sourceHashSha256.toLowerCase();
    if (asset.hashSha256.toLowerCase() !== boundHash) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_SOURCE_VERSION_CONFLICT,
        `Source Asset ${binding.assetId} changed after it was bound; re-bind the source before normalizing`,
        { assetId: binding.assetId, referenceId: binding.referenceId },
      );
    }

    if (asset.currentVersionId === null) return { binding, asset, existingVersion: null };
    const version = db
      .prepare(
        `SELECT id, version_number, hash_sha256 FROM t_asset_version WHERE id = ? AND asset_id = ?`,
      )
      .get(asset.currentVersionId, asset.id) as Record<string, unknown> | undefined;
    if (
      version === undefined ||
      String(version['hash_sha256']).toLowerCase() !== asset.hashSha256.toLowerCase()
    ) {
      throw notPinnable(
        `Source Asset ${binding.assetId} has an inconsistent current version record`,
        { assetId: binding.assetId, currentVersionId: asset.currentVersionId },
      );
    }
    return {
      binding,
      asset,
      existingVersion: {
        id: version['id'] as string,
        versionNumber: version['version_number'] as number,
      },
    };
  });
}

/**
 * Write the pins (records a first asset version where none exists). Must run inside the
 * caller's transaction. Returns the version-source inputs for TerrainVersionRepository.
 */
export function applyTerrainSourcePins(
  db: Database.Database,
  plans: readonly TerrainSourcePinPlan[],
): CreateTerrainVersionSourceInput[] {
  return plans.map(({ binding, asset, existingVersion }) => {
    let pinned = existingVersion;
    if (pinned === null) {
      const next = db
        .prepare(
          `SELECT MAX(version_number) AS max_version FROM t_asset_version WHERE asset_id = ?`,
        )
        .get(asset.id) as { max_version: number | null };
      pinned = { id: generateUuid(), versionNumber: (next.max_version ?? 0) + 1 };
      db.prepare(
        `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, width, height, duration_ms, created_by_operation, metadata_snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      ).run(
        pinned.id,
        asset.id,
        pinned.versionNumber,
        asset.storagePath,
        asset.hashSha256,
        asset.sizeBytes,
        asset.mimeType,
        asset.width,
        asset.height,
        asset.durationMs,
        TERRAIN_SOURCE_PIN_OPERATION,
        nowIso(),
      );
      const updated = db
        .prepare(
          `UPDATE t_asset SET current_version_id = ? WHERE id = ? AND current_version_id IS NULL`,
        )
        .run(pinned.id, asset.id);
      if (updated.changes !== 1) {
        throw notPinnable(`Source Asset ${asset.id} changed while it was being pinned`, {
          assetId: asset.id,
        });
      }
    }
    return {
      sourceAssetId: asset.id,
      assetVersionId: pinned.id,
      sourceVersion: pinned.versionNumber,
      sourceType: binding.descriptor.sourceType,
      sourceFormat: binding.descriptor.adapterId,
      sourceHashSha256: asset.hashSha256.toLowerCase(),
      fileSizeBytes: asset.sizeBytes,
    };
  });
}

/** ID-free fingerprint of a source set: SHA-256 over sorted "type:format:hash" lines. */
export function terrainSourceFingerprint(
  sources: readonly Pick<
    CreateTerrainVersionSourceInput,
    'sourceType' | 'sourceFormat' | 'sourceHashSha256'
  >[],
): string {
  const lines = sources
    .map((s) => `${s.sourceType}:${s.sourceFormat}:${s.sourceHashSha256.toLowerCase()}`)
    .sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

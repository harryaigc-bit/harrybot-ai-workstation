/**
 * Asset Service
 *
 * Core service for Asset lifecycle operations.
 * Orchestrates Repository, Version, Reference, and Tag services.
 *
 * Operations:
 * - get / list / update
 * - import / replace
 * - restoreVersion
 * - recycle / restoreFromRecycle / forceDelete / purge
 * - relink
 * - fork
 */

import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { assetStoragePaths, removeUnusedAssetFiles } from './asset-file-gc';
import { projectAssetFile } from './asset-file-ingest';
import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { nowIso } from '@hairuibo/database';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';
import { AssetReferenceRepository } from './asset-reference-repository';
import { AssetTagRepository } from './asset-tag-repository';
import type { Asset, AssetListFilter, AssetReference } from './types';
import type { AssetReferenceInfo } from './asset-reference-service';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Result Types (IPC-aligned) ----

export interface AssetInfoResponse {
  readonly assetId: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly healthState: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AssetGetResult extends AssetInfoResponse {
  readonly description: string | null;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly metadata: Record<string, unknown> | null;
  readonly currentVersionId: string | null;
  readonly previousVersionId: string | null;
  readonly deletedAt: string | null;
  readonly purgeAfter: string | null;
}

export interface AssetListResult {
  readonly assets: AssetInfoResponse[];
  readonly total: number;
}

export interface AssetImportResult extends AssetInfoResponse {
  readonly duplicateDetected: boolean;
  readonly duplicateInfo: {
    existingAssetId: string;
    existingAssetName: string;
    hashSha256: string;
  } | null;
  readonly durationMs: number;
}

export interface AssetReplaceResult extends AssetInfoResponse {
  readonly previousVersionId: string | null;
  readonly durationMs: number;
}

export interface AssetRestoreVersionResult extends AssetInfoResponse {
  readonly currentVersionId: string;
  readonly previousVersionId: string | null;
  readonly durationMs: number;
}

export interface AssetRecycleResult {
  readonly assetId: string;
  readonly recycled: boolean;
  readonly referenceCount: number;
  readonly references: AssetReferenceInfo[];
  readonly allowedActions: string[];
}

export interface AssetForkResult extends AssetInfoResponse {
  readonly movedReferenceCount: number;
  readonly durationMs: number;
}

/** Compare recorded storage paths independent of separator style and `.` segments. */
function normalizeStoragePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')
    .join('/')
    .toLowerCase();
}

// ---- Asset Service ----

export class AssetService {
  private readonly db: Database.Database;
  private readonly assetRepo: AssetRepository;
  private readonly versionRepo: AssetVersionRepository;
  private readonly refRepo: AssetReferenceRepository;
  private readonly tagRepo: AssetTagRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.db = db;
    this.assetRepo = new AssetRepository(db);
    this.versionRepo = new AssetVersionRepository(db);
    this.refRepo = new AssetReferenceRepository(db);
    this.tagRepo = new AssetTagRepository(db);
    this.logger = logger;
  }

  // ---- CRUD ----

  /**
   * Get a single asset by ID within a project.
   */
  get(projectId: string, assetId: string): AssetGetResult {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId, true);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }
    return this.mapGetResult(asset);
  }

  /**
   * List assets with optional filters.
   */
  list(projectId: string, filter?: AssetListFilter, limit = 100, offset = 0): AssetListResult {
    const result = this.assetRepo.list(projectId, filter, limit, offset);
    return {
      assets: result.records.map((a) => this.mapInfoResponse(a)),
      total: result.total,
    };
  }

  /**
   * Update asset metadata (name, description, metadata).
   */
  update(
    projectId: string,
    assetId: string,
    name?: string,
    description?: string,
    metadata?: Record<string, unknown>,
  ): AssetInfoResponse {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        `Cannot update asset in state: ${asset.lifecycleState}`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    const updated = this.assetRepo.update(assetId, {
      name,
      description: description !== undefined ? description : undefined,
      metadata: metadata ? JSON.stringify(metadata) : undefined,
    });

    this.logger?.info('Asset updated', { assetId, projectId });
    return this.mapInfoResponse(updated);
  }

  // ---- Import & Replace ----

  /**
   * Import a new asset.
   *
   * Checks for duplicates by hash. If a duplicate is found and no
   * duplicateDecision is provided, returns with duplicateDetected=true
   * without creating a new asset.
   *
   * NOTE: File system operations (copying file to storage) are the
   * responsibility of the IPC handler layer. This service only handles
   * the database record.
   */
  import(
    projectId: string,
    _filePath: string,
    name: string,
    mimeType: string,
    sizeBytes: number,
    hashSha256: string,
    type: string,
    storagePath: string,
    description?: string,
    tags?: readonly string[],
    duplicateDecision?: string,
    width?: number,
    height?: number,
    durationMs?: number,
    metadata?: Record<string, unknown>,
  ): AssetImportResult {
    const startTime = Date.now();

    // Check for duplicate
    const existing = this.assetRepo.findByHash(hashSha256, projectId);
    if (existing) {
      if (duplicateDecision === 'REPLACE') {
        // Replace the existing asset
        const replaceResult = this.replace(
          projectId,
          existing.id,
          storagePath,
          hashSha256,
          sizeBytes,
          mimeType,
          width,
          height,
          durationMs,
        );
        return {
          ...replaceResult,
          duplicateDetected: true,
          duplicateInfo: {
            existingAssetId: existing.id,
            existingAssetName: existing.name,
            hashSha256: existing.hashSha256,
          },
          durationMs: Date.now() - startTime,
        };
      }

      if (duplicateDecision === 'KEEP_BOTH' || duplicateDecision === 'SKIP') {
        if (duplicateDecision === 'SKIP') {
          return {
            ...this.mapInfoResponse(existing),
            duplicateDetected: true,
            duplicateInfo: {
              existingAssetId: existing.id,
              existingAssetName: existing.name,
              hashSha256: existing.hashSha256,
            },
            durationMs: Date.now() - startTime,
          };
        }
        // KEEP_BOTH - fall through to create new asset
      } else {
        // No decision - report duplicate
        return {
          ...this.mapInfoResponse(existing),
          duplicateDetected: true,
          duplicateInfo: {
            existingAssetId: existing.id,
            existingAssetName: existing.name,
            hashSha256: existing.hashSha256,
          },
          durationMs: Date.now() - startTime,
        };
      }
    }

    // Create new asset
    const asset = this.assetRepo.transaction(() => {
      const imported = this.assetRepo.create({
      projectId,
      type,
      name,
      description,
      mimeType,
      storagePath,
      sizeBytes,
      hashSha256,
      width,
      height,
      durationMs,
      metadata: metadata ? JSON.stringify(metadata) : undefined,
      lifecycleState: 'ACTIVE',
      healthState: 'UNKNOWN',
      });
      if (!imported.hashSha256 || !imported.sizeBytes) return imported;
      const version = this.versionRepo.createInitial(imported, 'IMPORT');
      return this.assetRepo.update(imported.id, { currentVersionId: version.id });
    });

    // Add tags if provided
    if (tags) {
      for (const tag of tags) {
        const colonIdx = tag.indexOf(':');
        if (colonIdx > 0 && colonIdx < tag.length - 1) {
          const ns = tag.substring(0, colonIdx);
          const name = tag.substring(colonIdx + 1);
          try {
            this.tagRepo.create({ assetId: asset.id, namespace: ns, name });
          } catch {
            // Tag may already exist, ignore
          }
        }
      }
    }

    const durationMsResult = Date.now() - startTime;
    this.logger?.info('Asset imported', {
      assetId: asset.id,
      projectId,
      durationMs: durationMsResult,
    });

    return {
      ...this.mapInfoResponse(asset),
      duplicateDetected: false,
      duplicateInfo: null,
      durationMs: durationMsResult,
    };
  }

  /**
   * Replace an asset's file with a new version.
   * Creates a new version record and updates the asset's version pointers.
   */
  replace(
    projectId: string,
    assetId: string,
    storagePath: string,
    hashSha256: string,
    sizeBytes: number,
    mimeType: string,
    width?: number,
    height?: number,
    durationMs?: number,
  ): AssetReplaceResult {
    const startTime = Date.now();

    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REPLACE_FAILED,
        `Cannot replace asset in state: ${asset.lifecycleState}`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    this.assertPinnedTerrainSourceKept(assetId, storagePath);

    const { previousVersionId, updated, version } = this.assetRepo.transaction(() => {
      // Create a new version record
      const previousVersionId = asset.currentVersionId ??
        (asset.storagePath !== storagePath && asset.hashSha256 && asset.sizeBytes
          ? this.versionRepo.createInitial(asset, 'IMPORT').id : null);
      const versionNumber = this.versionRepo.getNextVersionNumber(assetId);
      const version = this.versionRepo.create({
        assetId,
        versionNumber,
        storagePath,
        hashSha256,
        sizeBytes,
        mimeType,
        width,
        height,
        durationMs,
        createdByOperation: 'REPLACE',
      });

      // Update asset version pointers: current → previous, new → current
      const updated = this.assetRepo.update(assetId, {
        currentVersionId: version.id,
        previousVersionId,
        storagePath,
        hashSha256,
        sizeBytes,
        mimeType,
        width,
        height,
        durationMs,
      });

      return { previousVersionId, updated, version };
    });

    const durationMsResult = Date.now() - startTime;
    this.logger?.info('Asset replaced', {
      assetId,
      versionId: version.id,
      durationMs: durationMsResult,
    });

    return {
      ...this.mapInfoResponse(updated),
      previousVersionId,
      durationMs: durationMsResult,
    };
  }

  /**
   * Pre-M14 source-version protection: a World Map terrain version pins an asset VERSION and
   * relies on that version's file bytes staying where its record says. A replace that names
   * the storage path of a pinned version would overwrite those bytes, so it is refused; a
   * replace into a NEW path keeps the pinned version (and its file) intact as before.
   */
  private assertPinnedTerrainSourceKept(assetId: string, storagePath: string): void {
    const hasPins = this.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 't_terrain_version_source'",
      )
      .get();
    if (hasPins === undefined) return;
    const target = normalizeStoragePath(storagePath);
    const pinnedPaths = this.db
      .prepare(
        `SELECT DISTINCT v.storage_path AS storage_path FROM t_terrain_version_source s JOIN t_asset_version v ON v.id = s.asset_version_id WHERE s.source_asset_id = ?`,
      )
      .all(assetId) as Array<{ storage_path: string }>;
    if (pinnedPaths.some((row) => normalizeStoragePath(row.storage_path) === target)) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REPLACE_FAILED,
        '该素材的文件已被世界地图地形版本锁定：替换必须写入新的存储路径，不能覆盖原文件',
        { assetId, reason: 'PINNED_TERRAIN_SOURCE_PATH' },
      );
    }
  }

  // ---- Version ----

  /**
   * Restore the previous version of an asset.
   * Swaps current and previous version pointers.
   */
  restoreVersion(projectId: string, assetId: string): AssetRestoreVersionResult {
    const startTime = Date.now();

    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (!asset.previousVersionId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_VERSION_NOT_AVAILABLE,
        `No previous version available for asset: ${assetId}`,
        { assetId },
      );
    }

    const previousVersion = this.versionRepo.findById(asset.previousVersionId);
    if (!previousVersion) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_VERSION_NOT_AVAILABLE,
        `Previous version record not found: ${asset.previousVersionId}`,
        { assetId, previousVersionId: asset.previousVersionId },
      );
    }

    // Swap: current becomes previous, previous becomes current
    const oldCurrentVersionId = asset.currentVersionId;
    const updated = this.assetRepo.update(assetId, {
      currentVersionId: asset.previousVersionId,
      previousVersionId: oldCurrentVersionId,
      storagePath: previousVersion.storagePath,
      hashSha256: previousVersion.hashSha256,
      sizeBytes: previousVersion.sizeBytes,
      mimeType: previousVersion.mimeType,
      width: previousVersion.width,
      height: previousVersion.height,
      durationMs: previousVersion.durationMs,
    });

    const durationMsResult = Date.now() - startTime;
    this.logger?.info('Asset version restored', { assetId, durationMs: durationMsResult });

    return {
      ...this.mapInfoResponse(updated),
      currentVersionId: assertDefined(
        updated.currentVersionId,
        'Expected defined value (updated.currentVersionId) in asset-service.ts',
      ),
      previousVersionId: updated.previousVersionId,
      durationMs: durationMsResult,
    };
  }

  // ---- Relink ----

  /**
   * Relink an asset to a new file path.
   * Updates the storage path and marks health for re-check.
   */
  relink(projectId: string, assetId: string, newFilePath: string, projectRoot?: string): AssetInfoResponse {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }
    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        `Cannot relink asset in state: ${asset.lifecycleState}`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    const root = projectRoot ?? (this.db.name && this.db.name !== ':memory:' ? dirname(resolve(this.db.name)) : null);
    if (!root) throw new HairuiboError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '无法确定项目素材目录。');
    const file = projectAssetFile(root, newFilePath);
    const storagePath = relative(realpathSync(root), file).split(sep).join('/');
    const version = asset.currentVersionId ? this.versionRepo.findById(asset.currentVersionId) : null;
    if (asset.currentVersionId && (!version || version.assetId !== assetId ||
        version.hashSha256.toLowerCase() !== asset.hashSha256.toLowerCase())) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_RELINK_FAILED, '当前素材版本与素材记录不一致。');
    }
    const hash = createHash('sha256');
    const fd = openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(64 * 1024);
      for (let bytes = readSync(fd, buffer); bytes > 0; bytes = readSync(fd, buffer)) {
        hash.update(buffer.subarray(0, bytes));
      }
    } finally {
      closeSync(fd);
    }
    if (hash.digest('hex') !== asset.hashSha256.toLowerCase()) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_RELINK_FAILED, '所选文件与原素材的内容不一致。');
    }

    const updated = this.db.transaction(() => {
      if (version) {
        this.db.prepare('UPDATE t_asset_version SET storage_path = ? WHERE id = ? AND asset_id = ?')
          .run(storagePath, version.id, assetId);
      }
      return this.assetRepo.update(assetId, { storagePath, healthState: 'UNKNOWN' });
    })();

    this.logger?.info('Asset relinked', { assetId, newFilePath });
    return this.mapInfoResponse(updated);
  }

  // ---- Recycle & Delete ----

  /**
   * Move an asset to the recycle bin.
   * If the asset has active references, returns guard info instead of recycling.
   */
  recycle(projectId: string, assetId: string): AssetRecycleResult {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        `Cannot recycle asset in state: ${asset.lifecycleState}`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    // Check for active references
    const refResult = this.refRepo.findByAssetId(assetId);
    const activeRefs = refResult.records.map((r: AssetReference) => ({
      referenceId: r.id,
      assetId: r.assetId,
      domainType: r.domainType,
      targetType: r.targetType,
      targetId: r.targetId,
      role: r.role,
    }));
    if (this.hasDailiesTakeTable()) {
      const takeRows = this.db
        .prepare(
          `SELECT id, is_circle_take FROM t_dailies_take
           WHERE project_id = ? AND asset_id = ? AND archived_at IS NULL`,
        )
        .all(projectId, assetId) as Array<{ id: string; is_circle_take: number }>;
      for (const takeRow of takeRows) {
        activeRefs.push({
          referenceId: takeRow.id,
          assetId,
          domainType: 'DAILIES_TAKE',
          targetType: 'DAILIES_TAKE',
          targetId: takeRow.id,
          role: takeRow.is_circle_take === 1 ? 'CIRCLE_TAKE' : 'DAILIES_TAKE',
        });
      }
    }
    if (this.hasAssemblyClipTable()) {
      const clipRows = this.db
        .prepare(
          `SELECT c.id, c.track_id FROM t_assembly_clip c
           JOIN t_assembly_cut u ON u.id = c.cut_id AND u.project_id = c.project_id
           WHERE c.project_id = ? AND c.asset_id = ? AND u.archived_at IS NULL`,
        )
        .all(projectId, assetId) as Array<{ id: string; track_id: string }>;
      for (const clipRow of clipRows) {
        activeRefs.push({
          referenceId: clipRow.id,
          assetId,
          domainType: 'ASSEMBLY_CLIP',
          targetType: 'ASSEMBLY_CLIP',
          targetId: clipRow.id,
          role: clipRow.track_id,
        });
      }
    }

    if (activeRefs.length > 0) {
      // Return guard info - don't recycle
      return {
        assetId,
        recycled: false,
        referenceCount: activeRefs.length,
        references: activeRefs,
        allowedActions: ['FORCE_DELETE', 'FORK'],
      };
    }

    // No references - safe to recycle
    const now = nowIso();
    const purgeAfter = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days
    this.assetRepo.update(assetId, {
      lifecycleState: 'RECYCLED',
      recycledAt: now,
      purgeAfter,
    });

    this.logger?.info('Asset recycled', { assetId, projectId, purgeAfter });

    return {
      assetId,
      recycled: true,
      referenceCount: 0,
      references: [],
      allowedActions: ['RESTORE', 'PURGE'],
    };
  }

  /**
   * Restore an asset from the recycle bin.
   */
  restoreFromRecycle(projectId: string, assetId: string): AssetInfoResponse {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (asset.lifecycleState !== 'RECYCLED') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_RESTORE_FAILED,
        `Cannot restore asset from state: ${asset.lifecycleState}`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    const updated = this.assetRepo.update(assetId, {
      lifecycleState: 'ACTIVE',
      recycledAt: null,
      purgeAfter: null,
    });

    this.logger?.info('Asset restored from recycle', { assetId, projectId });
    return this.mapInfoResponse(updated);
  }

  /**
   * Force delete an asset even with active references.
   * Tombstones references instead of deleting them.
   */
  forceDelete(
    projectId: string,
    assetId: string,
    _reason: string, // reserved for audit log
  ): { assetId: string; forceDeleted: boolean; tombstonedReferences: number } {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    const refCount = this.refRepo.findByAssetId(assetId).total;
    this.purgeAssetRecords(assetId, { removeAllDailies: true });

    this.logger?.info('Asset force deleted', {
      assetId,
      projectId,
      tombstonedReferences: refCount,
    });

    return {
      assetId,
      forceDeleted: true,
      tombstonedReferences: refCount,
    };
  }

  /**
   * Permanently purge a recycled asset.
   */
  purge(projectId: string, assetId: string): { assetId: string; purged: boolean } {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    if (asset.lifecycleState !== 'RECYCLED') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_PURGE_FAILED,
        `Cannot purge asset in state: ${asset.lifecycleState}. Must be RECYCLED first.`,
        { assetId, lifecycleState: asset.lifecycleState },
      );
    }

    if (this.hasDailiesTakeTable()) {
      const activeTake = this.db
        .prepare(
          `SELECT id FROM t_dailies_take
           WHERE project_id = ? AND asset_id = ? AND archived_at IS NULL LIMIT 1`,
        )
        .get(projectId, assetId) as { id: string } | undefined;
      if (activeTake) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_PURGE_FAILED,
          '该素材仍被未归档的场记条次引用，请先在选片室归档该条次后再删除。',
          { assetId, dailiesTakeId: activeTake.id },
        );
      }
    }
    if (this.hasAssemblyClipTable()) {
      const activeClip = this.db
        .prepare(
          `SELECT c.id FROM t_assembly_clip c
           JOIN t_assembly_cut u ON u.id = c.cut_id AND u.project_id = c.project_id
           WHERE c.project_id = ? AND c.asset_id = ? AND u.archived_at IS NULL LIMIT 1`,
        )
        .get(projectId, assetId) as { id: string } | undefined;
      if (activeClip) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_PURGE_FAILED,
          '该素材仍被未归档的粗剪序列片段引用，请先从粗剪台移除或归档该序列后再删除。',
          { assetId, assemblyClipId: activeClip.id },
        );
      }
    }

    this.purgeAssetRecords(assetId);

    this.logger?.info('Asset purged', { assetId, projectId });
    return { assetId, purged: true };
  }

  private hasDailiesTakeTable(): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 't_dailies_take'")
        .get() !== undefined
    );
  }

  private hasAssemblyClipTable(): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 't_assembly_clip'")
        .get() !== undefined
    );
  }

  private purgeAssetRecords(assetId: string, options?: { removeAllDailies?: boolean }): void {
    const paths = this.assetRepo.transaction(() => {
      const paths = assetStoragePaths(this.db, assetId);
      if (this.hasAssemblyClipTable()) {
        if (options?.removeAllDailies) {
          this.db.prepare('DELETE FROM t_assembly_clip WHERE asset_id = ?').run(assetId);
        } else {
          this.db
            .prepare(
              `DELETE FROM t_assembly_clip WHERE asset_id = ? AND cut_id IN (
                 SELECT id FROM t_assembly_cut WHERE archived_at IS NOT NULL
               )`,
            )
            .run(assetId);
        }
      }
      if (this.hasDailiesTakeTable()) {
        if (options?.removeAllDailies) {
          this.db.prepare('DELETE FROM t_dailies_take WHERE asset_id = ?').run(assetId);
        } else {
          this.db
            .prepare('DELETE FROM t_dailies_take WHERE asset_id = ? AND archived_at IS NOT NULL')
            .run(assetId);
        }
      }
      this.refRepo.deleteByAssetId(assetId);
      this.tagRepo.deleteByAssetId(assetId);
      this.versionRepo.deleteByAssetId(assetId);
      this.assetRepo.update(assetId, { lifecycleState: 'PURGED', deletedAt: nowIso() });
      return paths;
    });
    // A caller-owned transaction can still roll back. Its bytes must stay intact.
    if (this.db.name && this.db.name !== ':memory:' && !this.db.inTransaction) {
      removeUnusedAssetFiles(this.db, dirname(resolve(this.db.name)), paths);
    }
  }

  // ---- Fork ----

  /**
   * Fork an asset: create a copy and optionally move references to the new asset.
   */
  fork(
    projectId: string,
    sourceAssetId: string,
    referenceIdsToMove: readonly string[],
    newName?: string,
  ): AssetForkResult {
    const startTime = Date.now();

    return this.assetRepo.transaction(() => {
      const source = this.assetRepo.findByIdAndProject(sourceAssetId, projectId);
      if (!source) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_NOT_FOUND,
          `Source asset not found: ${sourceAssetId} in project ${projectId}`,
        );
      }

      if (source.lifecycleState !== 'ACTIVE') {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_FORK_FAILED,
          `Cannot fork asset in state: ${source.lifecycleState}`,
          { sourceAssetId, lifecycleState: source.lifecycleState },
        );
      }

      // Create the forked asset (same file, new record)
      const forked = this.assetRepo.create({
        projectId,
        type: source.type,
        name: newName ?? `${source.name} (fork)`,
        description: source.description ?? undefined,
        mimeType: source.mimeType,
        storagePath: source.storagePath,
        sizeBytes: source.sizeBytes,
        hashSha256: source.hashSha256,
        width: source.width ?? undefined,
        height: source.height ?? undefined,
        durationMs: source.durationMs ?? undefined,
        metadata: source.metadata ?? undefined,
        lifecycleState: 'ACTIVE',
        healthState: source.healthState,
      });

      let versioned = forked;
      if (forked.hashSha256 && forked.sizeBytes) {
        const initial = this.versionRepo.createInitial(forked, 'FORK');
        versioned = this.assetRepo.update(forked.id, { currentVersionId: initial.id });
      }

      // Move specified references to the forked asset
      let movedCount = 0;
      for (const refId of referenceIdsToMove) {
        const ref = this.refRepo.findById(refId);
        if (ref && ref.assetId === sourceAssetId && ref.projectId === projectId) {
          // Delete old reference and create new one pointing to forked asset
          this.refRepo.deleteById(refId);
          this.refRepo.create({
            projectId: ref.projectId,
            assetId: forked.id,
            domainType: ref.domainType,
            targetType: ref.targetType,
            targetId: ref.targetId,
            role: ref.role,
            context: ref.context ?? undefined,
          });
          movedCount++;
        }
      }

      const durationMsResult = Date.now() - startTime;
      this.logger?.info('Asset forked', {
        sourceAssetId,
        forkedAssetId: forked.id,
        movedReferences: movedCount,
        durationMs: durationMsResult,
      });

      return {
        ...this.mapInfoResponse(versioned),
        movedReferenceCount: movedCount,
        durationMs: durationMsResult,
      };
    });
  }

  // ---- Helpers ----

  private mapInfoResponse(asset: Asset): AssetInfoResponse {
    return {
      assetId: asset.id,
      projectId: asset.projectId,
      type: asset.type,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      healthState: asset.healthState,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
    };
  }

  private mapGetResult(asset: Asset): AssetGetResult {
    let metadata: Record<string, unknown> | null = null;
    if (asset.metadata) {
      try {
        metadata = JSON.parse(asset.metadata) as Record<string, unknown>;
      } catch {
        // Invalid JSON metadata
      }
    }

    return {
      ...this.mapInfoResponse(asset),
      description: asset.description,
      mimeType: asset.mimeType,
      storagePath: asset.storagePath,
      sizeBytes: asset.sizeBytes,
      hashSha256: asset.hashSha256,
      width: asset.width,
      height: asset.height,
      durationMs: asset.durationMs,
      metadata,
      currentVersionId: asset.currentVersionId,
      previousVersionId: asset.previousVersionId,
      deletedAt: asset.deletedAt,
      purgeAfter: asset.purgeAfter,
    };
  }
}

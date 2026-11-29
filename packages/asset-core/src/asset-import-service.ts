/**
 * Asset Import Service — Pre-M14 G-05 (M04 §11 / §13 / §14 / §42)
 *
 * The real file pipeline behind asset import, replace, relink and temporary promotion:
 *
 *   external file (chosen in the main process) → validate (exists, regular file, no link,
 *   allowed type, size limit) → stream into temp/asset-staging while hashing → flush → re-read
 *   and re-hash the STORED copy → content signature vs. extension → duplicate decision →
 *   rename into assets/objects/<uuid>.<ext> → Asset + AssetVersion rows in ONE transaction
 *   → on any failure: remove the staged / final file (compensation), no record is written.
 *
 * Guarantees:
 * - The project owns a verified copy; the original path is never stored and never required
 *   again (only the original FILE NAME is kept as provenance in the version snapshot).
 * - A file is never overwritten: every stored object gets a fresh name, so replacing an Asset
 *   keeps every older version's bytes (including versions pinned by World Map terrains).
 * - Replace / relink never touch terrain bindings or pins.
 * - Multi-file 3D formats (GLTF, GLB, OBJ) report their external references and whether each
 *   one exists beside the source; dependencies are NOT imported implicitly. FBX is reported as
 *   NOT_INSPECTED. Geometry is never parsed or converted here.
 *
 * Errors are HairuiboError with Simplified Chinese messages.
 */

import { basename, dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { nowIso } from '@hairuibo/database';
import { inspectMap3DSourceDependencies } from '@hairuibo/world-map-core';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';
import { AssetTagRepository } from './asset-tag-repository';
import { TemporaryAssetResultRepository } from './temporary-asset-result-repository';
import { AssetService } from './asset-service';
import type { Asset } from './types';
import {
  fileExtension,
  matchesMediaSignature,
  readImageDimensions,
  resolveAssetMediaType,
  type AssetMediaType,
} from './asset-media-types';
import {
  ASSET_OBJECTS_DIR,
  ASSET_STAGING_DIR,
  ASSET_TEMP_DIR,
  NODE_INGEST_FILE_SYSTEM,
  assertNoLinkComponents,
  containedPath,
  ensureProjectDir,
  fileSize,
  hashFile,
  ingestError,
  listProjectFiles,
  newObjectPath,
  newStagingName,
  readHead,
  regularFileSize,
  removeQuietly,
  type AssetIngestFileSystem,
} from './asset-file-ingest';

/** Header bytes read for signature / dimension checks. */
const HEAD_BYTES = 256 * 1024;
/** Text 3D sources larger than this are not inspected for references. */
const DEPENDENCY_INSPECTION_MAX_BYTES = 64 * 1024 * 1024;

export type AssetDuplicateDecision = 'SKIP' | 'KEEP_BOTH' | 'REPLACE';
export const ASSET_DUPLICATE_DECISIONS: readonly AssetDuplicateDecision[] = [
  'SKIP',
  'KEEP_BOTH',
  'REPLACE',
];

/** One external reference of a 3D source and whether it exists beside the source. */
export interface AssetSourceDependency {
  readonly kind: string;
  readonly uri: string;
  readonly status: 'EMBEDDED' | 'PRESENT' | 'MISSING' | 'UNSAFE';
}

export interface AssetSourceDependencyReport {
  /** SELF_CONTAINED / HAS_EXTERNAL_DEPENDENCIES (inspected), NOT_INSPECTED, NOT_APPLICABLE. */
  readonly completeness:
    'SELF_CONTAINED' | 'HAS_EXTERNAL_DEPENDENCIES' | 'NOT_INSPECTED' | 'NOT_APPLICABLE';
  readonly dependencies: readonly AssetSourceDependency[];
}

/** A verified copy waiting in temp/asset-staging. */
export interface StagedAssetFile {
  readonly stagingId: string;
  readonly stagedPath: string;
  readonly originalName: string;
  readonly media: AssetMediaType;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly dependencyReport: AssetSourceDependencyReport;
}

export interface StoredFileInfo {
  readonly storagePath: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly originalName: string;
  readonly dependencyReport: AssetSourceDependencyReport;
}

export interface AssetSummary {
  readonly assetId: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly healthState: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type AssetImportOutcome =
  | ({ readonly status: 'IMPORTED' | 'REPLACED_DUPLICATE' } & AssetSummary & {
        readonly storedFile: StoredFileInfo;
      })
  | ({ readonly status: 'SKIPPED_DUPLICATE' } & AssetSummary)
  | {
      readonly status: 'DUPLICATE_DECISION_REQUIRED';
      readonly stagingId: string;
      readonly duplicateInfo: {
        readonly existingAssetId: string;
        readonly existingAssetName: string;
        readonly hashSha256: string;
      };
      readonly originalName: string;
      readonly sizeBytes: number;
    };

export type AssetReplaceOutcome =
  | ({ readonly status: 'REPLACED' } & AssetSummary & {
        readonly previousVersionId: string | null;
        readonly storedFile: StoredFileInfo;
      })
  | ({ readonly status: 'UNCHANGED' } & AssetSummary);

export interface AssetImportOptions {
  readonly name?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly duplicateDecision?: AssetDuplicateDecision;
}

export interface AssetImportServiceOptions {
  /** Root of the OPEN project (every project-side path is contained in it). */
  readonly projectRoot: string;
  /** File-system seam (fault injection in tests). */
  readonly fileSystem?: AssetIngestFileSystem;
  /** Override every type's size limit (tests). */
  readonly maxBytesOverride?: number;
}

function summary(asset: Asset): AssetSummary {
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

function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export class AssetImportService {
  private readonly db: Database.Database;
  private readonly root: string;
  private readonly fs: AssetIngestFileSystem;
  private readonly maxBytesOverride: number | undefined;
  private readonly assets: AssetRepository;
  private readonly versions: AssetVersionRepository;
  private readonly tags: AssetTagRepository;
  private readonly temps: TemporaryAssetResultRepository;
  private readonly assetService: AssetService;

  constructor(db: Database.Database, options: AssetImportServiceOptions) {
    this.db = db;
    this.root = resolve(options.projectRoot);
    this.fs = options.fileSystem ?? NODE_INGEST_FILE_SYSTEM;
    this.maxBytesOverride = options.maxBytesOverride;
    this.assets = new AssetRepository(db);
    this.versions = new AssetVersionRepository(db);
    this.tags = new AssetTagRepository(db);
    this.temps = new TemporaryAssetResultRepository(db);
    this.assetService = new AssetService(db);
  }

  // ---- Staging ----------------------------------------------------------------

  /**
   * Copy an external file into project staging and verify the stored copy.
   * Nothing is written to the database. The caller commits or discards the result.
   */
  async stageExternalFile(sourcePath: string, originalName?: string): Promise<StagedAssetFile> {
    if (typeof sourcePath !== 'string' || sourcePath.length === 0 || sourcePath.includes('\0')) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '文件路径无效');
    }
    const source = resolve(sourcePath);
    const name = originalName ?? basename(source);
    const media = resolveAssetMediaType(name);
    if (media === null) {
      const ext = fileExtension(name);
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED,
        ext ? `不支持的文件类型：.${ext}` : '不支持没有扩展名的文件',
        { extension: ext },
      );
    }
    const size = await regularFileSize(source);
    if (size === null) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_FILE_MISSING, '找不到所选文件，可能已被移动或删除');
    }
    if (size === 0) throw ingestError(ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '所选文件为空');
    const limit = this.maxBytesOverride ?? media.maxBytes;
    if (size > limit) {
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_FILE_TOO_LARGE,
        `文件过大：${formatBytes(size)}，超过该类型 ${formatBytes(limit)} 的上限`,
        { sizeBytes: size, maxBytes: limit },
      );
    }

    const stagingDir = await ensureProjectDir(this.root, ASSET_STAGING_DIR);
    const staged = newStagingName(stagingDir);
    try {
      let copied: { hashSha256: string; bytes: number };
      try {
        copied = await this.fs.copyWithHash(source, staged);
      } catch (error) {
        throw ingestError(ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '复制文件失败，导入已取消', {
          cause: error instanceof Error ? error.message : String(error),
        });
      }
      if (copied.bytes !== size) {
        throw ingestError(
          ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
          '文件在复制过程中发生变化，导入已取消',
          { expectedBytes: size, copiedBytes: copied.bytes },
        );
      }
      const verified = await hashFile(staged);
      if (verified.hashSha256 !== copied.hashSha256 || verified.bytes !== copied.bytes) {
        throw ingestError(
          ASSET_ERROR_CODES.ASSET_HASH_MISMATCH,
          '复制后的文件校验失败，导入已取消',
        );
      }
      const head = await readHead(staged, HEAD_BYTES);
      if (!matchesMediaSignature(media, head)) {
        throw ingestError(
          ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED,
          `文件内容与扩展名 .${media.extension} 不符`,
          { extension: media.extension },
        );
      }
      const dims = readImageDimensions(media, head);
      return {
        stagingId: basename(staged, '.part'),
        stagedPath: staged,
        originalName: name,
        media,
        sizeBytes: verified.bytes,
        hashSha256: verified.hashSha256,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        dependencyReport: await this.inspectDependencies(media, source, staged, verified.bytes),
      };
    } catch (error) {
      await removeQuietly(staged);
      throw error;
    }
  }

  /** Delete a staged copy (decision declined, session closed, ...). */
  async discardStaged(staged: StagedAssetFile): Promise<void> {
    await removeQuietly(containedPath(this.root, ASSET_STAGING_DIR, staged.stagedPath));
  }

  /** Remove leftover staging files (an interrupted earlier run). Returns how many. */
  async cleanupStaging(): Promise<number> {
    const files = await listProjectFiles(this.root, ASSET_STAGING_DIR);
    for (const file of files) await removeQuietly(resolve(this.root, file));
    return files.length;
  }

  // ---- Import -------------------------------------------------------------------

  /** Stage + commit in one call (no pending duplicate decision is kept). */
  async importFile(
    projectId: string,
    sourcePath: string,
    options: AssetImportOptions = {},
  ): Promise<AssetImportOutcome> {
    const staged = await this.stageExternalFile(sourcePath);
    try {
      const outcome = await this.importStaged(projectId, staged, options);
      if (outcome.status === 'DUPLICATE_DECISION_REQUIRED') await this.discardStaged(staged);
      return outcome;
    } catch (error) {
      await this.discardStaged(staged);
      throw error;
    }
  }

  /**
   * Commit a staged file as a new Asset (version 1), or resolve a duplicate by decision.
   * On DUPLICATE_DECISION_REQUIRED the staged file is KEPT for a later decision.
   */
  async importStaged(
    projectId: string,
    staged: StagedAssetFile,
    options: AssetImportOptions = {},
  ): Promise<AssetImportOutcome> {
    const decision = options.duplicateDecision;
    if (decision !== undefined && !ASSET_DUPLICATE_DECISIONS.includes(decision)) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_REQUEST_INVALID, '重复文件的处理方式无效');
    }
    const existing = this.assets.findByHash(staged.hashSha256, projectId);
    if (existing !== null) {
      if (decision === undefined) {
        return {
          status: 'DUPLICATE_DECISION_REQUIRED',
          stagingId: staged.stagingId,
          duplicateInfo: {
            existingAssetId: existing.id,
            existingAssetName: existing.name,
            hashSha256: existing.hashSha256,
          },
          originalName: staged.originalName,
          sizeBytes: staged.sizeBytes,
        };
      }
      if (decision === 'SKIP') {
        await this.discardStaged(staged);
        return { status: 'SKIPPED_DUPLICATE', ...summary(existing) };
      }
      if (decision === 'REPLACE') {
        const replaced = await this.replaceStaged(projectId, existing.id, staged, 'REPLACE');
        if (replaced.status === 'UNCHANGED') {
          return { status: 'SKIPPED_DUPLICATE', ...summary(existing) };
        }
        return {
          status: 'REPLACED_DUPLICATE',
          ...summary(this.requireAsset(projectId, existing.id)),
          storedFile: replaced.storedFile,
        };
      }
    }

    const storagePath = await this.finalize(staged);
    try {
      const created = this.db.transaction(() =>
        this.insertImportedRows(projectId, staged, storagePath, options),
      )();
      return {
        status: 'IMPORTED',
        ...summary(created.asset),
        storedFile: this.storedFile(staged, storagePath, created.versionId, 1),
      };
    } catch (error) {
      await removeQuietly(resolve(this.root, storagePath));
      throw this.dbFailure(
        ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
        '写入素材记录失败，导入已回滚',
        error,
      );
    }
  }

  /** Asset + AssetVersion 1 rows of a freshly imported file. Runs inside the caller's transaction. */
  private insertImportedRows(
    projectId: string,
    staged: StagedAssetFile,
    storagePath: string,
    options: AssetImportOptions,
  ): { asset: Asset; versionId: string } {
    const asset = this.assets.create({
      projectId,
      type: staged.media.assetType,
      name: options.name ?? staged.originalName,
      description: options.description,
      mimeType: staged.media.mimeType,
      storagePath,
      sizeBytes: staged.sizeBytes,
      hashSha256: staged.hashSha256,
      width: staged.width ?? undefined,
      height: staged.height ?? undefined,
      lifecycleState: 'ACTIVE',
      healthState: 'HEALTHY',
    });
    const version = this.versions.create({
      assetId: asset.id,
      versionNumber: 1,
      storagePath,
      hashSha256: staged.hashSha256,
      sizeBytes: staged.sizeBytes,
      mimeType: staged.media.mimeType,
      width: staged.width ?? undefined,
      height: staged.height ?? undefined,
      createdByOperation: 'IMPORT',
      metadataSnapshot: this.snapshot(staged, 'IMPORT'),
    });
    const updated = this.assets.update(asset.id, { currentVersionId: version.id });
    this.addTags(asset.id, options.tags);
    return { asset: updated, versionId: version.id };
  }

  // ---- CR-04 B14: assets that travel inside a World Map package ------------------------

  /**
   * Stage in-memory bytes (an asset carried by a portable package) into project staging, with the
   * same checks as an external file: allowed type, size limit, SHA-256 and size equal to what the
   * package declared, the stored copy re-read and re-hashed, content signature vs. extension.
   * Nothing is written to the database.
   */
  async stageBytes(
    bytes: Uint8Array,
    originalName: string,
    expected: { readonly sha256: string; readonly sizeBytes: number },
  ): Promise<StagedAssetFile> {
    const media = resolveAssetMediaType(originalName);
    if (media === null) {
      const ext = fileExtension(originalName);
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED,
        ext ? `不支持的文件类型：.${ext}` : '不支持没有扩展名的文件',
        { extension: ext },
      );
    }
    if (bytes.byteLength === 0) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '素材内容为空');
    }
    const limit = this.maxBytesOverride ?? media.maxBytes;
    if (bytes.byteLength > limit) {
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_FILE_TOO_LARGE,
        `文件过大：${formatBytes(bytes.byteLength)}，超过该类型 ${formatBytes(limit)} 的上限`,
        { sizeBytes: bytes.byteLength, maxBytes: limit },
      );
    }
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== expected.sha256 || bytes.byteLength !== expected.sizeBytes) {
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_HASH_MISMATCH,
        '素材内容与地图包中声明的校验值不一致',
      );
    }
    const stagingDir = await ensureProjectDir(this.root, ASSET_STAGING_DIR);
    const staged = newStagingName(stagingDir);
    try {
      try {
        await writeFile(staged, bytes, { flag: 'wx' });
      } catch (error) {
        throw ingestError(ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '写入暂存文件失败，导入已取消', {
          cause: error instanceof Error ? error.message : String(error),
        });
      }
      const verified = await hashFile(staged);
      if (verified.hashSha256 !== digest || verified.bytes !== bytes.byteLength) {
        throw ingestError(
          ASSET_ERROR_CODES.ASSET_HASH_MISMATCH,
          '写入后的文件校验失败，导入已取消',
        );
      }
      const head = await readHead(staged, HEAD_BYTES);
      if (!matchesMediaSignature(media, head)) {
        throw ingestError(
          ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED,
          `文件内容与扩展名 .${media.extension} 不符`,
          { extension: media.extension },
        );
      }
      const dims = readImageDimensions(media, head);
      return {
        stagingId: basename(staged, '.part'),
        stagedPath: staged,
        originalName,
        media,
        sizeBytes: verified.bytes,
        hashSha256: verified.hashSha256,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        // a package carries single files: sibling files cannot exist beside it
        dependencyReport: await this.inspectDependencies(media, staged, staged, verified.bytes),
      };
    } catch (error) {
      await removeQuietly(staged);
      throw error;
    }
  }

  /**
   * Phase 1 of a package import: move a verified staged file to its final object path. Returns the
   * storage path. No database row exists yet; `removePlacedFile` undoes this when the caller's
   * transaction fails.
   */
  async placeStagedFile(staged: StagedAssetFile): Promise<string> {
    return this.finalize(staged);
  }

  /**
   * Phase 2 (SYNCHRONOUS): create the Asset + AssetVersion rows of a placed file. Call it inside the
   * caller's transaction so the asset rows commit or roll back together with the rest of the import.
   */
  registerPlacedFile(
    projectId: string,
    staged: StagedAssetFile,
    storagePath: string,
    options: AssetImportOptions = {},
  ): { readonly assetId: string; readonly assetVersionId: string } {
    const created = this.insertImportedRows(projectId, staged, storagePath, options);
    return { assetId: created.asset.id, assetVersionId: created.versionId };
  }

  /** Remove a placed file whose rows were never committed (compensation). */
  async removePlacedFile(storagePath: string): Promise<void> {
    await removeQuietly(resolve(this.root, storagePath));
  }

  // ---- Replace --------------------------------------------------------------------

  async replaceFromFile(
    projectId: string,
    assetId: string,
    sourcePath: string,
  ): Promise<AssetReplaceOutcome> {
    this.requireActiveAsset(projectId, assetId);
    const staged = await this.stageExternalFile(sourcePath);
    try {
      return await this.replaceStaged(projectId, assetId, staged, 'REPLACE');
    } catch (error) {
      await this.discardStaged(staged);
      throw error;
    }
  }

  /**
   * Replace an Asset's content with a staged file: a NEW version under a NEW object path.
   * Older version rows and files are untouched; terrain bindings / pins are never changed.
   */
  async replaceStaged(
    projectId: string,
    assetId: string,
    staged: StagedAssetFile,
    operation: 'REPLACE',
  ): Promise<AssetReplaceOutcome> {
    const asset = this.requireActiveAsset(projectId, assetId);
    if (asset.hashSha256.toLowerCase() === staged.hashSha256) {
      await this.discardStaged(staged);
      return { status: 'UNCHANGED', ...summary(asset) };
    }
    const storagePath = await this.finalize(staged);
    try {
      const result = this.db.transaction(() => {
        const replaced = this.assetService.replace(
          projectId,
          assetId,
          storagePath,
          staged.hashSha256,
          staged.sizeBytes,
          staged.media.mimeType,
          staged.width ?? undefined,
          staged.height ?? undefined,
        );
        const updated = this.assets.update(assetId, { healthState: 'HEALTHY' });
        const versionId = updated.currentVersionId as string;
        this.db
          .prepare('UPDATE t_asset_version SET metadata_snapshot = ? WHERE id = ?')
          .run(this.snapshot(staged, operation), versionId);
        const version = this.versions.findById(versionId);
        return { replaced, updated, versionId, versionNumber: version?.versionNumber ?? 0 };
      })();
      return {
        status: 'REPLACED',
        ...summary(result.updated),
        previousVersionId: result.replaced.previousVersionId,
        storedFile: this.storedFile(staged, storagePath, result.versionId, result.versionNumber),
      };
    } catch (error) {
      await removeQuietly(resolve(this.root, storagePath));
      throw this.dbFailure(
        ASSET_ERROR_CODES.ASSET_REPLACE_FAILED,
        '写入新版本失败，替换已回滚',
        error,
      );
    }
  }

  // ---- Relink ---------------------------------------------------------------------

  /**
   * Re-attach an Asset whose stored file went missing: the chosen file must have EXACTLY the
   * recorded content (SHA-256 + size). A verified project-owned copy is made; the Asset (and
   * its current version, when it pointed at the same file) is pointed at that copy.
   */
  async relinkFromFile(
    projectId: string,
    assetId: string,
    sourcePath: string,
  ): Promise<AssetSummary> {
    const asset = this.requireActiveAsset(projectId, assetId);
    // The Asset's own extension decides the media type (the file may have been renamed).
    const extension = fileExtension(asset.storagePath) || fileExtension(sourcePath);
    const staged = await this.stageExternalFile(sourcePath, `relink.${extension}`);
    if (
      staged.hashSha256 !== asset.hashSha256.toLowerCase() ||
      staged.sizeBytes !== asset.sizeBytes
    ) {
      await this.discardStaged(staged);
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_RELINK_FAILED,
        '所选文件与素材记录的内容不一致，无法重新链接',
        { assetId },
      );
    }
    const storagePath = await this.finalize(staged);
    try {
      const updated = this.db.transaction(() => {
        const version =
          asset.currentVersionId !== null ? this.versions.findById(asset.currentVersionId) : null;
        if (version !== null && version.storagePath === asset.storagePath) {
          this.db
            .prepare('UPDATE t_asset_version SET storage_path = ? WHERE id = ?')
            .run(storagePath, version.id);
        }
        return this.assets.update(assetId, { storagePath, healthState: 'HEALTHY' });
      })();
      return summary(updated);
    } catch (error) {
      await removeQuietly(resolve(this.root, storagePath));
      throw this.dbFailure(ASSET_ERROR_CODES.ASSET_RELINK_FAILED, '重新链接失败，已回滚', error);
    }
  }

  // ---- Temporary results ------------------------------------------------------------

  /**
   * Register a temporary result file. It must already be a regular file inside the project's
   * temp/ folder (never staging); its size and SHA-256 are recorded.
   */
  async registerTemporaryFile(
    projectId: string,
    tempPath: string,
    type: string,
    mime?: string,
    expiresAt?: string,
    provenanceDraft?: Record<string, unknown>,
  ): Promise<{ tempResultId: string; projectId: string; status: string; expiresAt: string }> {
    const absolute = containedPath(this.root, ASSET_TEMP_DIR, tempPath);
    containedPathOutside(this.root, ASSET_STAGING_DIR, absolute);
    await assertNoLinkComponents(this.root, absolute);
    const size = await regularFileSize(absolute);
    if (size === null) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_FILE_MISSING, '临时结果文件不存在');
    }
    const { hashSha256 } = await hashFile(absolute);
    const relative = absolute
      .slice(this.root.length + 1)
      .split(/[\\/]/)
      .join('/');
    const created = this.temps.create({
      projectId,
      tempPath: relative,
      type,
      mime: mime ?? resolveAssetMediaType(relative)?.mimeType,
      size,
      hash: hashSha256,
      generationProvenanceDraft: provenanceDraft ? JSON.stringify(provenanceDraft) : undefined,
      expiresAt: expiresAt ?? new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    });
    return {
      tempResultId: created.id,
      projectId: created.projectId,
      status: created.status,
      expiresAt: created.expiresAt,
    };
  }

  /** Promote a temporary result into a formal Asset through the verified copy pipeline. */
  async promoteTemporary(
    projectId: string,
    tempResultId: string,
    name: string,
    description?: string,
    tags?: readonly string[],
  ): Promise<
    AssetSummary & { readonly tempResultId: string; readonly storedFile: StoredFileInfo }
  > {
    const temp = this.temps.findByIdAndProject(tempResultId, projectId);
    if (temp === null) {
      throw ingestError(ASSET_ERROR_CODES.TEMP_ASSET_NOT_FOUND, '临时结果不存在');
    }
    if (temp.status !== 'ACTIVE' || temp.promotedAssetId !== null) {
      throw ingestError(
        ASSET_ERROR_CODES.TEMP_ASSET_PROMOTION_FAILED,
        '该临时结果已处理，不能再次转为正式素材',
      );
    }
    if (temp.expiresAt < nowIso()) {
      throw ingestError(ASSET_ERROR_CODES.TEMP_ASSET_EXPIRED, '临时结果已过期');
    }
    const absolute = containedPath(this.root, ASSET_TEMP_DIR, temp.tempPath);
    await assertNoLinkComponents(this.root, absolute);
    const staged = await this.stageExternalFile(absolute);
    if (temp.hash !== null && temp.hash !== staged.hashSha256) {
      await this.discardStaged(staged);
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_HASH_MISMATCH,
        '临时结果文件已被修改，不能转为正式素材',
      );
    }
    const storagePath = await this.finalize(staged);
    try {
      const created = this.db.transaction(() => {
        const asset = this.assets.create({
          projectId,
          type: temp.type,
          name,
          description,
          mimeType: staged.media.mimeType,
          storagePath,
          sizeBytes: staged.sizeBytes,
          hashSha256: staged.hashSha256,
          width: staged.width ?? undefined,
          height: staged.height ?? undefined,
          lifecycleState: 'ACTIVE',
          healthState: 'HEALTHY',
        });
        const version = this.versions.create({
          assetId: asset.id,
          versionNumber: 1,
          storagePath,
          hashSha256: staged.hashSha256,
          sizeBytes: staged.sizeBytes,
          mimeType: staged.media.mimeType,
          width: staged.width ?? undefined,
          height: staged.height ?? undefined,
          createdByOperation: 'PROMOTE',
          metadataSnapshot: this.snapshot(staged, 'PROMOTE'),
        });
        this.temps.update(tempResultId, { status: 'PROMOTED', promotedAssetId: asset.id });
        this.addTags(asset.id, tags);
        return {
          asset: this.assets.update(asset.id, { currentVersionId: version.id }),
          versionId: version.id,
        };
      })();
      return {
        ...summary(created.asset),
        tempResultId,
        storedFile: this.storedFile(staged, storagePath, created.versionId, 1),
      };
    } catch (error) {
      await removeQuietly(resolve(this.root, storagePath));
      throw this.dbFailure(
        ASSET_ERROR_CODES.TEMP_ASSET_PROMOTION_FAILED,
        '转为正式素材失败，已回滚',
        error,
      );
    }
  }

  // ---- Diagnostics ---------------------------------------------------------------------

  /**
   * Object files no Asset or AssetVersion row of the project refers to (left by a crash
   * between the file move and the database commit). Diagnostic only: nothing is deleted.
   */
  async listOrphanObjects(projectId: string): Promise<string[]> {
    const referenced = new Set(
      (
        this.db
          .prepare(
            `SELECT storage_path AS p FROM t_asset WHERE project_id = ? UNION SELECT v.storage_path AS p FROM t_asset_version v JOIN t_asset a ON a.id = v.asset_id WHERE a.project_id = ?`,
          )
          .all(projectId, projectId) as Array<{ p: string }>
      ).map((r) => r.p),
    );
    return (await listProjectFiles(this.root, ASSET_OBJECTS_DIR)).filter((f) => !referenced.has(f));
  }

  // ---- Helpers ----------------------------------------------------------------------------

  private requireAsset(projectId: string, assetId: string): Asset {
    const asset = this.assets.findByIdAndProject(assetId, projectId);
    if (asset === null)
      throw ingestError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, '素材不存在', { assetId });
    return asset;
  }

  private requireActiveAsset(projectId: string, assetId: string): Asset {
    const asset = this.requireAsset(projectId, assetId);
    if (asset.lifecycleState !== 'ACTIVE') {
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        '素材不处于可用状态，无法执行此操作',
        {
          assetId,
          lifecycleState: asset.lifecycleState,
        },
      );
    }
    return asset;
  }

  /** Move a verified staged file to a fresh object path. Returns the posix storage path. */
  private async finalize(staged: StagedAssetFile): Promise<string> {
    const from = containedPath(this.root, ASSET_STAGING_DIR, staged.stagedPath);
    await ensureProjectDir(this.root, ASSET_OBJECTS_DIR);
    const storagePath = newObjectPath(staged.media.extension);
    const to = containedPath(this.root, ASSET_OBJECTS_DIR, storagePath);
    try {
      await this.fs.rename(from, to);
    } catch (error) {
      await removeQuietly(from);
      throw ingestError(
        ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
        '移动文件到项目素材目录失败，已取消',
        {
          cause: error instanceof Error ? error.message : String(error),
        },
      );
    }
    if ((await fileSize(to)) !== staged.sizeBytes) {
      await removeQuietly(to);
      throw ingestError(ASSET_ERROR_CODES.ASSET_HASH_MISMATCH, '存储后的文件大小与校验结果不一致');
    }
    return storagePath;
  }

  /** "namespace:name" tags, as AssetService.import accepts them. */
  private addTags(assetId: string, tags: readonly string[] | undefined): void {
    for (const tag of tags ?? []) {
      const colon = tag.indexOf(':');
      if (colon > 0 && colon < tag.length - 1) {
        this.tags.create({ assetId, namespace: tag.slice(0, colon), name: tag.slice(colon + 1) });
      }
    }
  }

  private snapshot(staged: StagedAssetFile, operation: string): string {
    return JSON.stringify({
      source: {
        operation,
        originalName: staged.originalName,
        extension: staged.media.extension,
        storedAt: nowIso(),
        completeness: staged.dependencyReport.completeness,
        dependencies: staged.dependencyReport.dependencies,
      },
    });
  }

  private storedFile(
    staged: StagedAssetFile,
    storagePath: string,
    versionId: string,
    versionNumber: number,
  ): StoredFileInfo {
    return {
      storagePath,
      versionId,
      versionNumber,
      sizeBytes: staged.sizeBytes,
      hashSha256: staged.hashSha256,
      mimeType: staged.media.mimeType,
      width: staged.width,
      height: staged.height,
      originalName: staged.originalName,
      dependencyReport: staged.dependencyReport,
    };
  }

  private dbFailure(
    code: (typeof ASSET_ERROR_CODES)[keyof typeof ASSET_ERROR_CODES],
    message: string,
    error: unknown,
  ): HairuiboError {
    // Always a Chinese, rollback-explicit message; the underlying error stays in the context.
    return ingestError(code, message, {
      causeCode: error instanceof HairuiboError ? error.code : undefined,
      cause: error instanceof Error ? error.message : String(error),
    });
  }

  /** Is `uri` (already classified RELATIVE) a regular file beside the source? */
  private async siblingExists(source: string, uri: string): Promise<boolean> {
    try {
      return (await regularFileSize(join(dirname(source), decodeURIComponent(uri)))) !== null;
    } catch {
      return false;
    }
  }

  /** External references of a 3D source and whether each exists beside the ORIGINAL file. */
  private async inspectDependencies(
    media: AssetMediaType,
    source: string,
    staged: string,
    size: number,
  ): Promise<AssetSourceDependencyReport> {
    const format = media.extension.toUpperCase();
    if (format === 'STL') return { completeness: 'SELF_CONTAINED', dependencies: [] };
    if (format === 'FBX') return { completeness: 'NOT_INSPECTED', dependencies: [] };
    if (!media.mayReferenceFiles) return { completeness: 'NOT_APPLICABLE', dependencies: [] };
    let bytes: Uint8Array;
    if (format === 'GLB') {
      const head = await readHead(staged, 20);
      const jsonLength =
        head.length === 20 ? new DataView(head.buffer, head.byteOffset).getUint32(12, true) : 0;
      if (jsonLength === 0 || jsonLength > DEPENDENCY_INSPECTION_MAX_BYTES) {
        return { completeness: 'NOT_INSPECTED', dependencies: [] };
      }
      bytes = await readHead(staged, 20 + jsonLength);
    } else {
      if (size > DEPENDENCY_INSPECTION_MAX_BYTES)
        return { completeness: 'NOT_INSPECTED', dependencies: [] };
      bytes = new Uint8Array(await readFile(staged));
    }
    const report = inspectMap3DSourceDependencies(format, bytes);
    if (report.inspection === 'NOT_INSPECTED')
      return { completeness: 'NOT_INSPECTED', dependencies: [] };
    const dependencies: AssetSourceDependency[] = [];
    for (const ref of report.references) {
      let status: AssetSourceDependency['status'];
      if (ref.classification === 'EMBEDDED') status = 'EMBEDDED';
      else if (ref.classification === 'UNSAFE') status = 'UNSAFE';
      else {
        status = (await this.siblingExists(source, ref.uri)) ? 'PRESENT' : 'MISSING';
      }
      dependencies.push({
        kind: ref.kind,
        uri: ref.uri.startsWith('data:') ? 'data:…' : ref.uri,
        status,
      });
    }
    const external = dependencies.some((d) => d.status !== 'EMBEDDED');
    return {
      completeness: external ? 'HAS_EXTERNAL_DEPENDENCIES' : 'SELF_CONTAINED',
      dependencies,
    };
  }
}

/** Require `absolute` to be OUTSIDE root/base (temp results may not live in staging). */
function containedPathOutside(root: string, base: string, absolute: string): void {
  try {
    containedPath(root, base, absolute);
  } catch {
    return;
  }
  throw ingestError(
    ASSET_ERROR_CODES.ASSET_PATH_UNSAFE,
    '路径不安全：不能使用导入暂存目录中的文件',
  );
}

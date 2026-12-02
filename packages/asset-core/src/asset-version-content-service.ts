/**
 * Asset Version Content Service — Pre-M14 CR-01
 *
 * Returns the bytes of ONE explicitly named AssetVersion of a project Asset:
 *
 *   (projectId, assetId, assetVersionId) → authorized t_asset + t_asset_version rows
 *     → StoragePathAssetContentReader.readBounded (one open handle, exact size)
 *     → SHA-256 check against the version record → bytes
 *
 * Rules:
 * - The caller names the version. The current version is never substituted, and
 *   findCurrentByAssetId is not used as an authorization step: authorization is the pair of
 *   rows (asset belongs to the project, version belongs to that asset).
 * - The asset must be ACTIVE and not deleted. A missing asset, a foreign-project asset and a
 *   version that belongs to another asset all answer with the same "not available" error, so
 *   the answer never reveals what exists elsewhere.
 * - Physical content is located only through the version's recorded storage path and the
 *   project-root-bounded reader (no traversal, links, junctions, URLs or foreign paths).
 * - Limits are fixed server-side constants (ASSET_VERSION_BYTES_LIMITS). The request carries no
 *   offset, length or limit, and the budget is released on completion and on failure.
 * - Read-only: a read-only project may call it; nothing is written.
 * - Errors are HairuiboError with Simplified Chinese messages and no physical path.
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import {
  StoragePathAssetContentReader,
  type AssetContentBoundedReadOptions,
  type AssetContentFileSystem,
  type AssetContentLocation,
} from '@hairuibo/database';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';
import type { AssetVersion } from './types';

/** Server-controlled limits. The Renderer can neither read nor raise them. */
export const ASSET_VERSION_BYTES_LIMITS = Object.freeze({
  /** Largest single AssetVersion that may be returned (64 MiB). */
  maxFileBytes: 64 * 1024 * 1024,
  /** Reads running at the same time. */
  maxConcurrentReads: 2,
  /** Sum of the recorded sizes of all reads running at the same time (128 MiB). */
  maxInFlightBytes: 128 * 1024 * 1024,
});

/** The exact request: three identifiers and nothing else. */
export interface AssetVersionBytesRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
}

export interface AssetVersionBytesResult {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly bytes: Uint8Array;
}

/** Content reader seam (tests): the production one is StoragePathAssetContentReader. */
export interface AssetVersionContentReader {
  readBounded(
    location: AssetContentLocation,
    options?: AssetContentBoundedReadOptions,
  ): Promise<Uint8Array>;
}

export interface AssetVersionReadLimits {
  readonly maxFileBytes: number;
  readonly maxConcurrentReads: number;
  readonly maxInFlightBytes: number;
}

/**
 * Process-wide in-flight read budget. One instance is shared by every request, so the limits
 * hold across project sessions too. acquire() never waits: an over-budget request is refused
 * (ASSET_VERSION_BYTES_BUSY) and the Renderer may retry.
 */
export class AssetVersionReadBudget {
  private reads = 0;
  private bytes = 0;

  constructor(
    private readonly limits: Pick<
      AssetVersionReadLimits,
      'maxConcurrentReads' | 'maxInFlightBytes'
    > = ASSET_VERSION_BYTES_LIMITS,
  ) {}

  /** A release function, or null when the budget cannot take another read of this size. */
  tryAcquire(sizeBytes: number): (() => void) | null {
    if (
      this.reads + 1 > this.limits.maxConcurrentReads ||
      this.bytes + sizeBytes > this.limits.maxInFlightBytes
    ) {
      return null;
    }
    this.reads += 1;
    this.bytes += sizeBytes;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.reads -= 1;
      this.bytes -= sizeBytes;
    };
  }

  get inFlight(): { readonly reads: number; readonly bytes: number } {
    return { reads: this.reads, bytes: this.bytes };
  }
}

export interface AssetVersionContentServiceOptions {
  /** Root of the open project (required: content is located inside it). */
  readonly projectRoot: string;
  /** Shared budget (default: a private one — production wiring passes the shared instance). */
  readonly budget?: AssetVersionReadBudget;
  /** Content reader (tests); default: StoragePathAssetContentReader bounded to projectRoot. */
  readonly contentReader?: AssetVersionContentReader;
  /** File-system seam of the default reader (tests inject races). */
  readonly fileSystem?: AssetContentFileSystem;
  /** Limits (tests may lower them; the IPC layer never exposes them). */
  readonly limits?: AssetVersionReadLimits;
}

const GONE_LIFECYCLE_STATES = new Set(['PURGED', 'FORCE_DELETED']);

const NOT_AVAILABLE_MESSAGE = '素材版本不可用';

function notAvailable(): HairuiboError {
  return new HairuiboError(ASSET_ERROR_CODES.ASSET_VERSION_NOT_AVAILABLE, NOT_AVAILABLE_MESSAGE);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export class AssetVersionContentService {
  private readonly assets: AssetRepository;
  private readonly versions: AssetVersionRepository;
  private readonly reader: AssetVersionContentReader;
  private readonly budget: AssetVersionReadBudget;
  private readonly limits: AssetVersionReadLimits;

  constructor(db: Database.Database, options: AssetVersionContentServiceOptions) {
    this.assets = new AssetRepository(db);
    this.versions = new AssetVersionRepository(db);
    this.limits = options.limits ?? ASSET_VERSION_BYTES_LIMITS;
    this.budget = options.budget ?? new AssetVersionReadBudget(this.limits);
    this.reader =
      options.contentReader ??
      new StoragePathAssetContentReader({
        projectRoot: options.projectRoot,
        maxBytes: this.limits.maxFileBytes,
        ...(options.fileSystem !== undefined ? { fileSystem: options.fileSystem } : {}),
      });
  }

  /**
   * Read-only authorization against the current database state: the asset belongs to the
   * project, is ACTIVE and not deleted, and the version exists and belongs to that asset.
   * Called before the read and again, as the final validation, before bytes are delivered.
   */
  private authorize(request: AssetVersionBytesRequest): AssetVersion {
    const { projectId, assetId, assetVersionId } = request;
    const asset = this.assets.findByIdAndProject(assetId, projectId, true);
    if (asset === null) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, '素材不存在');
    }
    if (asset.deletedAt !== null || GONE_LIFECYCLE_STATES.has(asset.lifecycleState)) {
      throw notAvailable();
    }
    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        '素材不处于可用状态（已在回收站），不能读取内容',
        { lifecycleState: asset.lifecycleState },
      );
    }
    const version = this.versions.findById(assetVersionId);
    // A version of another asset (or project) is indistinguishable from a missing one
    if (version === null || version.assetId !== assetId) throw notAvailable();
    return version;
  }

  /**
   * Bytes of exactly `assetVersionId`. `signal` aborts an in-flight read (project closed or
   * switched); an abort surfaces as ASSET_VERSION_BYTES_SESSION_EXPIRED.
   */
  async readExactVersion(
    request: AssetVersionBytesRequest,
    options: Pick<AssetContentBoundedReadOptions, 'signal'> = {},
  ): Promise<AssetVersionBytesResult> {
    const { assetId, assetVersionId } = request;

    // ---- authorization: project → asset → lifecycle → version-of-this-asset ----
    const version = this.authorize(request);

    if (!Number.isSafeInteger(version.sizeBytes) || version.sizeBytes < 0) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_FILE_CORRUPT, '素材版本记录的大小无效');
    }
    if (version.sizeBytes > this.limits.maxFileBytes) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_FILE_TOO_LARGE,
        '素材文件超过允许读取的大小上限',
        { limitBytes: this.limits.maxFileBytes, sizeBytes: version.sizeBytes },
      );
    }

    // ---- budget (held until the read finishes or fails) ----
    const release = this.budget.tryAcquire(version.sizeBytes);
    if (release === null) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_VERSION_BYTES_BUSY,
        '素材读取任务过多，请稍后重试',
      );
    }
    try {
      let bytes: Uint8Array;
      try {
        bytes = await this.reader.readBounded(
          {
            assetId,
            storagePath: version.storagePath,
            sizeBytes: version.sizeBytes,
          },
          options.signal !== undefined ? { signal: options.signal } : {},
        );
      } catch (error) {
        if (options.signal?.aborted) throw sessionExpired();
        // A concurrent purge/delete may remove the backing file before this read finishes.
        // Re-check authorization so lifecycle changes take precedence over the I/O error.
        const latest = this.authorize(request);
        if (
          latest.storagePath !== version.storagePath ||
          latest.sizeBytes !== version.sizeBytes ||
          latest.hashSha256 !== version.hashSha256 ||
          latest.mimeType !== version.mimeType
        ) {
          throw notAvailable();
        }
        throw error;
      }
      if (options.signal?.aborted) throw sessionExpired();

      // Defence in depth: the reader already guarantees the length
      if (bytes.byteLength !== version.sizeBytes) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_FILE_CORRUPT,
          '素材文件大小与记录不一致（可能已损坏）',
        );
      }
      // The response owns its ArrayBuffer exclusively (a view into a larger or shared buffer is
      // copied): structured cloning over IPC clones the whole backing buffer
      if (bytes.byteOffset !== 0 || bytes.buffer.byteLength !== bytes.byteLength) {
        bytes = bytes.slice();
      }
      const actualHash = sha256(bytes);
      if (actualHash !== version.hashSha256.toLowerCase()) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_HASH_MISMATCH,
          '素材文件内容与记录的校验值不一致（可能已损坏）',
        );
      }
      // ---- final validation boundary ----
      // Re-run the same read-only authorization against the database as it is NOW, and require
      // the version record to still describe the content that was read. This narrows, but does not
      // make atomic, the window between the first check and delivery: a change committed after
      // this line (and before the caller returns) is not observable here. The IPC layer adds the
      // session re-check right after, with session-expiry taking precedence over any error.
      const latest = this.authorize(request);
      if (
        latest.storagePath !== version.storagePath ||
        latest.sizeBytes !== version.sizeBytes ||
        latest.hashSha256 !== version.hashSha256 ||
        latest.mimeType !== version.mimeType
      ) {
        throw notAvailable();
      }
      return {
        assetId,
        assetVersionId,
        mimeType: version.mimeType,
        sizeBytes: bytes.byteLength,
        hashSha256: actualHash,
        bytes,
      };
    } finally {
      release();
    }
  }
}

export function sessionExpired(): HairuiboError {
  return new HairuiboError(
    ASSET_ERROR_CODES.ASSET_VERSION_BYTES_SESSION_EXPIRED,
    '项目已关闭或切换，本次素材读取已作废',
  );
}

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
export const ASSET_VERSION_BYTES_LIMITS = Object.freeze({
  maxFileBytes: 64 * 1024 * 1024,
  maxConcurrentReads: 2,
  maxInFlightBytes: 128 * 1024 * 1024,
});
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
export class AssetVersionReadBudget {
  private reads = 0;
  private bytes = 0;
  constructor(
    private readonly limits: Pick<
      AssetVersionReadLimits,
      'maxConcurrentReads' | 'maxInFlightBytes'
    > = ASSET_VERSION_BYTES_LIMITS,
  ) {}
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
  readonly projectRoot: string;
  readonly budget?: AssetVersionReadBudget;
  readonly contentReader?: AssetVersionContentReader;
  readonly fileSystem?: AssetContentFileSystem;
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
    if (version === null || version.assetId !== assetId) throw notAvailable();
    return version;
  }
  async readExactVersion(
    request: AssetVersionBytesRequest,
    options: Pick<AssetContentBoundedReadOptions, 'signal'> = {},
  ): Promise<AssetVersionBytesResult> {
    const { assetId, assetVersionId } = request;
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
        this.authorize(request);
        throw error;
      }
      if (options.signal?.aborted) throw sessionExpired();
      if (bytes.byteLength !== version.sizeBytes) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_FILE_CORRUPT,
          '素材文件大小与记录不一致（可能已损坏）',
        );
      }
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

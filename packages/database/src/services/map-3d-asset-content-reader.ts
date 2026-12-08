import { constants as fsConstants, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { open as openFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  ASSET_ERROR_CODES,
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';
import { MAP_3D_SOURCE_MAX_BYTES } from '@hairuibo/world-map-core';
export interface AssetContentLocation {
  readonly assetId: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
}
export interface AssetContentReader {
  read(location: AssetContentLocation): Uint8Array;
}
export interface AssetContentBoundedReadOptions {
  readonly signal?: AbortSignal;
}
export interface AssetContentReadHandle {
  stat(): Promise<{
    isFile(): boolean;
    readonly size: number;
    readonly dev?: bigint | number;
    readonly ino?: bigint | number;
    readonly mtimeMs?: number;
  }>;
  read(target: Uint8Array, offset: number, length: number, position: number): Promise<number>;
  close(): Promise<void>;
}
export interface AssetContentFileSystem {
  lstat(path: string): {
    isSymbolicLink(): boolean;
    isFile(): boolean;
    readonly size: number;
    readonly dev?: bigint | number;
    readonly ino?: bigint | number;
  };
  realpath(path: string): string;
  readFile(path: string): Uint8Array;
  open?(path: string): Promise<AssetContentReadHandle>;
}
export const ASSET_CONTENT_READ_CHUNK_BYTES = 1024 * 1024;
export interface StoragePathAssetContentReaderOptions {
  readonly projectRoot?: string;
  readonly maxBytes?: number;
  readonly fileSystem?: AssetContentFileSystem;
}
export const NODE_ASSET_CONTENT_FILE_SYSTEM: AssetContentFileSystem = {
  lstat: (path) => {
    const stat = lstatSync(path, { bigint: true });
    return {
      isSymbolicLink: () => stat.isSymbolicLink(),
      isFile: () => stat.isFile(),
      size: Number(stat.size),
      dev: stat.dev,
      ino: stat.ino,
    };
  },
  realpath: (path) => realpathSync.native(path),
  readFile: (path) => {
    const buffer = readFileSync(path);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  },
  open: async (path) => {
    const handle = await openFile(
      path,
      fsConstants.O_RDONLY | ((fsConstants.O_NOFOLLOW as number | undefined) ?? 0),
    );
    return {
      stat: async () => {
        const stat = await handle.stat({ bigint: true });
        return {
          isFile: () => stat.isFile(),
          size: Number(stat.size),
          dev: stat.dev,
          ino: stat.ino,
          mtimeMs: Number(stat.mtimeNs / 1_000_000n),
        };
      },
      read: async (target, offset, length, position) =>
        (await handle.read(target, offset, length, position)).bytesRead,
      close: () => handle.close(),
    };
  },
};
type ReadFailureKind = 'too-large' | 'unsafe' | 'missing' | 'size-mismatch' | 'changed';
type ReadFailure = (
  kind: ReadFailureKind,
  reason: string,
  extra?: Record<string, unknown>,
) => never;
interface LocatedContent {
  readonly resolved: string;
  readonly size: number;
  readonly dev: bigint | number | undefined;
  readonly ino: bigint | number | undefined;
}
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;
export function isPathInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}
const sameIdentity = (a: bigint | number | undefined, b: bigint | number | undefined): boolean =>
  a === undefined || b === undefined || BigInt(a) === BigInt(b);
const BOUNDED_FAILURES: Record<ReadFailureKind, readonly [HairuiboErrorCode, string]> = {
  'too-large': [ASSET_ERROR_CODES.ASSET_FILE_TOO_LARGE, '素材文件超过允许读取的大小上限'],
  'unsafe': [ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '素材存储位置不安全，已拒绝读取'],
  'missing': [ASSET_ERROR_CODES.ASSET_FILE_MISSING, '素材文件缺失或无法读取'],
  'size-mismatch': [ASSET_ERROR_CODES.ASSET_FILE_CORRUPT, '素材文件大小与记录不一致（可能已损坏）'],
  'changed': [ASSET_ERROR_CODES.ASSET_FILE_CORRUPT, '素材文件在读取过程中发生变化，已拒绝'],
};
export class StoragePathAssetContentReader implements AssetContentReader {
  private readonly projectRoot: string | null;
  private readonly maxBytes: number;
  private readonly fs: AssetContentFileSystem;
  constructor(options: StoragePathAssetContentReaderOptions = {}) {
    this.projectRoot = options.projectRoot ? resolve(options.projectRoot) : null;
    this.maxBytes = options.maxBytes ?? MAP_3D_SOURCE_MAX_BYTES;
    this.fs = options.fileSystem ?? NODE_ASSET_CONTENT_FILE_SYSTEM;
  }
  read(location: AssetContentLocation): Uint8Array {
    const { assetId } = location;
    const fail: ReadFailure = (kind, reason, extra) => {
      if (kind === 'size-mismatch') {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
          `Asset ${assetId} file size ${String(extra?.['actualSize'])} differs from Asset record ${location.sizeBytes}`,
          { assetId, recordedSize: location.sizeBytes, ...extra },
        );
      }
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
        `Asset content unavailable for ${assetId}: ${reason}`,
        { assetId, reason },
      );
    };
    const located = this.locate(location, fail);
    try {
      return this.fs.readFile(located.resolved);
    } catch {
      return fail('missing', 'file could not be read');
    }
  }
  async readBounded(
    location: AssetContentLocation,
    options: AssetContentBoundedReadOptions = {},
  ): Promise<Uint8Array> {
    const { assetId } = location;
    const fail: ReadFailure = (kind) => {
      const [code, message] = BOUNDED_FAILURES[kind];
      throw new HairuiboError(code, message, { assetId });
    };
    const open = this.fs.open;
    if (open === undefined) return fail('unsafe', 'bounded reads are not supported');
    const located = this.locate(location, fail);
    this.throwIfAborted(options.signal);
    let handle: AssetContentReadHandle;
    try {
      handle = await open.call(this.fs, located.resolved);
    } catch {
      return fail('missing', 'file could not be opened');
    }
    try {
      const before = await handle.stat();
      if (!before.isFile()) fail('unsafe', 'not a regular file');
      if (!sameIdentity(before.dev, located.dev) || !sameIdentity(before.ino, located.ino)) {
        fail('changed', 'file was replaced after validation');
      }
      if (before.size !== location.sizeBytes) fail('size-mismatch', 'size differs from record');
      const size = location.sizeBytes;
      const buffer = Buffer.alloc(size);
      let offset = 0;
      while (offset < size) {
        this.throwIfAborted(options.signal);
        const count = await handle.read(
          buffer,
          offset,
          Math.min(ASSET_CONTENT_READ_CHUNK_BYTES, size - offset),
          offset,
        );
        if (count === 0) break;
        offset += count;
      }
      if (offset !== size) fail('size-mismatch', 'file ended before the recorded size');
      const probe = Buffer.allocUnsafe(1);
      if ((await handle.read(probe, 0, 1, size)) > 0) fail('size-mismatch', 'file grew');
      const after = await handle.stat();
      if (
        after.size !== before.size ||
        (before.mtimeMs !== undefined &&
          after.mtimeMs !== undefined &&
          before.mtimeMs !== after.mtimeMs)
      ) {
        fail('changed', 'file changed while it was read');
      }
      let current: ReturnType<AssetContentFileSystem['lstat']>;
      try {
        current = this.fs.lstat(located.resolved);
      } catch {
        return fail('changed', 'file disappeared while it was read');
      }
      if (
        current.isSymbolicLink() ||
        !sameIdentity(current.dev, located.dev) ||
        !sameIdentity(current.ino, located.ino)
      ) {
        fail('changed', 'file was replaced while it was read');
      }
      this.throwIfAborted(options.signal);
      return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    } finally {
      await handle.close().catch(() => undefined);
    }
  }
  private throwIfAborted(signal: AbortSignal | undefined): void {
    if (signal?.aborted) {
      throw signal.reason instanceof Error
        ? signal.reason
        : new Error('Asset content read aborted');
    }
  }
  private locate(location: AssetContentLocation, fail: ReadFailure): LocatedContent {
    const { storagePath } = location;
    if (location.sizeBytes > this.maxBytes) {
      fail('too-large', `size ${location.sizeBytes} exceeds limit ${this.maxBytes}`);
    }
    if (storagePath.length === 0 || storagePath.includes('\0')) {
      fail('unsafe', 'storage path is empty or malformed');
    }
    if (URL_SCHEME.test(storagePath)) {
      fail('unsafe', 'storage path is a URL, not local Asset storage');
    }
    if (storagePath.split(/[/\\]/).includes('..')) {
      fail('unsafe', 'storage path contains traversal');
    }
    const root = this.projectRoot;
    if (root === null) return fail('unsafe', 'a project root is required to locate Asset content');
    const resolved = isAbsolute(storagePath) ? resolve(storagePath) : resolve(root, storagePath);
    if (!isPathInside(root, resolved) || resolved === root) {
      fail('unsafe', 'storage path is outside the project root');
    }
    let size = 0;
    let dev: bigint | number | undefined;
    let ino: bigint | number | undefined;
    let current = root;
    const segments = relative(root, resolved).split(sep);
    for (const [index, segment] of segments.entries()) {
      current = join(current, segment);
      let stat: ReturnType<AssetContentFileSystem['lstat']>;
      try {
        stat = this.fs.lstat(current);
      } catch {
        return fail('missing', 'file is missing or unreadable');
      }
      if (stat.isSymbolicLink()) {
        fail('unsafe', 'storage path traverses a symbolic link or junction');
      }
      if (index === segments.length - 1) {
        if (!stat.isFile()) fail('unsafe', 'storage path is not a regular file');
        size = stat.size;
        dev = stat.dev;
        ino = stat.ino;
      }
    }
    let realRoot: string;
    let realFile: string;
    try {
      realRoot = this.fs.realpath(root);
      realFile = this.fs.realpath(resolved);
    } catch {
      return fail('missing', 'file is missing or unreadable');
    }
    if (!isPathInside(realRoot, realFile)) fail('unsafe', 'real path escapes the project root');
    if (size !== location.sizeBytes) {
      fail('size-mismatch', 'size differs from record', { actualSize: size });
    }
    return { resolved, size, dev, ino };
  }
}

/**
 * Map 3D Asset Content Reader — M08-B06
 *
 * The single place where B06 touches the file system.
 *
 * Content is located ONLY through the Asset Engine record (t_asset.storage_path),
 * looked up by stable assetId — the same locator AssetHealthService uses.
 * Callers can never pass an arbitrary path: the service hands this reader
 * the Asset row it loaded itself.
 *
 * Safety rules (project root boundary):
 * - a project root is required; every storage path — relative or absolute —
 *   must resolve inside it (no arbitrary absolute paths)
 * - URL-scheme storage paths (http:, file:, data: …) are refused
 * - `..` segments are refused
 * - every path component below the root is lstat'ed: symbolic links and
 *   junctions anywhere on the path are refused
 * - the real path (realpath) of the file must stay inside the real project root
 * - only regular files are read; on-disk size must equal the Asset record
 * - read-only: the file is opened for reading only, never written
 *
 * Two read entry points share the same location checks:
 * - read(): synchronous, whole-file (World Map B06/B07; unchanged behaviour)
 * - readBounded(): asynchronous, Pre-M14 CR-01 exact AssetVersion bytes. It reads through ONE
 *   open handle, requires the handle to be the very file the checks accepted (device + inode),
 *   reads in chunks into a buffer of exactly the recorded size, treats a short read or any
 *   extra byte as corruption, and re-checks size / mtime / path identity afterwards. That closes
 *   the check-then-read replacement window of read(). It can be aborted between chunks.
 */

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

/** Asset Engine facts needed to locate content (always loaded by assetId) */
export interface AssetContentLocation {
  readonly assetId: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
}

/** Reads Asset content. Injectable for tests or alternative Asset storage. */
export interface AssetContentReader {
  read(location: AssetContentLocation): Uint8Array;
}

/** Options of a bounded read */
export interface AssetContentBoundedReadOptions {
  /** Aborts the read between chunks (project closed / switched) */
  readonly signal?: AbortSignal;
}

/** One open, read-only file handle (readBounded) */
export interface AssetContentReadHandle {
  stat(): Promise<{
    isFile(): boolean;
    readonly size: number;
    readonly dev?: bigint | number;
    readonly ino?: bigint | number;
    readonly mtimeMs?: number;
  }>;
  /** Reads up to `length` bytes at absolute `position`; resolves with the byte count. */
  read(target: Uint8Array, offset: number, length: number, position: number): Promise<number>;
  close(): Promise<void>;
}

/** Minimal file-system seam (defaults to node:fs) */
export interface AssetContentFileSystem {
  lstat(path: string): {
    isSymbolicLink(): boolean;
    isFile(): boolean;
    readonly size: number;
    /** File identity, when the file system reports it (checked by readBounded) */
    readonly dev?: bigint | number;
    readonly ino?: bigint | number;
  };
  realpath(path: string): string;
  readFile(path: string): Uint8Array;
  /** Opens a regular file read-only (needed by readBounded; absent in minimal test seams) */
  open?(path: string): Promise<AssetContentReadHandle>;
}

/** Read chunk size of readBounded (1 MiB): the loop yields to the event loop between chunks */
export const ASSET_CONTENT_READ_CHUNK_BYTES = 1024 * 1024;

export interface StoragePathAssetContentReaderOptions {
  /** Project root: every storage path must resolve inside it (required to read) */
  readonly projectRoot?: string;
  /** Maximum readable size (default MAP_3D_SOURCE_MAX_BYTES) */
  readonly maxBytes?: number;
  /** File-system operations (default: node:fs) */
  readonly fileSystem?: AssetContentFileSystem;
}

/** The node:fs seam (exported so tests can wrap it to inject races) */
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
    // O_NOFOLLOW is undefined on Windows; the component walk already refused reparse points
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

/** Why a location check or a read failed (mapped to an error code by each entry point) */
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

/** Scheme prefix of at least two characters (a single letter is a Windows drive) */
const URL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;

/** True when `target` is `root` itself or inside it (platform path semantics) */
export function isPathInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

const sameIdentity = (a: bigint | number | undefined, b: bigint | number | undefined): boolean =>
  a === undefined || b === undefined || BigInt(a) === BigInt(b);

/** readBounded failure → Asset error code + Simplified Chinese message (never a path) */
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
    // Error context intentionally omits the physical path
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

  /**
   * Pre-M14 CR-01: read the exact bytes the Asset record describes, through one open handle.
   * Failures are Asset error codes with Simplified Chinese messages and no physical path.
   */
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
      // The handle must be the file the checks accepted, not one swapped in since
      if (!sameIdentity(before.dev, located.dev) || !sameIdentity(before.ino, located.ino)) {
        fail('changed', 'file was replaced after validation');
      }
      if (before.size !== location.sizeBytes) fail('size-mismatch', 'size differs from record');

      const size = location.sizeBytes;
      // Buffer.alloc (never the shared pool): the result owns its ArrayBuffer exclusively, so
      // structured cloning over IPC cannot carry unrelated pooled memory along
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
      // One byte past the recorded size: the file grew while it was being read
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
      // The path must still name the file that was read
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

  /** Path, containment, link and size checks shared by read() and readBounded() */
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

    // Lexical containment: absolute and relative paths alike must stay in the root
    const resolved = isAbsolute(storagePath) ? resolve(storagePath) : resolve(root, storagePath);
    if (!isPathInside(root, resolved) || resolved === root) {
      fail('unsafe', 'storage path is outside the project root');
    }

    // Walk every component below the root: no symbolic link / junction anywhere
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

    // Real-path containment (defence in depth against other reparse points)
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

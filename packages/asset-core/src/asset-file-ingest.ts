/**
 * Asset file ingest — Pre-M14 G-05 (main process only)
 *
 * The only place where the Asset Engine reads external files and writes project-owned ones.
 *
 * - Project boundary: every project-side path is resolved against the project root,
 *   canonicalized and contained; no `..`, no symbolic link / junction on any component.
 * - Staging: bytes are streamed into `temp/asset-staging/<uuid>.part` while hashed, flushed
 *   to disk, then re-read and re-hashed (the stored copy is what gets verified).
 * - Finalize: a verified staged file is renamed into `assets/objects/<uuid>.<ext>` (a fresh
 *   name: an existing file is never overwritten).
 *
 * The file-system operations are injectable so tests can prove failure handling.
 */

import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, realpathSync, statSync } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';

/** Project-relative storage directories (posix form is what the database records). */
export const ASSET_OBJECTS_DIR = 'assets/objects';
export const ASSET_STAGING_DIR = 'temp/asset-staging';
export const ASSET_TEMP_DIR = 'temp';

/** File-system seam (defaults to node:fs). */
export interface AssetIngestFileSystem {
  /** Stream `source` into a NEW file `target` (must not exist), returning hash + byte count. */
  copyWithHash(source: string, target: string): Promise<{ hashSha256: string; bytes: number }>;
  rename(from: string, to: string): Promise<void>;
}

export const NODE_INGEST_FILE_SYSTEM: AssetIngestFileSystem = {
  async copyWithHash(source, target) {
    const hash = createHash('sha256');
    let bytes = 0;
    const tap = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk);
        bytes += chunk.length;
        done(null, chunk);
      },
    });
    await pipeline(createReadStream(source), tap, createWriteStream(target, { flags: 'wx' }));
    const handle = await open(target, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    return { hashSha256: hash.digest('hex'), bytes };
  },
  rename: (from, to) => rename(from, to),
};

export function ingestError(
  code: (typeof ASSET_ERROR_CODES)[keyof typeof ASSET_ERROR_CODES],
  message: string,
  context: Record<string, unknown> = {},
): HairuiboError {
  return new HairuiboError(code, message, context);
}

/** Resolve a project-relative (or absolute) path and require it to stay inside `root/base`. */
export function containedPath(root: string, base: string, path: string): string {
  if (path.length === 0 || path.includes('\0') || path.split(/[/\\]/).includes('..')) {
    throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '路径不安全：包含非法片段');
  }
  const baseDir = resolve(root, base);
  const resolved = isAbsolute(path) ? resolve(path) : resolve(root, path);
  const rel = relative(baseDir, resolved);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '路径不安全：超出项目受控目录');
  }
  return resolved;
}

/** Resolve an existing project asset for relinking or a health check, including legacy absolute paths. */
export function projectAssetFile(root: string, path: string): string {
  const file = containedPath(root, 'assets', path);
  const real = containedPath(realpathSync(root), 'assets', realpathSync(file));
  if (!statSync(real).isFile()) throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '请选择项目内的素材文件。');
  return real;
}

/** Every existing component below the project root must be a real directory/file, no links. */
export async function assertNoLinkComponents(root: string, target: string): Promise<void> {
  const rel = relative(resolve(root), target);
  let current = resolve(root);
  for (const segment of rel.split(sep)) {
    current = join(current, segment);
    let info;
    try {
      info = await lstat(current);
    } catch {
      return; // the rest does not exist yet
    }
    if (info.isSymbolicLink()) {
      throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '路径不安全：项目目录中存在符号链接');
    }
  }
}

/** Create `root/dir` (posix relative) safely and return its absolute path. */
export async function ensureProjectDir(root: string, dir: string): Promise<string> {
  const absolute = resolve(root, dir);
  await assertNoLinkComponents(root, absolute);
  await mkdir(absolute, { recursive: true });
  await assertNoLinkComponents(root, absolute);
  return absolute;
}

/** SHA-256 + size of a file, read back from disk. */
export async function hashFile(path: string): Promise<{ hashSha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { hashSha256: hash.digest('hex'), bytes };
}

/** The first `length` bytes of a file. */
export async function readHead(path: string, length: number): Promise<Uint8Array> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead);
  } finally {
    await handle.close();
  }
}

/** A regular, non-link file and its size (null when it does not exist). */
export async function regularFileSize(path: string): Promise<number | null> {
  let info;
  try {
    info = await lstat(path);
  } catch {
    return null;
  }
  if (info.isSymbolicLink()) {
    throw ingestError(ASSET_ERROR_CODES.ASSET_PATH_UNSAFE, '不支持导入符号链接或快捷方式');
  }
  if (!info.isFile()) {
    throw ingestError(ASSET_ERROR_CODES.ASSET_IMPORT_FAILED, '所选路径不是文件');
  }
  return info.size;
}

/** Remove a file, ignoring "already gone". */
export async function removeQuietly(path: string): Promise<void> {
  await rm(path, { force: true });
}

/** A new staging target path. */
export function newStagingName(stagingDir: string): string {
  return join(stagingDir, `${randomUUID()}.part`);
}

/** A new object file name (posix, project-relative) for an extension. */
export function newObjectPath(extension: string): string {
  return `${ASSET_OBJECTS_DIR}/${randomUUID()}${extension ? `.${extension}` : ''}`;
}

/** Size of an existing file (stat follows nothing special: callers already contained it). */
export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

/** All files under a project directory (posix, project-relative). */
export async function listProjectFiles(root: string, dir: string): Promise<string[]> {
  const base = resolve(root, dir);
  try {
    const entries = await readdir(base, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => `${dir}/${e.name}`);
  } catch {
    return [];
  }
}

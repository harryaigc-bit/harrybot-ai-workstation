import { randomUUID } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import {
  DRAFT_PAGE_BYTES,
  MAX_DRAFT_MANIFEST_BYTES,
  draftHash,
  isUuid,
  type DraftPageScope,
  scopeKey,
} from './draft-page-types';
import {
  MAX_DRAFT_RESOURCE_BYTES,
  assertResource,
  type DraftResource,
} from './draft-resource-types';

export function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
export async function assertDirectory(filename: string, allowMissing = false): Promise<void> {
  const root = parse(filename).root;
  let current = root;
  for (const part of filename.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    try {
      const stat = await lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('UNSAFE_DRAFT_DIRECTORY');
    } catch (error) {
      if (!allowMissing || !isMissing(error)) throw error;
    }
  }
}
export async function plainStat(filename: string): Promise<Stats> {
  const stat = await lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
    throw new Error('UNSAFE_DRAFT_FILE');
  return stat;
}
export async function readBounded(filename: string, limit: number): Promise<Uint8Array> {
  const expected = await plainStat(filename);
  if (expected.size > limit) throw new Error('DRAFT_FILE_BUDGET');
  const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat();
    if (
      opened.ino !== expected.ino ||
      opened.dev !== expected.dev ||
      opened.size !== expected.size ||
      opened.nlink !== 1 ||
      !opened.isFile()
    )
      throw new Error('DRAFT_FILE_CHANGED');
    const bytes = new Uint8Array(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!result.bytesRead) throw new Error('DRAFT_FILE_TRUNCATED');
      offset += result.bytesRead;
    }
    const finished = await handle.stat();
    if (finished.size !== opened.size || finished.nlink !== 1)
      throw new Error('DRAFT_FILE_CHANGED');
    return bytes;
  } finally {
    await handle.close();
  }
}
export async function syncDirectory(directory: string): Promise<void> {
  // Node on Windows cannot fsync directory handles. File fsync + atomic rename
  // provides process-crash safety; power-loss guarantees depend on the platform.
  if (process.platform === 'win32') return;
  const handle = await open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Dedicated draft root, supplied by trusted Main code; never a renderer path. */
export class DraftPageFiles {
  readonly root: string;
  readonly pages: string;
  readonly staging: string;
  readonly resources: string;
  private readonly owner: string;

  constructor(root: string, scope: DraftPageScope) {
    if (!isAbsolute(root)) throw new Error('DRAFT_ROOT_MUST_BE_ABSOLUTE');
    this.root = resolve(root);
    this.pages = join(this.root, 'pages');
    this.staging = join(this.root, 'staging');
    this.resources = join(this.root, 'resources');
    this.owner = `world-map-draft-pages-v1:${scopeKey(scope)}`;
  }
  async initialize(): Promise<void> {
    await assertDirectory(this.root, true);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await assertDirectory(this.root);
    const actual = await realpath(this.root);
    if (
      process.platform === 'win32'
        ? actual.toLowerCase() !== this.root.toLowerCase()
        : actual !== this.root
    )
      throw new Error('DRAFT_ROOT_ALIAS');
    try {
      await plainStat(join(this.root, 'owner'));
    } catch (error) {
      if (!isMissing(error)) throw error;
      if ((await readdir(this.root)).length)
        throw new Error('UNOWNED_DRAFT_ROOT', { cause: error });
      const handle = await open(join(this.root, 'owner'), 'wx', 0o600);
      try {
        await handle.writeFile(this.owner);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await syncDirectory(this.root);
    }
    await this.assertOwner();
    for (const directory of [this.pages, this.staging, this.resources]) {
      await assertDirectory(directory, true);
      await mkdir(directory, { recursive: true, mode: 0o700 });
    }
    await this.assertSafe();
  }
  async assertSafe(): Promise<void> {
    await assertDirectory(this.pages);
    await assertDirectory(this.staging);
    await assertDirectory(this.resources);
    await this.assertOwner();
    const names = await readdir(this.root);
    if (
      names.some(
        (name) =>
          ![
            'owner',
            'head.json',
            'pages',
            'staging',
            'resources',
            'journal.json',
            'resource-pins.json',
          ].includes(name),
      )
    )
      throw new Error('UNKNOWN_DRAFT_ROOT_ENTRY');
  }
  private async assertOwner(): Promise<void> {
    const bytes = await readBounded(join(this.root, 'owner'), 512);
    if (Buffer.from(bytes).toString('utf8') !== this.owner)
      throw new Error('DRAFT_ROOT_SCOPE_MISMATCH');
  }
  async usedBytes(): Promise<number> {
    await this.assertSafe();
    let total = 0;
    for (const directory of [this.root, this.pages, this.staging, this.resources]) {
      for (const name of await readdir(directory)) {
        if (directory === this.root && ['pages', 'staging', 'resources'].includes(name)) continue;
        if (
          (directory === this.pages || directory === this.resources) &&
          !/^[a-f0-9]{64}$/.test(name)
        )
          throw new Error('INVALID_DRAFT_PAGE_FILENAME');
        if (directory === this.staging && !isUuid(name)) throw new Error('INVALID_DRAFT_STAGING');
        total += (await plainStat(join(directory, name))).size;
      }
    }
    return total;
  }
  async stage(bytes: Uint8Array | string): Promise<string> {
    await this.assertSafe();
    const filename = join(this.staging, randomUUID());
    const handle = await open(filename, 'wx', 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return filename;
  }
  async publish(staged: string, target: string, beforeRename?: () => void): Promise<void> {
    await this.assertSafe();
    await plainStat(staged);
    if (
      dirname(staged) !== this.staging ||
      !(
        dirname(target) === this.pages ||
        dirname(target) === this.resources ||
        ['head.json', 'journal.json', 'resource-pins.json'].some(
          (name) => target === join(this.root, name),
        )
      )
    )
      throw new Error('INVALID_DRAFT_PUBLICATION');
    beforeRename?.();
    await rename(staged, target);
    await syncDirectory(dirname(target));
  }
  async readPage(hash: string): Promise<Uint8Array> {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('INVALID_PAGE_HASH');
    const bytes = await readBounded(join(this.pages, hash), DRAFT_PAGE_BYTES);
    if (bytes.byteLength !== DRAFT_PAGE_BYTES) throw new Error('PAGE_SIZE');
    if (draftHash(bytes) !== hash) throw new Error('PAGE_HASH_MISMATCH');
    return bytes;
  }
  async readHead(): Promise<string | null> {
    return this.readRecord('head.json');
  }
  async readRecord(
    name: 'head.json' | 'journal.json' | 'resource-pins.json',
  ): Promise<string | null> {
    try {
      return Buffer.from(
        await readBounded(join(this.root, name), MAX_DRAFT_MANIFEST_BYTES),
      ).toString('utf8');
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  async readResource(descriptor: DraftResource): Promise<Uint8Array> {
    assertResource(descriptor);
    const bytes = await readBounded(
      join(this.resources, descriptor.hash),
      MAX_DRAFT_RESOURCE_BYTES,
    );
    if (bytes.byteLength !== descriptor.byteLength) {
      throw new Error('RESOURCE_SIZE_MISMATCH');
    }
    if (draftHash(bytes) !== descriptor.hash) {
      throw new Error('RESOURCE_HASH_MISMATCH');
    }
    return bytes;
  }
  async discardHead(beforeDelete: () => void): Promise<void> {
    await this.assertSafe();
    await plainStat(join(this.root, 'head.json'));
    beforeDelete();
    await unlink(join(this.root, 'head.json'));
    await syncDirectory(this.root);
  }
  async collectPages(
    retained: ReadonlySet<string>,
    beforeDelete: () => void,
    afterDelete: () => void,
    directory = this.pages,
  ): Promise<number> {
    await this.assertSafe();
    if (directory !== this.pages && directory !== this.resources) {
      throw new Error('INVALID_DRAFT_COLLECTION');
    }
    const names = await readdir(directory);
    // Validate the entire directory before deleting any candidate. Only this
    // dedicated temporary root is eligible; saved resources are never scanned.
    for (const name of names) {
      if (!/^[a-f0-9]{64}$/.test(name)) throw new Error('INVALID_DRAFT_PAGE_FILENAME');
      await plainStat(join(directory, name));
    }
    let removed = 0;
    for (const name of names) {
      if (retained.has(name)) continue;
      beforeDelete();
      await unlink(join(directory, name));
      removed++;
      afterDelete();
    }
    await syncDirectory(directory);
    return removed;
  }
  async cleanStaging(beforeDelete?: () => void): Promise<number> {
    await this.assertSafe();
    const names = await readdir(this.staging);
    for (const name of names) {
      if (!isUuid(name)) throw new Error('INVALID_DRAFT_STAGING');
      await plainStat(join(this.staging, name));
    }
    for (const name of names) {
      beforeDelete?.();
      await unlink(join(this.staging, name));
    }
    await syncDirectory(this.staging);
    return names.length;
  }
}

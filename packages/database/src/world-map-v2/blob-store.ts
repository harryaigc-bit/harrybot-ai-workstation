import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  assertHash,
  hashBytes,
  MAX_CHUNK_BYTES,
  MAX_STORAGE_BYTES,
  type ChunkReference,
  type StorageOptions,
} from './contracts';

/** Main supplies the root. No renderer-provided path is accepted by this class. */
export class BlobStore {
  readonly root: string;
  private readonly blobs: string;
  private readonly staging: string;
  private readonly diskBudget: number;

  constructor(
    root: string,
    private readonly owner: string,
    private readonly options: StorageOptions = {},
  ) {
    if (!path.isAbsolute(root)) throw new Error('ROOT_MUST_BE_ABSOLUTE');
    this.root = path.resolve(root);
    this.assertAncestors(this.root, true);
    fs.mkdirSync(this.root, { recursive: true });
    this.assertAncestors(this.root);
    const realRoot = fs.realpathSync(this.root);
    if (
      process.platform === 'win32'
        ? realRoot.toLowerCase() !== this.root.toLowerCase()
        : realRoot !== this.root
    )
      throw new Error('ROOT_ALIAS');
    assertHash(owner);
    const ownerFile = path.join(this.root, 'owner');
    if (!fs.existsSync(ownerFile)) {
      try {
        const descriptor = fs.openSync(ownerFile, 'wx', 0o600);
        try {
          fs.writeFileSync(descriptor, owner);
          fs.fsyncSync(descriptor);
        } finally {
          fs.closeSync(descriptor);
        }
        this.syncDirectory(this.root);
      } catch (error) {
        if ((error as { code?: string }).code !== 'EEXIST') throw error;
      }
    }
    this.assertOwner();
    this.blobs = path.join(this.root, 'blobs');
    this.staging = path.join(this.root, 'staging');
    for (const directory of [this.blobs, this.staging]) {
      this.assertAncestors(directory, true);
      fs.mkdirSync(directory, { recursive: true });
    }
    this.diskBudget = options.maxDiskBytes ?? MAX_STORAGE_BYTES;
    if (
      !Number.isSafeInteger(this.diskBudget) ||
      this.diskBudget < 1 ||
      this.diskBudget > MAX_STORAGE_BYTES
    ) {
      throw new Error('INVALID_DISK_BUDGET');
    }
  }

  assertSafe(): void {
    this.assertAncestors(this.blobs);
    this.assertAncestors(this.staging);
    this.assertOwner();
  }

  publish(bytes: Uint8Array): ChunkReference {
    this.assertSafe();
    if (!bytes.byteLength || bytes.byteLength > MAX_CHUNK_BYTES) throw new Error('CHUNK_BUDGET');
    const reference = { hash: hashBytes(bytes), size: bytes.byteLength };
    const target = this.blobPath(reference.hash);
    if (fs.existsSync(target)) {
      this.read(reference);
      return reference;
    }
    if (this.usedBytes() + bytes.byteLength > this.diskBudget) throw new Error('DISK_BUDGET');
    const temporary = path.join(this.staging, randomUUID());
    this.options.fault?.('staging');
    const descriptor = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(descriptor, bytes);
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    this.options.fault?.('staged');
    this.assertSafe();
    this.options.fault?.('publication');
    // Exclusive hard-link publication cannot overwrite existing immutable bytes.
    try {
      fs.linkSync(temporary, target);
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error;
    }
    this.options.fault?.('linked');
    fs.unlinkSync(temporary);
    this.read(reference);
    this.syncDirectory(this.blobs);
    this.options.fault?.('published');
    return reference;
  }

  read(reference: ChunkReference): Buffer {
    this.assertSafe();
    const filename = this.blobPath(reference.hash);
    const stat = fs.lstatSync(filename);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size !== reference.size ||
      reference.size <= 0 ||
      reference.size > MAX_CHUNK_BYTES
    )
      throw new Error('BLOB_SIZE_OR_LINK');
    const descriptor = fs.openSync(
      filename,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
    );
    let bytes: Buffer;
    try {
      const opened = fs.fstatSync(descriptor);
      if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size)
        throw new Error('BLOB_CHANGED');
      bytes = Buffer.alloc(reference.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read = fs.readSync(descriptor, bytes, offset, bytes.length - offset, offset);
        if (!read) throw new Error('BLOB_TRUNCATED');
        offset += read;
      }
    } finally {
      fs.closeSync(descriptor);
    }
    if (hashBytes(bytes) !== reference.hash) throw new Error('BLOB_HASH_MISMATCH');
    return bytes;
  }

  collect(reachable: ReadonlySet<string>): { removedBlobs: number; removedStaging: number } {
    this.assertSafe();
    let removedBlobs = 0;
    const removedStaging = this.cleanStaging();
    for (const name of fs.readdirSync(this.blobs)) {
      assertHash(name);
      const filename = this.blobPath(name);
      this.assertPlainFile(filename);
      if (!reachable.has(name)) {
        fs.unlinkSync(filename);
        removedBlobs++;
      }
    }
    return { removedBlobs, removedStaging };
  }

  /** A crash between link publication and staging unlink leaves two names for one
   * inode. Unlink staging first so retained published blobs again have nlink=1. */
  cleanStaging(): number {
    this.assertSafe();
    let removed = 0;
    for (const name of fs.readdirSync(this.staging)) {
      if (!/^[0-9a-f-]{36}$/i.test(name)) throw new Error('INVALID_STAGING_ENTRY');
      const filename = path.join(this.staging, name);
      const stat = fs.lstatSync(filename);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('UNSAFE_FILESYSTEM_OBJECT');
      fs.unlinkSync(filename);
      removed++;
    }
    return removed;
  }

  private usedBytes(): number {
    let size = 0;
    for (const directory of [this.blobs, this.staging]) {
      for (const name of fs.readdirSync(directory)) {
        const filename = path.join(directory, name);
        this.assertPlainFile(filename);
        size += fs.lstatSync(filename).size;
      }
    }
    return size;
  }
  private blobPath(hash: string): string {
    assertHash(hash);
    return path.join(this.blobs, hash);
  }
  private assertOwner(): void {
    const filename = path.join(this.root, 'owner');
    this.assertPlainFile(filename);
    if (fs.statSync(filename).size !== 64 || fs.readFileSync(filename, 'utf8') !== this.owner) {
      throw new Error('STORAGE_ROOT_DATABASE_MISMATCH');
    }
  }
  private assertPlainFile(filename: string): void {
    const stat = fs.lstatSync(filename);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1)
      throw new Error('UNSAFE_FILESYSTEM_OBJECT');
  }
  private assertAncestors(filename: string, allowMissing = false): void {
    const parsed = path.parse(filename);
    let current = parsed.root;
    for (const part of filename.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      if (allowMissing && !fs.existsSync(current)) continue;
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('UNSAFE_STORAGE_ROOT');
    }
  }
  private syncDirectory(directory: string): void {
    // Windows does not expose directory fsync through Node. File bytes are fsynced;
    // process-crash safety is tested, abrupt power-loss durability is platform-specific.
    if (process.platform === 'win32') return;
    const descriptor = fs.openSync(directory, 'r');
    try {
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
  }
}

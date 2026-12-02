import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { WorldMapSaveAck, WorldMapStorageAuthority } from '@hairuibo/shared-types';
import type { RevisionStore } from './revision-store';
import { hashBytes } from './contracts';
import { importNativePackage } from './native-package';
import {
  inspectNativePackage,
  NATIVE_PACKAGE_LIMITS,
  packageCancelled,
  type NativePackageOptions,
} from './package-validation';
export interface GlobalTemplateRecord {
  readonly id: string;
  readonly hash: string;
  readonly name: string;
  readonly byteLength: number;
  readonly historyOmitted: boolean;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME = /^(?:[0-9a-f]{64}\.wmv2|[0-9a-f-]{36}\.json|[0-9a-f-]{36}\.tmp)$/;
const LIBRARY_BUDGET = 128 * 1024 * 1024;

/** Main-owned root only. Packages and per-template metadata are immutable files. */
export class GlobalTemplateLibrary {
  readonly root: string;
  constructor(root: string) {
    if (!path.isAbsolute(root)) throw new Error('TEMPLATE_ROOT_MUST_BE_ABSOLUTE');
    this.root = path.resolve(root);
    this.safeRoot(true);
    fs.mkdirSync(this.root, { recursive: true });
    this.safeRoot();
    this.recoverPublishedLinks();
  }
  /** Earlier versions published with a hard link, then removed the temporary name. */
  private recoverPublishedLinks(): void {
    const names = fs.readdirSync(this.root);
    if (names.length > 4096) throw new Error('TEMPLATE_ENTRY_BUDGET');
    const published = new Set<string>();
    const temporary = new Map<string, string>();
    for (const name of names) {
      if (!NAME.test(name)) continue;
      const file = path.join(this.root, name);
      let stat;
      try {
        stat = fs.lstatSync(file, { bigint: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (!stat.isFile() || stat.nlink !== 2n || stat.ino === 0n) continue;
      const id = String(stat.dev) + ':' + String(stat.ino);
      if (name.endsWith('.tmp')) temporary.set(id, file);
      else published.add(id);
    }
    for (const [id, file] of temporary) {
      if (!published.has(id)) continue;
      try {
        const stat = fs.lstatSync(file, { bigint: true });
        if (stat.nlink === 2n && String(stat.dev) + ':' + String(stat.ino) === id)
          fs.unlinkSync(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  }
  add(name: string, bytes: Uint8Array, options: NativePackageOptions = {}): GlobalTemplateRecord {
    packageCancelled(options);
    this.safeRoot();
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 128 ||
      [...name].some((character) => character.charCodeAt(0) < 32)
    )
      throw new Error('INVALID_TEMPLATE_NAME');
    if (!(bytes instanceof Uint8Array) || bytes.length > NATIVE_PACKAGE_LIMITS.compressedBytes)
      throw new Error('TEMPLATE_PACKAGE_BUDGET');
    const source = new Uint8Array(bytes),
      parsed = inspectNativePackage(source, options);
    packageCancelled(options);
    const record: GlobalTemplateRecord = {
      id: randomUUID(),
      hash: hashBytes(source),
      name,
      byteLength: source.length,
      historyOmitted: parsed.historyOmitted,
    };
    this.publish(`${record.hash}.wmv2`, source);
    packageCancelled(options);
    this.publish(`${record.id}.json`, Buffer.from(JSON.stringify(record)));
    return record;
  }
  list(): GlobalTemplateRecord[] {
    this.safeRoot();
    const names = fs.readdirSync(this.root);
    if (names.length > 4096) throw new Error('TEMPLATE_ENTRY_BUDGET');
    return names
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        if (!UUID.test(name.slice(0, -5))) throw new Error('UNSAFE_TEMPLATE_ENTRY');
        return this.metadata(name.slice(0, -5));
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  read(id: string): Uint8Array {
    const record = this.metadata(id),
      bytes = this.readFile(`${record.hash}.wmv2`, NATIVE_PACKAGE_LIMITS.compressedBytes);
    if (bytes.length !== record.byteLength || hashBytes(bytes) !== record.hash)
      throw new Error('TEMPLATE_PACKAGE_HASH_OR_SIZE');
    return new Uint8Array(bytes);
  }
  instantiate(
    id: string,
    db: Database,
    store: RevisionStore,
    authority: WorldMapStorageAuthority,
    options: NativePackageOptions = {},
  ): WorldMapSaveAck[] {
    packageCancelled(options);
    return importNativePackage(db, store, authority, this.read(id), options);
  }
  private metadata(id: string): GlobalTemplateRecord {
    if (!UUID.test(id)) throw new Error('INVALID_TEMPLATE_ID');
    const raw: unknown = JSON.parse(this.readFile(`${id}.json`, 2048).toString('utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new Error('INVALID_TEMPLATE_METADATA');
    const value = raw as Record<string, unknown>;
    if (
      value['id'] !== id ||
      typeof value['hash'] !== 'string' ||
      !/^[0-9a-f]{64}$/.test(value['hash']) ||
      typeof value['name'] !== 'string' ||
      !value['name'].trim() ||
      value['name'].length > 128 ||
      [...value['name']].some((character) => character.charCodeAt(0) < 32) ||
      typeof value['byteLength'] !== 'number' ||
      !Number.isSafeInteger(value['byteLength']) ||
      value['byteLength'] < 1 ||
      value['byteLength'] > NATIVE_PACKAGE_LIMITS.compressedBytes ||
      typeof value['historyOmitted'] !== 'boolean'
    )
      throw new Error('INVALID_TEMPLATE_METADATA');
    return {
      id,
      hash: value['hash'],
      name: value['name'],
      byteLength: value['byteLength'],
      historyOmitted: value['historyOmitted'],
    };
  }
  private publish(name: string, bytes: Uint8Array): void {
    this.safeRoot();
    if (!NAME.test(name)) throw new Error('UNSAFE_TEMPLATE_NAME');
    const target = path.join(this.root, name);
    if (fs.existsSync(target)) {
      if (!this.readFile(name, NATIVE_PACKAGE_LIMITS.compressedBytes).equals(Buffer.from(bytes)))
        throw new Error('IMMUTABLE_TEMPLATE_CONFLICT');
      return;
    }
    let used = 0;
    const names = fs.readdirSync(this.root);
    if (names.length >= 4096) throw new Error('TEMPLATE_ENTRY_BUDGET');
    for (const entry of names) {
      if (!NAME.test(entry)) throw new Error('UNSAFE_TEMPLATE_ENTRY');
      used += this.plain(path.join(this.root, entry)).size;
    }
    if (used + bytes.length > LIBRARY_BUDGET) throw new Error('TEMPLATE_DISK_BUDGET');
    const temporary = path.join(this.root, `${randomUUID()}.tmp`),
      descriptor = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(descriptor, bytes);
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    try {
      this.safeRoot();
      // The target is content-addressed or a fresh UUID. Concurrent publishers of
      // the same name must produce identical verified bytes.
      if (!fs.existsSync(target)) fs.renameSync(temporary, target);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
    if (!this.readFile(name, NATIVE_PACKAGE_LIMITS.compressedBytes).equals(Buffer.from(bytes)))
      throw new Error('TEMPLATE_PUBLICATION_MISMATCH');
    if (process.platform !== 'win32') {
      const directory = fs.openSync(this.root, 'r');
      try {
        fs.fsyncSync(directory);
      } finally {
        fs.closeSync(directory);
      }
    }
  }
  private readFile(name: string, maximum: number): Buffer {
    this.safeRoot();
    if (!NAME.test(name)) throw new Error('UNSAFE_TEMPLATE_NAME');
    const filename = path.join(this.root, name),
      stat = this.plain(filename);
    if (stat.size < 1 || stat.size > maximum) throw new Error('TEMPLATE_FILE_BUDGET');
    const descriptor = fs.openSync(
      filename,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
    );
    try {
      const opened = fs.fstatSync(descriptor);
      if (
        !opened.isFile() ||
        opened.nlink !== 1 ||
        opened.dev !== stat.dev ||
        opened.ino !== stat.ino ||
        opened.size !== stat.size
      )
        throw new Error('TEMPLATE_FILE_CHANGED');
      const bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read = fs.readSync(descriptor, bytes, offset, bytes.length - offset, offset);
        if (!read) throw new Error('TEMPLATE_FILE_TRUNCATED');
        offset += read;
      }
      return bytes;
    } finally {
      fs.closeSync(descriptor);
    }
  }
  private plain(filename: string): fs.Stats {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
      throw new Error('UNSAFE_TEMPLATE_FILE');
    return stat;
  }
  private safeRoot(allowMissing = false): void {
    let current = path.parse(this.root).root;
    for (const component of this.root.slice(current.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, component);
      if (allowMissing && !fs.existsSync(current)) continue;
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('UNSAFE_TEMPLATE_ROOT');
    }
    if (!allowMissing) {
      const real = fs.realpathSync(this.root);
      if (
        process.platform === 'win32'
          ? real.toLowerCase() !== this.root.toLowerCase()
          : real !== this.root
      )
        throw new Error('UNSAFE_TEMPLATE_ROOT_ALIAS');
    }
  }
}

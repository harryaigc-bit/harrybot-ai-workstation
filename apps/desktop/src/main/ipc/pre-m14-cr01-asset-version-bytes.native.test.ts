/**
 * Pre-M14 CR-01 — exact AssetVersion byte retrieval through the PRODUCTION Main IPC handler and
 * the secure Preload bridge (native)
 *
 * Only Electron is faked (ipcMain registry, one trusted window sender, contextBridge and an
 * ipcRenderer.invoke that routes to the registered handlers with structured cloning, like
 * Electron). Behind the handler everything is production code: the real project lifecycle
 * handlers and shared ProjectSession (real session ids, open / close / switch / read-only), real
 * SQLite project databases migrated by the production runner, the real AssetImportService
 * (verified copies into the project), the real AssetService (recycle / purge) and real files.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ exposed: {} as Record<string, any> }));
vi.mock('electron', async () => {
  const { electronMock, harness } = await import('./native-harness');
  return {
    ...electronMock,
    contextBridge: {
      exposeInMainWorld: (name: string, api: unknown): void => {
        bridge.exposed[name] = api;
      },
    },
    // Electron semantics: arguments and results cross by structured clone, a rejection becomes
    // "Error invoking remote method '<channel>': <error>"
    ipcRenderer: {
      invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
        const handler = harness.handlers.get(channel);
        if (handler === undefined) throw new Error(`No handler registered for '${channel}'`);
        try {
          return structuredClone(
            await handler({ sender: harness.sender }, ...structuredClone(args)),
          );
        } catch (error) {
          throw new Error(`Error invoking remote method '${channel}': ${String(error)}`, {
            cause: error,
          });
        }
      },
      send: vi.fn(),
      on: vi.fn(),
      once: vi.fn(),
      removeListener: vi.fn(),
    },
  };
});

import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  AssetImportService,
  AssetService,
  AssetVersionReadBudget,
  ASSET_VERSION_BYTES_LIMITS,
} from '@hairuibo/asset-core';
import { NODE_ASSET_CONTENT_FILE_SYSTEM, type AssetContentFileSystem } from '@hairuibo/database';
import { ASSET_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  ASSET_VERSION_BYTES_CHANNELS as CH,
  ASSET_VERSION_BYTES_WRITE_CHANNELS,
  PROJECT_CHANNELS,
  decodeIpcError,
} from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from './project-handlers';
import { registerAssetVersionBytesHandlers } from './asset-version-bytes-handlers';
import { defaultProjectScopedDeps } from './project-scoped-ipc';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import {
  call,
  callAs,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

const MiB = 1024 * 1024;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const E = ASSET_ERROR_CODES;

/** Minimal valid PNG (signature + IHDR) padded with deterministic bytes to `size`. */
function pngOfSize(size: number, seed: number): Buffer {
  const bytes = Buffer.alloc(size, seed & 0xff);
  Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  ]).copy(bytes);
  bytes.writeUInt32BE(8, 16);
  bytes.writeUInt32BE(8, 20);
  return bytes;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function waitFor(condition: () => boolean, what: string): Promise<void> {
  const until = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > until)
      throw new Error(`timed out waiting for ${what}`, { cause: new Error('condition not met') });
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe('Pre-M14 CR-01 exact AssetVersion bytes → production IPC + Preload (native)', () => {
  const base = newBase('cr01-bytes');
  const budget = new AssetVersionReadBudget();
  const control = {
    openCalls: 0,
    waiting: 0,
    maxInFlightReads: 0,
    beforeOpen: null as null | ((path: string) => Promise<void> | void),
    /** Called before the n-th read (1-based) of a handle; may block */
    beforeRead: null as null | ((n: number) => Promise<void> | void),
    completedReads: 0,
    openedHandles: 0,
    closedHandles: 0,
  };
  const racingFs: AssetContentFileSystem = {
    ...NODE_ASSET_CONTENT_FILE_SYSTEM,
    open: async (path) => {
      control.openCalls += 1;
      control.maxInFlightReads = Math.max(control.maxInFlightReads, budget.inFlight.reads);
      const hook = control.beforeOpen;
      if (hook !== null) {
        control.waiting += 1;
        try {
          await hook(path);
        } finally {
          control.waiting -= 1;
        }
      }
      const inner = await NODE_ASSET_CONTENT_FILE_SYSTEM.open!(path);
      control.openedHandles += 1;
      let n = 0;
      return {
        stat: () => inner.stat(),
        read: async (target, offset, length, position) => {
          n += 1;
          if (control.beforeRead !== null) await control.beforeRead(n);
          const bytes = await inner.read(target, offset, length, position);
          control.completedReads += 1;
          return bytes;
        },
        close: async () => {
          control.closedHandles += 1;
          await inner.close();
        },
      };
    },
  };

  let dispose: () => void;
  let P: string; // the project under test
  let Q: string; // another real project
  let Proot: string;
  let extDir: string;
  let counter = 0;

  const db = () => getSharedProjectSession().getDb();
  const read = (assetId: string, assetVersionId: string, projectId: string = P): Promise<any> =>
    call(CH.READ, { projectId, assetId, assetVersionId });
  const importer = (): AssetImportService => new AssetImportService(db(), { projectRoot: Proot });
  const unique = (label: string, size = 64): Buffer => {
    counter += 1;
    const bytes = Buffer.alloc(size, counter & 0xff);
    bytes.write(`${label}-${counter}-${randomUUID()}`);
    return bytes;
  };

  async function importTxt(label: string, bytes: Buffer = unique(label)) {
    const file = join(extDir, `${label}-${++counter}.txt`);
    writeFileSync(file, bytes);
    const out = await importer().importFile(P, file);
    if (out.status !== 'IMPORTED') throw new Error(`import ${label}: ${out.status}`);
    return {
      assetId: out.assetId,
      versionId: out.storedFile.versionId,
      storagePath: out.storedFile.storagePath,
      bytes,
    };
  }
  async function replaceTxt(assetId: string, label: string, bytes: Buffer = unique(label)) {
    const file = join(extDir, `${label}-${++counter}.txt`);
    writeFileSync(file, bytes);
    const out = await importer().replaceFromFile(P, assetId, file);
    if (out.status !== 'REPLACED') throw new Error(`replace ${label}: ${out.status}`);
    return {
      versionId: out.storedFile.versionId,
      previousVersionId: out.previousVersionId,
      storagePath: out.storedFile.storagePath,
      bytes,
    };
  }
  const abs = (storagePath: string): string => join(Proot, storagePath);
  const setStoragePath = (versionId: string, path: string): void => {
    db().prepare('UPDATE t_asset_version SET storage_path = ? WHERE id = ?').run(path, versionId);
  };

  beforeAll(async () => {
    const paths = usePaths(base);
    extDir = join(base, 'external');
    mkdirSync(extDir, { recursive: true });
    registerProjectHandlers();
    dispose = registerAssetVersionBytesHandlers(defaultProjectScopedDeps(), {
      budget,
      fileSystem: racingFs,
      sessionCheckIntervalMs: 5,
    });
    ({ projectId: Q } = await createProject(paths.parent, '乙', 'MOVIE'));
    ({ projectId: P, root: Proot } = await createProject(paths.parent, '甲', 'MOVIE'));
    expect(getActiveProjectRef()).toMatchObject({ projectId: P, readOnly: false });
    // a foreign project's rows inside THIS database (what a clone / import could leave behind)
    db()
      .prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', '/f')`)
      .run('foreign-proj', 'foreign');
  });

  afterAll(async () => {
    control.beforeOpen = null;
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    dispose();
    expectNoLeaks(base);
    // best effort: the repository's .tmp/ is ignored, and Windows may still hold project files
    try {
      rmSync(base, { recursive: true, force: true });
    } catch {
      /* leftover files under .tmp are harmless */
    }
  });

  // ---------------------------------------------------------------------------------------
  describe('contract', () => {
    it('is a read-only channel with fixed server-side limits', () => {
      expect(CH.READ).toBe('hairuibo:asset:version-bytes-read');
      expect(ASSET_VERSION_BYTES_WRITE_CHANNELS).toEqual([]);
      expect(ASSET_VERSION_BYTES_LIMITS).toEqual({
        maxFileBytes: 64 * MiB,
        maxConcurrentReads: 2,
        maxInFlightBytes: 128 * MiB,
      });
      expect(Object.isFrozen(ASSET_VERSION_BYTES_LIMITS)).toBe(true);
    });

    it('returns assetId, assetVersionId, mimeType, sizeBytes, hashSha256 and Uint8Array bytes', async () => {
      const a = await importTxt('contract');
      const result = await read(a.assetId, a.versionId);
      expect(Object.keys(result).sort()).toEqual(
        ['assetId', 'assetVersionId', 'bytes', 'hashSha256', 'mimeType', 'sizeBytes'].sort(),
      );
      expect(result).toMatchObject({
        assetId: a.assetId,
        assetVersionId: a.versionId,
        mimeType: 'text/plain',
        sizeBytes: a.bytes.byteLength,
        hashSha256: sha256(a.bytes),
      });
      expect(result.bytes).toBeInstanceOf(Uint8Array);
      expect(Buffer.from(result.bytes).equals(a.bytes)).toBe(true);
      // the bytes own their ArrayBuffer: structured cloning cannot carry pooled memory along
      expect(result.bytes.byteOffset).toBe(0);
      expect(result.bytes.buffer.byteLength).toBe(a.bytes.byteLength);
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('request validation and IPC security', () => {
    it('refuses arbitrary paths, URLs, SQL, offsets and client limits before any file is opened', async () => {
      const a = await importTxt('schema');
      const good = { projectId: P, assetId: a.assetId, assetVersionId: a.versionId };
      const before = control.openCalls;
      const extras: Array<Record<string, unknown>> = [
        { storagePath: 'objects/x.txt' },
        { path: 'C:\\Windows\\win.ini' },
        { filePath: '/etc/passwd' },
        { url: 'file:///C:/secret.txt' },
        { uri: 'https://example.com/a.bin' },
        { sql: 'SELECT * FROM t_asset' },
        { offset: 1 },
        { length: 10 },
        { start: 0, end: 10 },
        { maxBytes: 1_000_000_000 },
        { limit: 999 },
        { concurrency: 99 },
        { includeCurrent: true },
      ];
      for (const extra of extras) {
        const error = await fail(CH.READ, call(CH.READ, { ...good, ...extra }));
        expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
      }
      // malformed identifiers (path-like, URL-like, SQL-like, oversized, wrong type)
      for (const bad of [
        '../../etc/passwd',
        'C:\\x',
        'file:///x',
        'http://x/y',
        "x'; DROP TABLE t_asset;--",
        'a/b',
        '',
        'x'.repeat(65),
        42,
        null,
        {},
      ]) {
        for (const field of ['assetId', 'assetVersionId'] as const) {
          const error = await fail(CH.READ, call(CH.READ, { ...good, [field]: bad }));
          expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
        }
      }
      // missing fields and non-object requests
      for (const request of [
        { projectId: P, assetId: a.assetId },
        { projectId: P, assetVersionId: a.versionId },
        { assetId: a.assetId, assetVersionId: a.versionId },
        {},
        undefined,
        null,
        'string',
        [good],
      ]) {
        const error = await fail(CH.READ, call(CH.READ, request));
        expect([PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, 'IPC_REQUEST_INVALID']).toContain(
          error.code,
        );
      }
      expect(control.openCalls).toBe(before);
    });

    it('refuses a sender that is not an application window', async () => {
      const a = await importTxt('sender');
      const before = control.openCalls;
      const error = await fail(
        CH.READ,
        callAs(harness.untrusted, CH.READ, {
          projectId: P,
          assetId: a.assetId,
          assetVersionId: a.versionId,
        }),
      );
      expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID);
      expect(control.openCalls).toBe(before);
    });

    it('requires the request to name the open project (other real project, foreign id)', async () => {
      const a = await importTxt('mismatch');
      for (const projectId of [Q, 'foreign-proj', randomUUID()]) {
        const error = await fail(CH.READ, read(a.assetId, a.versionId, projectId));
        expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
      }
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('exact-version and history reads', () => {
    it('returns the current version, then the historical one after the asset is replaced', async () => {
      const v1 = await importTxt('hist');
      const v2 = await replaceTxt(v1.assetId, 'hist-v2');
      const v3 = await replaceTxt(v1.assetId, 'hist-v3');
      expect(v2.previousVersionId).toBe(v1.versionId);
      expect(v3.previousVersionId).toBe(v2.versionId);
      const asset = new AssetService(db()).get(P, v1.assetId);
      expect(asset.currentVersionId).toBe(v3.versionId);

      for (const v of [v1, v2, v3]) {
        const result = await read(v1.assetId, v.versionId);
        expect(result.assetVersionId).toBe(v.versionId);
        expect(Buffer.from(result.bytes).equals(v.bytes)).toBe(true);
        expect(result.hashSha256).toBe(sha256(v.bytes));
      }
      // the explicitly requested HISTORICAL version is returned, never the current one
      const historical = await read(v1.assetId, v1.versionId);
      expect(Buffer.from(historical.bytes).equals(v3.bytes)).toBe(false);
    });

    it('keeps exact reads correct after restoreVersion swaps current and previous', async () => {
      const v1 = await importTxt('swap');
      const v2 = await replaceTxt(v1.assetId, 'swap-v2');
      new AssetService(db()).restoreVersion(P, v1.assetId);
      expect(new AssetService(db()).get(P, v1.assetId).currentVersionId).toBe(v1.versionId);
      expect(Buffer.from((await read(v1.assetId, v2.versionId)).bytes).equals(v2.bytes)).toBe(true);
      expect(Buffer.from((await read(v1.assetId, v1.versionId)).bytes).equals(v1.bytes)).toBe(true);
    });

    it('never substitutes the current version for an unavailable one; unavailable answers are identical', async () => {
      const v1 = await importTxt('nosub');
      const v2 = await replaceTxt(v1.assetId, 'nosub-v2');
      const other = await importTxt('nosub-other');
      // the old version row is gone (cleanup) while the asset lives
      db().prepare('DELETE FROM t_asset_version WHERE id = ?').run(v1.versionId);
      const gone = await fail(CH.READ, read(v1.assetId, v1.versionId));
      expect(gone.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
      // an id that never existed
      const unknown = await fail(CH.READ, read(v1.assetId, randomUUID()));
      // a version that belongs to ANOTHER asset of the same project
      const wrongOwner = await fail(CH.READ, read(v1.assetId, other.versionId));
      expect(unknown).toEqual(gone);
      expect(wrongOwner).toEqual(gone);
      // the current version is still readable by its own id
      expect(Buffer.from((await read(v1.assetId, v2.versionId)).bytes).equals(v2.bytes)).toBe(true);
    });

    it('does not reveal other projects: foreign-project and unknown assets answer identically', async () => {
      const foreignFile = join(extDir, `foreign-${++counter}.txt`);
      writeFileSync(foreignFile, unique('foreign'));
      const foreign = await importer().importFile('foreign-proj', foreignFile);
      if (foreign.status !== 'IMPORTED') throw new Error('foreign import failed');
      const mine = await importTxt('mine');
      const foreignAsset = await fail(CH.READ, read(foreign.assetId, foreign.storedFile.versionId));
      const unknownAsset = await fail(CH.READ, read(randomUUID(), randomUUID()));
      expect(foreignAsset.code).toBe(E.ASSET_NOT_FOUND);
      expect(foreignAsset).toEqual(unknownAsset);
      // naming my asset with a foreign asset's version is just "not available"
      const crossVersion = await fail(CH.READ, read(mine.assetId, foreign.storedFile.versionId));
      expect(crossVersion.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
      // naming the foreign project itself is a project mismatch
      const named = await fail(
        CH.READ,
        read(foreign.assetId, foreign.storedFile.versionId, 'foreign-proj'),
      );
      expect(named.code).toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('asset lifecycle', () => {
    it('refuses recycled assets, serves them again once restored, and refuses purged ones', async () => {
      const v1 = await importTxt('life');
      const v2 = await replaceTxt(v1.assetId, 'life-v2');
      const service = new AssetService(db());
      service.recycle(P, v1.assetId);
      const recycled = await fail(CH.READ, read(v1.assetId, v2.versionId));
      expect(recycled.code).toBe(E.ASSET_INVALID_STATE);
      service.restoreFromRecycle(P, v1.assetId);
      expect(Buffer.from((await read(v1.assetId, v1.versionId)).bytes).equals(v1.bytes)).toBe(true);

      service.recycle(P, v1.assetId);
      service.purge(P, v1.assetId);
      for (const versionId of [v1.versionId, v2.versionId]) {
        const purged = await fail(CH.READ, read(v1.assetId, versionId));
        expect(purged.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
      }
    });

    it('refuses a force-deleted asset', async () => {
      const a = await importTxt('force');
      new AssetService(db()).forceDelete(P, a.assetId, 'test');
      const error = await fail(CH.READ, read(a.assetId, a.versionId));
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
    });

    it('serves a read-only project and writes nothing', async () => {
      const a = await importTxt('readonly');
      const snapshot = (): string =>
        JSON.stringify([
          db().prepare('SELECT * FROM t_asset ORDER BY id').all(),
          db().prepare('SELECT * FROM t_asset_version ORDER BY id').all(),
          statSync(abs(a.storagePath)).mtimeMs,
          sha256(readFileSync(abs(a.storagePath))),
        ]);
      const before = snapshot();
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
      try {
        expect(getActiveProjectRef()).toMatchObject({ projectId: P, readOnly: true });
        const result = await read(a.assetId, a.versionId);
        expect(Buffer.from(result.bytes).equals(a.bytes)).toBe(true);
        expect(snapshot()).toBe(before);
      } finally {
        await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
      }
      expect(getActiveProjectRef()).toMatchObject({ projectId: P, readOnly: false });
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('content integrity', () => {
    it('detects same-size corruption (hash), truncation, growth and a missing file', async () => {
      const a = await importTxt('integrity', unique('integrity', 256));
      const file = abs(a.storagePath);
      const original = readFileSync(file);

      const flipped = Buffer.from(original);
      flipped[100] = ~flipped.readUInt8(100) & 0xff;
      writeFileSync(file, flipped);
      expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(E.ASSET_HASH_MISMATCH);

      truncateSync(file, original.byteLength - 1);
      expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(E.ASSET_FILE_CORRUPT);

      writeFileSync(file, original);
      appendFileSync(file, Buffer.from([1]));
      expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(E.ASSET_FILE_CORRUPT);

      writeFileSync(file, original);
      renameSync(file, `${file}.away`);
      expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(E.ASSET_FILE_MISSING);
      renameSync(`${file}.away`, file);

      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(original)).toBe(true);
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    });

    it('detects a wrong hash on the version record', async () => {
      const a = await importTxt('badrecord');
      db()
        .prepare('UPDATE t_asset_version SET hash_sha256 = ? WHERE id = ?')
        .run('0'.repeat(64), a.versionId);
      expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(E.ASSET_HASH_MISMATCH);
      db()
        .prepare('UPDATE t_asset_version SET hash_sha256 = ? WHERE id = ?')
        .run(sha256(a.bytes), a.versionId);
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
    });

    it('detects a file replaced between the check and the read (replacement window)', async () => {
      const a = await importTxt('toctou', unique('toctou', 128));
      const file = abs(a.storagePath);
      const forged = Buffer.from(a.bytes);
      forged[5] = forged.readUInt8(5) ^ 0x55; // same size, different content
      const swap = join(extDir, `swap-${++counter}.bin`);
      writeFileSync(swap, forged);
      control.beforeOpen = (path) => {
        control.beforeOpen = null;
        expect(path).toBe(file);
        renameSync(swap, file); // atomically replaces the validated file
      };
      const error = await fail(CH.READ, read(a.assetId, a.versionId));
      expect([E.ASSET_FILE_CORRUPT, E.ASSET_HASH_MISMATCH]).toContain(error.code);
      // restore and confirm normal service
      writeFileSync(file, a.bytes);
      control.beforeOpen = null;
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    });

    it('enforces 64 MiB: exactly the limit is served, one byte more is refused unread', async () => {
      const atLimit = pngOfSize(64 * MiB, 7);
      const file = join(extDir, `limit-${++counter}.png`);
      writeFileSync(file, atLimit);
      const imported = await importer().importFile(P, file);
      if (imported.status !== 'IMPORTED') throw new Error('limit import failed');
      const result = await read(imported.assetId, imported.storedFile.versionId);
      expect(result.sizeBytes).toBe(64 * MiB);
      expect(result.hashSha256).toBe(sha256(atLimit));
      expect(result.mimeType).toBe('image/png');
      expect(Buffer.compare(Buffer.from(result.bytes), atLimit)).toBe(0);

      const over = pngOfSize(64 * MiB + 1, 9);
      const overFile = join(extDir, `over-${++counter}.png`);
      writeFileSync(overFile, over);
      const overImported = await importer().importFile(P, overFile);
      if (overImported.status !== 'IMPORTED') throw new Error('oversize import failed');
      const before = control.openCalls;
      const error = await fail(
        CH.READ,
        read(overImported.assetId, overImported.storedFile.versionId),
      );
      expect(error.code).toBe(E.ASSET_FILE_TOO_LARGE);
      expect(control.openCalls).toBe(before); // refused from the record, the file is never opened
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('filesystem containment', () => {
    it('rejects traversal, absolute, UNC, file:// and network storage paths', async () => {
      const a = await importTxt('contain');
      const outside = join(base, 'outside.txt');
      writeFileSync(outside, a.bytes);
      const before = control.openCalls;
      for (const path of [
        '../outside.txt',
        '..\\outside.txt',
        'objects/../../outside.txt',
        outside,
        '\\\\server\\share\\x.txt',
        '//server/share/x.txt',
        'file:///C:/outside.txt',
        'https://example.com/a.txt',
        'data:text/plain;base64,AAAA',
        '',
        'a\0b',
      ]) {
        setStoragePath(a.versionId, path);
        const error = await fail(CH.READ, read(a.assetId, a.versionId));
        expect([E.ASSET_PATH_UNSAFE, E.ASSET_FILE_MISSING]).toContain(error.code);
        expect(error.code).not.toBe(undefined);
      }
      setStoragePath(a.versionId, a.storagePath);
      expect(control.openCalls).toBe(before);
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
    });

    it('rejects a storage path that goes through a symbolic link / junction out of the project', async () => {
      const a = await importTxt('junction');
      const outsideDir = join(base, `outside-dir-${++counter}`);
      mkdirSync(outsideDir, { recursive: true });
      writeFileSync(join(outsideDir, 'file.txt'), a.bytes);
      const link = join(Proot, `linked-${counter}`);
      symlinkSync(outsideDir, link, 'junction');
      setStoragePath(a.versionId, `linked-${counter}/file.txt`);
      const before = control.openCalls;
      const error = await fail(CH.READ, read(a.assetId, a.versionId));
      expect(error.code).toBe(E.ASSET_PATH_UNSAFE);
      expect(control.openCalls).toBe(before);
      setStoragePath(a.versionId, a.storagePath);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('server-controlled concurrency and budget', () => {
    it('allows two concurrent reads, refuses the third, and recovers the budget', async () => {
      const assets = [];
      for (let i = 0; i < 4; i++)
        assets.push(await importTxt(`conc${i}`, unique(`conc${i}`, 1024)));
      const gate = deferred();
      control.maxInFlightReads = 0;
      control.beforeOpen = () => gate.promise;
      const first = read(assets[0]!.assetId, assets[0]!.versionId);
      const second = read(assets[1]!.assetId, assets[1]!.versionId);
      await waitFor(() => control.waiting === 2, 'two reads in flight');
      expect(budget.inFlight).toEqual({ reads: 2, bytes: 2048 });

      const third = await fail(CH.READ, read(assets[2]!.assetId, assets[2]!.versionId));
      expect(third.code).toBe(E.ASSET_VERSION_BYTES_BUSY);
      expect(budget.inFlight.reads).toBe(2);

      gate.resolve();
      const done = await Promise.all([first, second]);
      expect(Buffer.from(done[0].bytes).equals(assets[0]!.bytes)).toBe(true);
      expect(Buffer.from(done[1].bytes).equals(assets[1]!.bytes)).toBe(true);
      expect(control.maxInFlightReads).toBeLessThanOrEqual(2);
      control.beforeOpen = null;
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });

      // budget recovered: the previously refused asset now reads, and so do two more at once
      const [r3, r4] = await Promise.all([
        read(assets[2]!.assetId, assets[2]!.versionId),
        read(assets[3]!.assetId, assets[3]!.versionId),
      ]);
      expect(Buffer.from(r3.bytes).equals(assets[2]!.bytes)).toBe(true);
      expect(Buffer.from(r4.bytes).equals(assets[3]!.bytes)).toBe(true);
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    });

    it('releases the budget when a read fails', async () => {
      const a = await importTxt('release', unique('release', 128));
      const file = abs(a.storagePath);
      const original = readFileSync(file);
      writeFileSync(file, Buffer.alloc(128, 1));
      for (let i = 0; i < 6; i++) {
        expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(
          E.ASSET_HASH_MISMATCH,
        );
        expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      }
      writeFileSync(file, original);
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('project session lifecycle', () => {
    it('refuses when no project is open', async () => {
      const a = await importTxt('noproject');
      await call(PROJECT_CHANNELS.CLOSE);
      try {
        const error = await fail(CH.READ, read(a.assetId, a.versionId));
        expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN);
      } finally {
        await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      }
    });

    it('discards a pending read when the project is closed', async () => {
      const a = await importTxt('close-pending');
      const gate = deferred();
      control.beforeOpen = () => gate.promise;
      const pending = read(a.assetId, a.versionId).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      await waitFor(() => control.waiting === 1, 'the read to be in flight');
      await call(PROJECT_CHANNELS.CLOSE);
      gate.resolve();
      const outcome = await pending;
      control.beforeOpen = null;
      expect('value' in outcome).toBe(false);
      const decoded = decodeIpcError(
        new Error(`Error invoking remote method '${CH.READ}': ${String((outcome as any).error)}`),
      );
      expect(decoded.code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    });

    it('discards a pending read when another project is opened (switch)', async () => {
      const a = await importTxt('switch-pending');
      const sessionBefore = getActiveProjectRef()!.sessionId;
      const gate = deferred();
      control.beforeOpen = () => gate.promise;
      const pending = fail(CH.READ, read(a.assetId, a.versionId));
      await waitFor(() => control.waiting === 1, 'the read to be in flight');
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
      expect(getActiveProjectRef()!.projectId).toBe(Q);
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      control.beforeOpen = null;
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      expect(getActiveProjectRef()!.sessionId).not.toBe(sessionBefore);
    });

    it('discards a result when the same project was closed and reopened (new session)', async () => {
      const a = await importTxt('reopen-pending');
      const gate = deferred();
      control.beforeOpen = () => gate.promise;
      const pending = fail(CH.READ, read(a.assetId, a.versionId));
      await waitFor(() => control.waiting === 1, 'the read to be in flight');
      await call(PROJECT_CHANNELS.CLOSE);
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      control.beforeOpen = null;
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      // the new session reads normally
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
    });

    it('a stale session also wins over a failing read (nothing about the project leaks)', async () => {
      const a = await importTxt('stale-fail');
      const file = abs(a.storagePath);
      const original = readFileSync(file);
      writeFileSync(file, Buffer.alloc(original.byteLength, 3)); // would be HASH_MISMATCH
      const gate = deferred();
      control.beforeOpen = () => gate.promise;
      const pending = fail(CH.READ, read(a.assetId, a.versionId));
      await waitFor(() => control.waiting === 1, 'the read to be in flight');
      await call(PROJECT_CHANNELS.CLOSE);
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      control.beforeOpen = null;
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      writeFileSync(file, original);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('session binding — each guard on its own', () => {
    const reregister = (sessionCheckIntervalMs: number): void => {
      dispose();
      dispose = registerAssetVersionBytesHandlers(defaultProjectScopedDeps(), {
        budget,
        fileSystem: racingFs,
        sessionCheckIntervalMs,
      });
    };
    const NEVER = 3_600_000;
    let bigAsset: Awaited<ReturnType<typeof importTxt>>;

    /** Starts a 4-chunk read that blocks before its 2nd chunk. */
    async function startBlockedRead(a = bigAsset) {
      const gate = deferred();
      control.completedReads = 0;
      control.beforeRead = async (n) => {
        if (n === 2) await gate.promise;
      };
      const pending = fail(CH.READ, read(a.assetId, a.versionId));
      await waitFor(() => control.completedReads === 1, 'the first chunk to be read');
      return { gate, pending };
    }

    beforeAll(async () => {
      bigAsset = await importTxt('layers', unique('layers', 3 * MiB + 17));
    });
    afterAll(() => {
      control.beforeRead = null;
      reregister(5);
    });

    it('project close hook: aborts the remaining chunks at once (watchdog disabled)', async () => {
      reregister(NEVER);
      const { gate, pending } = await startBlockedRead();
      await call(PROJECT_CHANNELS.CLOSE);
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      expect(control.completedReads).toBe(2); // the blocked chunk, then the abort: nothing more
      control.beforeRead = null;
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    });

    it('session watchdog: aborts the remaining chunks when the session ends WITHOUT a close notification', async () => {
      reregister(5);
      const { gate, pending } = await startBlockedRead();
      await getSharedProjectSession().close(); // invalidates the session; no close hook runs
      await new Promise((r) => setTimeout(r, 60)); // several watchdog ticks
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      expect(control.completedReads).toBe(2);
      control.beforeRead = null;
      expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    });

    it('final session check: a read that finished anyway is discarded (no hook, no watchdog)', async () => {
      reregister(NEVER);
      const { gate, pending } = await startBlockedRead();
      await getSharedProjectSession().close();
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      expect(control.completedReads).toBe(5); // all 4 chunks + the end probe were read: only the final check stopped it
      control.beforeRead = null;
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    });

    it('a stale session wins over a read failure (no hook, no watchdog)', async () => {
      reregister(NEVER);
      const broken = await importTxt('layers-broken', unique('layers-broken', 2 * MiB + 5));
      const file = abs(broken.storagePath);
      const original = readFileSync(file);
      const flipped = Buffer.from(original);
      flipped[1000] = ~flipped.readUInt8(1000) & 0xff;
      writeFileSync(file, flipped); // HASH_MISMATCH if the session were still current
      const { gate, pending } = await startBlockedRead(broken);
      await getSharedProjectSession().close();
      gate.resolve();
      expect((await pending).code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      control.beforeRead = null;
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
      writeFileSync(file, original);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('final authorization revalidation (changes while a read is pending)', () => {
    const assetService = (): AssetService => new AssetService(db());
    const BIG = 3 * MiB + 9; // 4 chunks + the end probe = 5 reads

    /** Starts a read that blocks before its 2nd chunk, so the database can change mid-read. */
    async function startPending(a: { assetId: string; versionId: string }) {
      const gate = deferred();
      control.completedReads = 0;
      const handles = { opened: control.openedHandles, closed: control.closedHandles };
      control.beforeRead = async (n) => {
        if (n === 2) await gate.promise;
      };
      const pending = read(a.assetId, a.versionId).then(
        (value) => ({ value }),
        async (error: unknown) => ({ error: await fail(CH.READ, Promise.reject(error)) }),
      );
      await waitFor(() => control.completedReads === 1, 'the first chunk to be read');
      const finish = async () => {
        gate.resolve();
        const outcome = await pending;
        control.beforeRead = null;
        expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
        expect(control.openedHandles - handles.opened).toBe(1);
        expect(control.closedHandles - handles.closed).toBe(1);
        return outcome;
      };
      return { finish };
    }
    /** The read itself was valid and complete; only the final validation can have rejected it. */
    async function rejectedByFinalValidation(
      a: { assetId: string; versionId: string },
      change: () => void,
    ) {
      const { finish } = await startPending(a);
      let changeError: unknown;
      try {
        change();
      } catch (error) {
        changeError = error; // still release the pending read before reporting
      }
      const outcome = await finish();
      if (changeError !== undefined) throw changeError;
      expect(control.completedReads).toBe(5);
      if ('value' in outcome)
        throw new Error('bytes were delivered although authorization was lost');
      return outcome.error;
    }

    it('an unrelated change while pending does not disturb a valid read of a historical version', async () => {
      const v1 = await importTxt('final-ok', unique('final-ok', BIG));
      await replaceTxt(v1.assetId, 'final-ok-v2');
      const { finish } = await startPending(v1);
      db()
        .prepare('UPDATE t_asset SET name = ? WHERE id = ?')
        .run('renamed-while-reading', v1.assetId);
      const outcome = await finish();
      if (!('value' in outcome)) throw new Error('valid read was rejected');
      expect(Buffer.from(outcome.value.bytes).equals(v1.bytes)).toBe(true);
      expect(outcome.value.assetVersionId).toBe(v1.versionId);
    });

    it('asset recycled while pending: no bytes, lifecycle error', async () => {
      const a = await importTxt('final-recycle', unique('final-recycle', BIG));
      const error = await rejectedByFinalValidation(a, () => assetService().recycle(P, a.assetId));
      expect(error.code).toBe(E.ASSET_INVALID_STATE);
    });

    it('asset recycled and purged while pending: no bytes', async () => {
      const a = await importTxt('final-purge', unique('final-purge', BIG));
      const error = await rejectedByFinalValidation(a, () => {
        assetService().recycle(P, a.assetId);
        assetService().purge(P, a.assetId);
      });
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
    });

    it('asset force-deleted while pending: no bytes', async () => {
      const a = await importTxt('final-force', unique('final-force', BIG));
      const error = await rejectedByFinalValidation(a, () =>
        assetService().forceDelete(P, a.assetId, 'test'),
      );
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
    });

    it('asset no longer in the project while pending: not found, without the other project identity', async () => {
      const a = await importTxt('final-moved', unique('final-moved', BIG));
      const error = await rejectedByFinalValidation(a, () =>
        db()
          .prepare('UPDATE t_asset SET project_id = ? WHERE id = ?')
          .run('foreign-proj', a.assetId),
      );
      db().prepare('UPDATE t_asset SET project_id = ? WHERE id = ?').run(P, a.assetId);
      expect(error.code).toBe(E.ASSET_NOT_FOUND);
      expect(JSON.stringify(error)).not.toContain('foreign-proj');
    });

    it('version row removed while pending: no bytes and no fallback to the current version', async () => {
      const a = await importTxt('final-vdel', unique('final-vdel', BIG));
      const v2 = await replaceTxt(a.assetId, 'final-vdel-v2'); // a current version exists: must NOT be substituted
      const error = await rejectedByFinalValidation(a, () =>
        db().prepare('DELETE FROM t_asset_version WHERE id = ?').run(a.versionId),
      );
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
      expect(Buffer.from((await read(a.assetId, v2.versionId)).bytes).equals(v2.bytes)).toBe(true);
    });

    it('version ownership changed while pending: no bytes', async () => {
      const a = await importTxt('final-owner', unique('final-owner', BIG));
      const other = await importTxt('final-owner-other');
      const error = await rejectedByFinalValidation(a, () =>
        db()
          .prepare('UPDATE t_asset_version SET asset_id = ?, version_number = 99 WHERE id = ?')
          .run(other.assetId, a.versionId),
      );
      db()
        .prepare('UPDATE t_asset_version SET asset_id = ?, version_number = 1 WHERE id = ?')
        .run(a.assetId, a.versionId);
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
    });

    it.each([
      ['hash_sha256', 'f'.repeat(64)],
      ['size_bytes', 12345],
      ['storage_path', 'objects/not-the-same-file.bin'],
      ['mime_type', 'application/x-changed'],
    ])('version content identity (%s) changed while pending: no bytes', async (column, value) => {
      const a = await importTxt(`final-ident-${column}`, unique('final-ident', BIG));
      const original = db()
        .prepare('SELECT * FROM t_asset_version WHERE id = ?')
        .get(a.versionId) as Record<string, unknown>;
      const error = await rejectedByFinalValidation(a, () =>
        db()
          .prepare(`UPDATE t_asset_version SET ${column} = ? WHERE id = ?`)
          .run(value, a.versionId),
      );
      db()
        .prepare(`UPDATE t_asset_version SET ${column} = ? WHERE id = ?`)
        .run(original[column], a.versionId);
      expect(error.code).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
    });

    it('session invalidated together with a lifecycle change: SESSION_EXPIRED takes precedence', async () => {
      const a = await importTxt('final-both', unique('final-both', BIG));
      const { finish } = await startPending(a);
      assetService().recycle(P, a.assetId);
      await getSharedProjectSession().close(); // session ends (no close hook); the DB handle is closed too
      const outcome = await finish();
      if ('value' in outcome) throw new Error('bytes were delivered after the session ended');
      expect(outcome.error.code).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    });

    it('read-only project: a pending read of an authorized historical version still succeeds', async () => {
      const v1 = await importTxt('final-ro', unique('final-ro', BIG));
      await replaceTxt(v1.assetId, 'final-ro-v2');
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
      try {
        expect(getActiveProjectRef()).toMatchObject({ readOnly: true });
        const { finish } = await startPending(v1);
        const outcome = await finish();
        if (!('value' in outcome)) throw new Error('read-only read was rejected');
        expect(Buffer.from(outcome.value.bytes).equals(v1.bytes)).toBe(true);
      } finally {
        await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
      }
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('secure Preload bridge', () => {
    it('exposes only the typed method (no raw ipcRenderer, no path-taking reader) and returns real bytes', async () => {
      await import('../../preload/index');
      const api = bridge.exposed['hairuiboAPI'];
      expect(api).toBeDefined();
      expect(typeof api.readAssetVersionBytes).toBe('function');
      for (const forbidden of [
        'ipcRenderer',
        'invoke',
        'send',
        'on',
        'readFile',
        'readAssetFile',
      ]) {
        expect(api[forbidden]).toBeUndefined();
      }

      const v1 = await importTxt('bridge');
      const v2 = await replaceTxt(v1.assetId, 'bridge-v2');
      const result = await api.readAssetVersionBytes({
        projectId: P,
        assetId: v1.assetId,
        assetVersionId: v1.versionId,
      });
      expect(result).toMatchObject({
        assetId: v1.assetId,
        assetVersionId: v1.versionId,
        sizeBytes: v1.bytes.byteLength,
        hashSha256: sha256(v1.bytes),
      });
      expect(result.bytes).toBeInstanceOf(Uint8Array);
      expect(Buffer.from(result.bytes).equals(v1.bytes)).toBe(true);
      const current = await api.readAssetVersionBytes({
        projectId: P,
        assetId: v1.assetId,
        assetVersionId: v2.versionId,
      });
      expect(Buffer.from(current.bytes).equals(v2.bytes)).toBe(true);
    });

    it('delivers structured, path-free rejections through the bridge', async () => {
      const api = bridge.exposed['hairuiboAPI'];
      const a = await importTxt('bridge-errors');
      const attempts: Array<[Record<string, unknown>, string]> = [
        [
          { projectId: P, assetId: a.assetId, assetVersionId: a.versionId, path: 'C:\\x' },
          PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
        ],
        [
          { projectId: Q, assetId: a.assetId, assetVersionId: a.versionId },
          PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
        ],
        [
          { projectId: P, assetId: a.assetId, assetVersionId: randomUUID() },
          E.ASSET_VERSION_NOT_AVAILABLE,
        ],
      ];
      for (const [request, code] of attempts) {
        const decoded = await fail(CH.READ, api.readAssetVersionBytes(request));
        expect(decoded.code).toBe(code);
        expect(decoded.message).toMatch(/[一-鿿]/);
      }
    });
  });
});

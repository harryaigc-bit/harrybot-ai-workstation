/**
 * AssetVersionContentService + AssetVersionReadBudget — Pre-M14 CR-01 (native)
 *
 * A file-backed project database migrated by the production runner (real SQLite), real files
 * and the real StoragePathAssetContentReader; the content reader is replaced only where a test
 * needs to observe or hold a read (budget / limit logic).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DATABASE_SCOPES,
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ASSET_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  ASSET_VERSION_BYTES_LIMITS,
  AssetVersionContentService,
  AssetVersionReadBudget,
  type AssetVersionContentReader,
} from './asset-version-content-service';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';

const TMP = resolve('../../.tmp/cr01/service-native');
const E = ASSET_ERROR_CODES;
const MiB = 1024 * 1024;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HairuiboError) return error.code;
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('AssetVersionReadBudget', () => {
  it('has the approved initial server-side limits', () => {
    expect(ASSET_VERSION_BYTES_LIMITS).toEqual({
      maxFileBytes: 64 * MiB,
      maxConcurrentReads: 2,
      maxInFlightBytes: 128 * MiB,
    });
  });

  it('admits two concurrent reads and refuses the third; release restores capacity', () => {
    const budget = new AssetVersionReadBudget();
    const a = budget.tryAcquire(10)!;
    const b = budget.tryAcquire(10)!;
    expect(budget.tryAcquire(10)).toBeNull();
    expect(budget.inFlight).toEqual({ reads: 2, bytes: 20 });
    a();
    expect(budget.tryAcquire(10)).not.toBeNull();
    b();
  });

  it('refuses a read that would exceed the in-flight byte budget', () => {
    const budget = new AssetVersionReadBudget({ maxConcurrentReads: 8, maxInFlightBytes: 100 });
    const a = budget.tryAcquire(60)!;
    expect(budget.tryAcquire(41)).toBeNull();
    const b = budget.tryAcquire(40)!;
    expect(budget.inFlight).toEqual({ reads: 2, bytes: 100 });
    a();
    expect(budget.tryAcquire(60)).not.toBeNull();
    b();
  });

  it('release is idempotent (a double release cannot inflate capacity)', () => {
    const budget = new AssetVersionReadBudget({ maxConcurrentReads: 1, maxInFlightBytes: 100 });
    const a = budget.tryAcquire(10)!;
    a();
    a();
    expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
    const b = budget.tryAcquire(10)!;
    expect(budget.tryAcquire(10)).toBeNull();
    b();
  });

  it('the production limits can never be exceeded by file size alone: 2 x 64 MiB = 128 MiB exactly', () => {
    const budget = new AssetVersionReadBudget();
    const a = budget.tryAcquire(64 * MiB)!;
    const b = budget.tryAcquire(64 * MiB)!;
    expect(budget.inFlight.bytes).toBe(ASSET_VERSION_BYTES_LIMITS.maxInFlightBytes);
    expect(budget.tryAcquire(1)).toBeNull();
    a();
    b();
  });
});

describe('AssetVersionContentService (real SQLite + real files)', () => {
  const root = join(TMP, 'project');
  let client: DatabaseClient;
  let assets: AssetRepository;
  let versions: AssetVersionRepository;
  let counter = 0;

  beforeAll(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(root, 'objects'), { recursive: true });
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    expect(
      new MigrationRunner().run(client.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT))
        .errors,
    ).toEqual([]);
    client
      .getDb()
      .exec(
        `INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P', 'FILM', '/p'), ('p2', 'Q', 'FILM', '/q')`,
      );
    assets = new AssetRepository(client.getDb());
    versions = new AssetVersionRepository(client.getDb());
  });
  afterAll(() => {
    client.dispose();
    rmSync(TMP, { recursive: true, force: true });
  });

  /** An ACTIVE asset with version 1 whose file really exists under the project root */
  function makeAsset(
    projectId: string,
    bytes: Buffer,
    options: { lifecycleState?: string; recordedSize?: number; recordedHash?: string } = {},
  ) {
    counter += 1;
    const storagePath = `objects/s${counter}.bin`;
    writeFileSync(join(root, storagePath), bytes);
    const asset = assets.create({
      projectId,
      type: 'OTHER',
      name: `a${counter}`,
      mimeType: 'application/octet-stream',
      storagePath,
      sizeBytes: bytes.byteLength,
      hashSha256: sha256(bytes),
    });
    const version = versions.create({
      assetId: asset.id,
      versionNumber: 1,
      storagePath,
      hashSha256: options.recordedHash ?? sha256(bytes),
      sizeBytes: options.recordedSize ?? bytes.byteLength,
      mimeType: 'application/octet-stream',
      createdByOperation: 'IMPORT',
    });
    assets.update(asset.id, {
      currentVersionId: version.id,
      lifecycleState: options.lifecycleState ?? 'ACTIVE',
    });
    return { asset, version, storagePath, bytes };
  }
  const service = (
    options: Partial<ConstructorParameters<typeof AssetVersionContentService>[1]> = {},
  ) => new AssetVersionContentService(client.getDb(), { projectRoot: root, ...options });

  it('returns exactly the requested version with verified size and hash', async () => {
    const f = makeAsset('p1', Buffer.from('hello exact version'));
    const result = await service().readExactVersion({
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    });
    expect(result).toMatchObject({
      assetId: f.asset.id,
      assetVersionId: f.version.id,
      mimeType: 'application/octet-stream',
      sizeBytes: f.bytes.byteLength,
      hashSha256: sha256(f.bytes),
    });
    expect(Buffer.from(result.bytes).equals(f.bytes)).toBe(true);
  });

  it('does not use the asset row (current pointer, size, hash) as the content record', async () => {
    const f = makeAsset('p1', Buffer.from('version one'));
    // an unrelated "current" content on the asset row: reading version 1 must ignore it
    assets.update(f.asset.id, { sizeBytes: 3, hashSha256: 'deadbeef' });
    const result = await service().readExactVersion({
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    });
    expect(Buffer.from(result.bytes).equals(f.bytes)).toBe(true);
  });

  it('answers not-found / not-available without distinguishing foreign projects', async () => {
    const mine = makeAsset('p1', Buffer.from('mine'));
    const foreign = makeAsset('p2', Buffer.from('foreign'));
    const s = service();
    expect(
      await code(
        s.readExactVersion({
          projectId: 'p1',
          assetId: foreign.asset.id,
          assetVersionId: foreign.version.id,
        }),
      ),
    ).toBe(E.ASSET_NOT_FOUND);
    expect(
      await code(
        s.readExactVersion({
          projectId: 'p1',
          assetId: mine.asset.id,
          assetVersionId: foreign.version.id,
        }),
      ),
    ).toBe(E.ASSET_VERSION_NOT_AVAILABLE);
  });

  it('refuses an oversize record before touching the reader or the budget', async () => {
    const reads: unknown[] = [];
    const reader: AssetVersionContentReader = {
      readBounded: async (location) => {
        reads.push(location);
        return new Uint8Array();
      },
    };
    const budget = new AssetVersionReadBudget();
    const big = makeAsset('p1', Buffer.from('x'), { recordedSize: 64 * MiB + 1 });
    expect(
      await code(
        service({ contentReader: reader, budget }).readExactVersion({
          projectId: 'p1',
          assetId: big.asset.id,
          assetVersionId: big.version.id,
        }),
      ),
    ).toBe(E.ASSET_FILE_TOO_LARGE);
    expect(reads).toEqual([]);
    expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
  });

  it('holds budget during the read, refuses beyond it, and releases on success and on failure', async () => {
    const limits = { maxFileBytes: 1000, maxConcurrentReads: 8, maxInFlightBytes: 150 };
    const budget = new AssetVersionReadBudget(limits);
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const reader: AssetVersionContentReader = {
      readBounded: async (location) => {
        await held;
        return new Uint8Array(location.sizeBytes);
      },
    };
    const mk = (size: number) => {
      const bytes = Buffer.alloc(size);
      return makeAsset('p1', bytes);
    };
    const a = mk(100);
    const b = mk(100);
    const s = service({ contentReader: reader, budget, limits });
    const request = (f: ReturnType<typeof mk>) => ({
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    });
    const first = s.readExactVersion(request(a));
    expect(budget.inFlight).toEqual({ reads: 1, bytes: 100 });
    // 100 + 100 > 150: refused with BUSY, budget unchanged
    expect(await code(s.readExactVersion(request(b)))).toBe(E.ASSET_VERSION_BYTES_BUSY);
    expect(budget.inFlight).toEqual({ reads: 1, bytes: 100 });
    release();
    expect((await first).sizeBytes).toBe(100);
    expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });

    // failure path: the reader throws → budget released
    const failing = service({
      budget,
      limits,
      contentReader: {
        readBounded: async () => {
          throw new HairuiboError(E.ASSET_FILE_MISSING, '素材文件缺失或无法读取');
        },
      },
    });
    expect(await code(failing.readExactVersion(request(a)))).toBe(E.ASSET_FILE_MISSING);
    expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
  });

  it('copies a result that is a view into a larger buffer (no foreign memory in the response)', async () => {
    const f = makeAsset('p1', Buffer.from('view-case'));
    const pool = new Uint8Array(4096).fill(7);
    pool.set(f.bytes, 100);
    const reader: AssetVersionContentReader = {
      readBounded: async () => pool.subarray(100, 100 + f.bytes.byteLength),
    };
    const result = await service({ contentReader: reader }).readExactVersion({
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    });
    expect(result.bytes.buffer.byteLength).toBe(f.bytes.byteLength);
    expect(Buffer.from(result.bytes).equals(f.bytes)).toBe(true);
  });

  it('rejects a reader that returns the wrong number of bytes or content (defence in depth)', async () => {
    const f = makeAsset('p1', Buffer.from('defence'));
    const request = {
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    };
    expect(
      await code(
        service({ contentReader: { readBounded: async () => new Uint8Array(3) } }).readExactVersion(
          request,
        ),
      ),
    ).toBe(E.ASSET_FILE_CORRUPT);
    expect(
      await code(
        service({
          contentReader: { readBounded: async () => new Uint8Array(f.bytes.byteLength) },
        }).readExactVersion(request),
      ),
    ).toBe(E.ASSET_HASH_MISMATCH);
  });

  it('accepts an upper-case recorded hash', async () => {
    const f = makeAsset('p1', Buffer.from('upper'), {
      recordedHash: sha256(Buffer.from('upper')).toUpperCase(),
    });
    const result = await service().readExactVersion({
      projectId: 'p1',
      assetId: f.asset.id,
      assetVersionId: f.version.id,
    });
    expect(result.hashSha256).toBe(sha256(Buffer.from('upper')));
  });

  it('maps an aborted read to SESSION_EXPIRED and releases the budget', async () => {
    const budget = new AssetVersionReadBudget();
    const f = makeAsset('p1', Buffer.from('abort-me'));
    const controller = new AbortController();
    const reader: AssetVersionContentReader = {
      readBounded: async (_location, options) => {
        controller.abort(new Error('closed'));
        if (options?.signal?.aborted) throw options.signal.reason;
        return new Uint8Array();
      },
    };
    expect(
      await code(
        service({ contentReader: reader, budget }).readExactVersion(
          { projectId: 'p1', assetId: f.asset.id, assetVersionId: f.version.id },
          { signal: controller.signal },
        ),
      ),
    ).toBe(E.ASSET_VERSION_BYTES_SESSION_EXPIRED);
    expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
  });
  describe('final validation before delivery (database changes during the read)', () => {
    const cases: Array<[string, (ids: { assetId: string; versionId: string }) => void, string]> = [
      [
        'asset recycled',
        ({ assetId }) => void assets.update(assetId, { lifecycleState: 'RECYCLED' }),
        E.ASSET_INVALID_STATE,
      ],
      [
        'asset purged',
        ({ assetId }) =>
          void assets.update(assetId, { lifecycleState: 'PURGED', deletedAt: '2026-01-01' }),
        E.ASSET_VERSION_NOT_AVAILABLE,
      ],
      [
        'asset force-deleted',
        ({ assetId }) => void assets.update(assetId, { lifecycleState: 'FORCE_DELETED' }),
        E.ASSET_VERSION_NOT_AVAILABLE,
      ],
      [
        'version removed',
        ({ versionId }) => void versions.deleteById(versionId),
        E.ASSET_VERSION_NOT_AVAILABLE,
      ],
      [
        'version hash changed',
        ({ versionId }) =>
          void client
            .getDb()
            .prepare('UPDATE t_asset_version SET hash_sha256 = ? WHERE id = ?')
            .run('a'.repeat(64), versionId),
        E.ASSET_VERSION_NOT_AVAILABLE,
      ],
    ];

    it.each(cases)(
      '%s while reading: nothing is delivered, budget released',
      async (_n, mutate, code_) => {
        const budget = new AssetVersionReadBudget();
        const f = makeAsset('p1', Buffer.from(`final-${_n}-${Math.random()}`));
        const reader: AssetVersionContentReader = {
          readBounded: async (location) => {
            const bytes = new Uint8Array(readFileSync(join(root, location.storagePath)));
            mutate({ assetId: f.asset.id, versionId: f.version.id });
            return bytes;
          },
        };
        expect(
          await code(
            service({ contentReader: reader, budget }).readExactVersion({
              projectId: 'p1',
              assetId: f.asset.id,
              assetVersionId: f.version.id,
            }),
          ),
        ).toBe(code_);
        expect(budget.inFlight).toEqual({ reads: 0, bytes: 0 });
      },
    );
  });
});

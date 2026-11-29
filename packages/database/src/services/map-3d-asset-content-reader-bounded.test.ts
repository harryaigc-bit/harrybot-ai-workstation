/**
 * StoragePathAssetContentReader.readBounded — Pre-M14 CR-01 (real files)
 *
 * The bounded read opens ONE handle, requires it to be the file the path checks accepted,
 * reads exactly the recorded size in chunks, and re-checks afterwards. These tests inject races
 * through the file-system seam (`open` wrapper) against REAL files under <repo>/.tmp.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ASSET_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  ASSET_CONTENT_READ_CHUNK_BYTES,
  NODE_ASSET_CONTENT_FILE_SYSTEM,
  StoragePathAssetContentReader,
  type AssetContentFileSystem,
  type AssetContentReadHandle,
} from './map-3d-asset-content-reader';

const TMP = resolve('../../.tmp/cr01/reader-bounded');
const E = ASSET_ERROR_CODES;
const NODE = NODE_ASSET_CONTENT_FILE_SYSTEM;

interface Probe {
  opened: number;
  closed: number;
  reads: number;
  beforeOpen: ((path: string) => void) | null;
  afterRead: ((count: number) => void) | null;
  /** Pretend the file ends: every read after this many reads returns 0 bytes */
  endAfterReads: number | null;
}

function instrumented(probe: Probe): AssetContentFileSystem {
  return {
    ...NODE,
    open: async (path) => {
      probe.beforeOpen?.(path);
      const inner = await NODE.open!(path);
      probe.opened += 1;
      const handle: AssetContentReadHandle = {
        stat: () => inner.stat(),
        read: async (target, offset, length, position) => {
          if (probe.endAfterReads !== null && probe.reads >= probe.endAfterReads) {
            probe.reads += 1;
            return 0;
          }
          const bytes = await inner.read(target, offset, length, position);
          probe.reads += 1;
          probe.afterRead?.(probe.reads);
          return bytes;
        },
        close: async () => {
          probe.closed += 1;
          await inner.close();
        },
      };
      return handle;
    },
  };
}

const newProbe = (): Probe => ({
  opened: 0,
  closed: 0,
  reads: 0,
  beforeOpen: null,
  afterRead: null,
  endAfterReads: null,
});

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HairuiboError) {
      expect(error.message).not.toContain(TMP); // never a physical path
      return error.code;
    }
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('readBounded (real files)', () => {
  let counter = 0;
  const root = join(TMP, 'project');

  beforeAll(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(root, 'objects'), { recursive: true });
  });
  afterAll(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  function makeFile(size: number): { rel: string; abs: string; bytes: Buffer } {
    counter += 1;
    const bytes = Buffer.alloc(size);
    for (let i = 0; i < size; i++) bytes[i] = (i * 31 + counter) & 0xff;
    const rel = `objects/f${counter}.bin`;
    writeFileSync(join(root, rel), bytes);
    return { rel, abs: join(root, rel), bytes };
  }
  const reader = (probe: Probe, maxBytes = 64 * 1024 * 1024): StoragePathAssetContentReader =>
    new StoragePathAssetContentReader({
      projectRoot: root,
      maxBytes,
      fileSystem: instrumented(probe),
    });

  it('reads the exact bytes through one handle, in chunks, and closes it', async () => {
    const f = makeFile(ASSET_CONTENT_READ_CHUNK_BYTES * 2 + 12_345);
    const probe = newProbe();
    const bytes = await reader(probe).readBounded({
      assetId: 'a',
      storagePath: f.rel,
      sizeBytes: f.bytes.byteLength,
    });
    expect(Buffer.from(bytes).equals(f.bytes)).toBe(true);
    expect(bytes.byteOffset).toBe(0);
    expect(bytes.buffer.byteLength).toBe(f.bytes.byteLength); // owns its ArrayBuffer
    expect(probe.opened).toBe(1);
    expect(probe.closed).toBe(1);
    expect(probe.reads).toBeGreaterThanOrEqual(4); // 3 chunks + the past-the-end probe
  });

  it('reads an empty file', async () => {
    const f = makeFile(0);
    const bytes = await reader(newProbe()).readBounded({
      assetId: 'a',
      storagePath: f.rel,
      sizeBytes: 0,
    });
    expect(bytes.byteLength).toBe(0);
  });

  it('refuses a size that differs from the record, and a record above the limit, before opening', async () => {
    const f = makeFile(100);
    const probe = newProbe();
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 99 })),
    ).toBe(E.ASSET_FILE_CORRUPT);
    expect(
      await code(
        reader(probe, 50).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 100 }),
      ),
    ).toBe(E.ASSET_FILE_TOO_LARGE);
    expect(probe.opened).toBe(0);
  });

  it('rejects a file swapped in after the checks even when its bytes are identical (identity guard)', async () => {
    const f = makeFile(4096);
    const probe = newProbe();
    probe.beforeOpen = () => {
      copyFileSync(f.abs, `${f.abs}.copy`);
      renameSync(`${f.abs}.copy`, f.abs); // a different file (new inode) with the same bytes
    };
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 4096 })),
    ).toBe(E.ASSET_FILE_CORRUPT);
    expect(probe.closed).toBe(probe.opened);
  });

  it('rejects a handle that is not the validated file even if the path is restored before the re-check', async () => {
    const f = makeFile(4096);
    const probe = newProbe();
    probe.beforeOpen = () => {
      renameSync(f.abs, `${f.abs}.orig`);
      writeFileSync(f.abs, f.bytes); // a different file (new inode) with identical bytes
    };
    probe.afterRead = (count) => {
      if (count === 1) {
        rmSync(f.abs);
        renameSync(`${f.abs}.orig`, f.abs); // the original is back before the final path check
      }
    };
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 4096 })),
    ).toBe(E.ASSET_FILE_CORRUPT);
  });

  it('rejects a path that names a different file once the read is done', async () => {
    const f = makeFile(4096);
    const probe = newProbe();
    probe.afterRead = (count) => {
      if (count === 1) {
        renameSync(f.abs, `${f.abs}.moved`);
        writeFileSync(f.abs, f.bytes); // same bytes, new file
      }
    };
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 4096 })),
    ).toBe(E.ASSET_FILE_CORRUPT);
  });

  it('rejects a premature end of file even when the file itself is unchanged', async () => {
    const size = ASSET_CONTENT_READ_CHUNK_BYTES * 2;
    const f = makeFile(size);
    const probe = newProbe();
    probe.endAfterReads = 1;
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: size })),
    ).toBe(E.ASSET_FILE_CORRUPT);
  });

  it('rejects a file that disappears between the check and the open', async () => {
    const f = makeFile(64);
    const probe = newProbe();
    probe.beforeOpen = () => rmSync(f.abs);
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 64 })),
    ).toBe(E.ASSET_FILE_MISSING);
  });

  it('rejects a file that grows while it is being read', async () => {
    const size = ASSET_CONTENT_READ_CHUNK_BYTES * 2;
    const f = makeFile(size);
    const probe = newProbe();
    probe.afterRead = (count) => {
      if (count === 1) appendFileSync(f.abs, Buffer.from([9, 9, 9]));
    };
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: size })),
    ).toBe(E.ASSET_FILE_CORRUPT);
    expect(probe.closed).toBe(probe.opened);
  });

  it('rejects a file that shrinks while it is being read (short read)', async () => {
    const size = ASSET_CONTENT_READ_CHUNK_BYTES * 3;
    const f = makeFile(size);
    const probe = newProbe();
    probe.afterRead = (count) => {
      if (count === 1) truncateSync(f.abs, ASSET_CONTENT_READ_CHUNK_BYTES + 10);
    };
    expect(
      await code(reader(probe).readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: size })),
    ).toBe(E.ASSET_FILE_CORRUPT);
    expect(probe.closed).toBe(probe.opened);
  });

  it('aborts between chunks with the signal reason and still closes the handle', async () => {
    const size = ASSET_CONTENT_READ_CHUNK_BYTES * 4;
    const f = makeFile(size);
    const probe = newProbe();
    const controller = new AbortController();
    probe.afterRead = (count) => {
      if (count === 1) controller.abort(new Error('session ended'));
    };
    await expect(
      reader(probe).readBounded(
        { assetId: 'a', storagePath: f.rel, sizeBytes: size },
        { signal: controller.signal },
      ),
    ).rejects.toThrow('session ended');
    expect(probe.reads).toBe(1);
    expect(probe.closed).toBe(probe.opened);
  });

  it('does not open anything when already aborted', async () => {
    const f = makeFile(10);
    const probe = newProbe();
    const controller = new AbortController();
    controller.abort(new Error('already'));
    await expect(
      reader(probe).readBounded(
        { assetId: 'a', storagePath: f.rel, sizeBytes: 10 },
        { signal: controller.signal },
      ),
    ).rejects.toThrow('already');
    expect(probe.opened).toBe(0);
  });

  it('refuses a directory, traversal, absolute and URL storage paths with path-free Asset errors', async () => {
    const probe = newProbe();
    const r = reader(probe);
    const cases: Array<[string, string]> = [
      ['objects', E.ASSET_PATH_UNSAFE],
      ['../outside', E.ASSET_PATH_UNSAFE],
      [join(TMP, 'elsewhere.bin'), E.ASSET_PATH_UNSAFE],
      ['https://example.com/x', E.ASSET_PATH_UNSAFE],
      ['file:///etc/passwd', E.ASSET_PATH_UNSAFE],
      ['objects/missing.bin', E.ASSET_FILE_MISSING],
    ];
    for (const [storagePath, expected] of cases) {
      expect(await code(r.readBounded({ assetId: 'a', storagePath, sizeBytes: 1 }))).toBe(expected);
    }
    expect(probe.opened).toBe(0);
  });

  it('is unavailable (not silently synchronous) on a file system without open()', async () => {
    const f = makeFile(8);
    const minimal = new StoragePathAssetContentReader({
      projectRoot: root,
      fileSystem: { lstat: NODE.lstat, realpath: NODE.realpath, readFile: NODE.readFile },
    });
    expect(
      await code(minimal.readBounded({ assetId: 'a', storagePath: f.rel, sizeBytes: 8 })),
    ).toBe(E.ASSET_PATH_UNSAFE);
  });
});

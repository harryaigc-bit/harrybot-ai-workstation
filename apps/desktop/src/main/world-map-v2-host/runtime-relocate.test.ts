import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashBytes } from '../../../../../packages/database/src/world-map-v2/contracts';
import { verifyAndRebindOwner } from '../../../../../packages/database/src/world-map-v2/relocate-storage';
import { explain } from '../../renderer/worldmap/editor/explain';
import { describeStorageFailure, pruneInactiveDraftSessions } from './runtime';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function setupRelocatedPair() {
  const dir = makeTempDir('wmv2-relocate-');
  const filename = join(dir, 'world-map-v2.sqlite');
  const resources = join(dir, 'resources');
  mkdirSync(join(resources, 'blobs'), { recursive: true });
  writeFileSync(filename, 'sqlite-bytes');

  const token = 'a'.repeat(64);
  const oldOwner = hashBytes(JSON.stringify([token, '/old/location/world-map-v2.sqlite']));
  writeFileSync(join(resources, 'owner'), oldOwner);

  const realDb = realpathSync(filename);
  const dbForHash = process.platform === 'win32' ? realDb.toLowerCase() : realDb;
  const expectedOwner = hashBytes(JSON.stringify([token, dbForHash]));
  return { dir, filename, resources, token, oldOwner, expectedOwner };
}

function validManifestAndBlob(resources: string) {
  const chunkData = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const chunkHash = hashBytes(chunkData);
  writeFileSync(join(resources, 'blobs', chunkHash), chunkData);
  const manifest = JSON.stringify({
    version: '2.1.0',
    terrain: {
      identity: {
        projectId: '11111111-1111-4111-8111-111111111111',
        worldMapId: '22222222-2222-4222-8222-222222222222',
        documentId: '33333333-3333-4333-8333-333333333333',
      },
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    },
    byteLength: chunkData.length,
    chunks: [{ hash: chunkHash, size: chunkData.length }],
  });
  return {
    chunkHash,
    row: {
      content_hash: hashBytes(manifest),
      manifest,
    },
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('WorldMap V2 storage relocation rebind', () => {
  it('rebinds an empty relocated sibling DB + empty resource root cleanly', () => {
    const f = setupRelocatedPair();
    const ok = verifyAndRebindOwner({
      filename: f.filename,
      resources: f.resources,
      readOwnerToken: () => f.token,
      readRevisions: () => [],
    });
    expect(ok).toBe(true);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.expectedOwner);
  });

  it('rebinds a populated relocated sibling storage once all revision manifests and blobs verify', () => {
    const f = setupRelocatedPair();
    const { row } = validManifestAndBlob(f.resources);
    const ok = verifyAndRebindOwner({
      filename: f.filename,
      resources: f.resources,
      readOwnerToken: () => f.token,
      readRevisions: () => [row],
    });
    expect(ok).toBe(true);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.expectedOwner);
  });

  it('refuses an empty DB trying to take over a non-empty blobs store', () => {
    const f = setupRelocatedPair();
    validManifestAndBlob(f.resources);
    const ok = verifyAndRebindOwner({
      filename: f.filename,
      resources: f.resources,
      readOwnerToken: () => f.token,
      readRevisions: () => [],
    });
    expect(ok).toBe(false);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.oldOwner);
  });

  it('refuses when a referenced blob is missing or manifest content hash is tampered', () => {
    const f = setupRelocatedPair();
    const { row, chunkHash } = validManifestAndBlob(f.resources);

    expect(
      verifyAndRebindOwner({
        filename: f.filename,
        resources: f.resources,
        readOwnerToken: () => f.token,
        readRevisions: () => [{ ...row, content_hash: '0'.repeat(64) }],
      }),
    ).toBe(false);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.oldOwner);

    rmSync(join(f.resources, 'blobs', chunkHash));
    expect(
      verifyAndRebindOwner({
        filename: f.filename,
        resources: f.resources,
        readOwnerToken: () => f.token,
        readRevisions: () => [row],
      }),
    ).toBe(false);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.oldOwner);
  });

  it('refuses when resources root is not a sibling of the SQLite database file', () => {
    const f = setupRelocatedPair();
    const separateDir = makeTempDir('wmv2-separate-');
    const separateDb = join(separateDir, 'other.sqlite');
    writeFileSync(separateDb, 'sqlite-bytes');

    const ok = verifyAndRebindOwner({
      filename: separateDb,
      resources: f.resources,
      readOwnerToken: () => f.token,
      readRevisions: () => [],
    });
    expect(ok).toBe(false);
    expect(readFileSync(join(f.resources, 'owner'), 'utf8')).toBe(f.oldOwner);
  });

  it('formats STORAGE_ROOT_DATABASE_MISMATCH using the friendly Chinese relocation explanation', () => {
    const msg = describeStorageFailure(new Error('STORAGE_ROOT_DATABASE_MISMATCH'));
    expect(msg).toContain('位置不匹配');
    expect(msg).not.toContain('STORAGE_ROOT_DATABASE_MISMATCH');
  });

  it('prunes inactive temporary draft sessions while keeping the active epoch and maps PAGING_DIRECTORY_QUOTA clearly', async () => {
    const pagingRoot = makeTempDir('wmv2-paging-prune-');
    const keepEpoch = '44444444-4444-4444-8444-444444444444';
    const staleEpoch = '55555555-5555-4555-8555-555555555555';
    const otherProjEpoch = '66666666-6666-4666-8666-666666666666';

    const activeDir = join(
      pagingRoot,
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      keepEpoch,
    );
    const staleDir = join(
      pagingRoot,
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      staleEpoch,
    );
    const otherDir = join(
      pagingRoot,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      otherProjEpoch,
    );
    mkdirSync(join(activeDir, 'pages'), { recursive: true });
    mkdirSync(join(staleDir, 'pages'), { recursive: true });
    mkdirSync(join(otherDir, 'pages'), { recursive: true });
    writeFileSync(join(activeDir, 'pages', 'keep'), '1');
    writeFileSync(join(staleDir, 'pages', 'stale'), '2');
    writeFileSync(join(otherDir, 'pages', 'other'), '3');

    const pruned = await pruneInactiveDraftSessions(pagingRoot, keepEpoch);
    expect(pruned).toBe(2);
    expect(readFileSync(join(activeDir, 'pages', 'keep'), 'utf8')).toBe('1');
    expect(() => readFileSync(join(staleDir, 'pages', 'stale'), 'utf8')).toThrow();
    expect(() => readFileSync(join(otherDir, 'pages', 'other'), 'utf8')).toThrow();
    expect(explain(new Error('PAGING_DIRECTORY_QUOTA'))).toBe(
      '临时编辑空间已满（最多同时保留 8 份未保存的临时草稿）。',
    );
  });
});

import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorldMapSaveRequest, WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { authority, fixture, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import { hashBytes, MAX_SNAPSHOT_BYTES } from './contracts';

const fixtures: ReturnType<typeof fixture>[] = [];
const setup = () => {
  const f = fixture();
  fixtures.push(f);
  return f;
};
afterEach(() => {
  for (const f of fixtures.splice(0)) if (f.db.open) f.close();
});

describe('WorldMap V2 Main authority and guarded filesystem', () => {
  it.each([
    { projectId: '00000000-0000-4000-8000-000000000099' },
    { worldMapId: '00000000-0000-4000-8000-000000000099' },
    { documentId: '00000000-0000-4000-8000-000000000099' },
    { projectId: '../escape' },
    { writable: false },
    { active: () => false },
  ])('rejects unauthorized save %j without DB changes', (overrides) => {
    const f = setup();
    expect(() => f.store.save({ ...authority, ...overrides }, request())).toThrow();
    expect(f.db.prepare('SELECT * FROM wmv2_revisions').all()).toEqual([]);
    expect(fs.readdirSync(path.join(f.root, 'blobs'))).toEqual([]);
  });
  it.each([
    { sessionEpoch: 'stale' },
    { operationId: '../../escape' },
    { operationId: '' },
    { expectedHead: -1 },
    { expectedHead: 1.5 },
    { expectedHead: Number.MAX_SAFE_INTEGER + 1 },
    { path: 'C:/forged' },
    { root: '../escape' },
  ])('rejects hostile request %j', (overrides) => {
    const f = setup();
    expect(() => f.store.save(authority, { ...request(), ...overrides })).toThrow();
    expect(f.store.list(authority)).toEqual([]);
  });
  it('read scope isolation and revocation apply to load/list/recover', () => {
    const f = setup();
    f.store.save(authority, request());
    const other = { ...authority, projectId: '00000000-0000-4000-8000-000000000099' };
    expect(f.store.list(other)).toEqual([]);
    expect(() => f.store.load(other)).toThrow('REVISION_NOT_FOUND');
    for (const action of [
      (auth: WorldMapStorageAuthority) => f.store.load(auth),
      (auth: WorldMapStorageAuthority) => f.store.list(auth),
      (auth: WorldMapStorageAuthority) => f.store.recover(auth),
    ])
      expect(() => action({ ...authority, active: () => false })).toThrow('REVOKED');
    expect(() => f.store.recover({ ...authority, writable: false })).toThrow('READ_ONLY');
  });
  it('rejects malformed and oversized snapshots before allocation/publication', () => {
    const f = setup();
    const input = request();
    const hostile = [
      null,
      { ...input.snapshot, samples: new Uint8Array(MAX_SNAPSHOT_BYTES + 1) },
      { ...input.snapshot, samples: new Uint8Array(2) },
      { ...input.snapshot, snapshotVersion: '999' },
      {
        ...input.snapshot,
        terrain: {
          ...input.snapshot.terrain,
          bounds: { minX: 0, minY: 0, maxX: 999999, maxY: 999999 },
        },
      },
    ];
    for (const bad of hostile)
      expect(() =>
        f.store.save(authority, { ...input, snapshot: bad } as WorldMapSaveRequest),
      ).toThrow();
    expect(f.store.list(authority)).toEqual([]);
  });
  it('rejects directory junction root and replacement after service construction', () => {
    const f = setup();
    const linked = path.join(f.directory, 'linked');
    fs.symlinkSync(f.root, linked, 'junction');
    expect(() => new RevisionStore(f.db, linked)).toThrow('UNSAFE_STORAGE_ROOT');
    const blobs = path.join(f.root, 'blobs');
    fs.rmdirSync(blobs);
    const outside = path.join(f.directory, 'outside');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, blobs, 'junction');
    expect(() => f.store.save(authority, request())).toThrow('UNSAFE_STORAGE_ROOT');
    expect(fs.readdirSync(outside)).toEqual([]);
  });
  it('rejects blob hard links, unexpected names and symlink staging entries', () => {
    const f = setup();
    f.store.save(authority, request());
    const blobs = path.join(f.root, 'blobs');
    const name = fs.readdirSync(blobs)[0]!;
    const hardLink = path.join(f.directory, 'hardlink');
    fs.linkSync(path.join(blobs, name), hardLink);
    expect(() => f.store.load(authority)).toThrow('BLOB_SIZE_OR_LINK');
    fs.unlinkSync(hardLink);
    fs.writeFileSync(path.join(blobs, 'renderer-path'), 'x');
    expect(() => f.store.recover(authority)).toThrow('INVALID_HASH');
    fs.unlinkSync(path.join(blobs, 'renderer-path'));
    fs.symlinkSync(
      f.directory,
      path.join(f.root, 'staging', '11111111-1111-4111-8111-111111111111'),
      'junction',
    );
    expect(() => f.store.recover(authority)).toThrow('UNSAFE_FILESYSTEM_OBJECT');
  });
  it('GC keeps every historical dependency and deletes only unreachable content hashes', () => {
    const f = setup();
    f.store.save(authority, request(1));
    f.store.save(authority, request(2, 1));
    const orphan = Buffer.from('orphan');
    fs.writeFileSync(path.join(f.root, 'blobs', hashBytes(orphan)), orphan);
    expect(f.store.recover(authority)).toEqual({ removedBlobs: 1, removedStaging: 0 });
    expect(f.store.load(authority, 1).samples).toEqual(request(1).snapshot.samples);
    expect(f.store.load(authority, 2).samples).toEqual(request(2).snapshot.samples);
  });
});

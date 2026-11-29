import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { emptyScene } from '@hairuibo/world-map-core';
import type { SceneAsset, WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { authority, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import { installWorldMapV2Schema } from './schema';
import { MAX_CHUNK_BYTES } from './contracts';

const opened: Database.Database[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup() {
  const parent = resolve(process.cwd(), '../../.tmp/unified/asset-version-history');
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, 'case-'));
  const db = new Database(join(directory, 'history.sqlite'));
  opened.push(db);
  installWorldMapV2Schema(db);
  const root = join(directory, 'resources');
  return { db, root, store: new RevisionStore(db, root) };
}

function withAsset(asset: SceneAsset, expectedHead = 0, scope = authority) {
  const input = request(0, expectedHead);
  return {
    ...input,
    sessionEpoch: scope.sessionEpoch,
    snapshot: {
      ...input.snapshot,
      terrain: {
        ...input.snapshot.terrain,
        identity: {
          projectId: scope.projectId,
          worldMapId: scope.worldMapId,
          documentId: scope.documentId,
        },
      },
      scene: { ...emptyScene(), assets: [asset] },
    },
  };
}

describe('scope-local immutable AssetVersion history at the Save boundary', () => {
  it('rejects changed exact bytes after an intervening removal without advancing or publishing', () => {
    const { store, root } = setup();
    const asset: SceneAsset = {
      versionId: randomUUID(),
      format: 'OBJ',
      bytes: new Uint8Array([1, 2, 3]),
    };
    const first = withAsset(asset);
    store.save(authority, first);
    store.save(authority, request(0, 1));
    const files = readdirSync(join(root, 'blobs')).sort();
    expect(() =>
      store.save(authority, withAsset({ ...asset, bytes: new Uint8Array([1, 2, 4]) }, 2)),
    ).toThrow('ASSET_VERSION_CONFLICT');
    expect(store.list(authority).map((r) => r.revision)).toEqual([1, 2]);
    expect(store.load(authority, 1).scene?.assets[0]?.bytes).toEqual(asset.bytes);
    expect(store.load(authority).scene).toBeUndefined();
    expect(readdirSync(join(root, 'blobs')).sort()).toEqual(files);
  });

  it('allows identical reuse, graph changes and idempotent retry after head advancement', () => {
    const { store } = setup();
    const asset: SceneAsset = {
      versionId: randomUUID(),
      format: 'OBJ',
      bytes: new Uint8Array([1, 2, 3]),
    };
    const first = withAsset(asset);
    const acknowledgment = store.save(authority, first);
    store.save(authority, request(0, 1));
    const reused = withAsset(structuredClone(asset), 2);
    reused.snapshot.scene.displayUnit = 'ABSTRACT';
    store.save(authority, reused);
    expect(store.save(authority, first)).toEqual(acknowledgment);
    expect(store.list(authority)).toHaveLength(3);
    expect(store.load(authority).scene?.assets[0]?.bytes).toEqual(asset.bytes);
  });

  it('rejects format changes and changes confined to a later asset chunk', () => {
    const { store } = setup();
    const bytes = new Uint8Array(MAX_CHUNK_BYTES + 7).fill(3);
    const asset: SceneAsset = { versionId: randomUUID(), format: 'OBJ', bytes };
    store.save(authority, withAsset(asset));
    expect(() => store.save(authority, withAsset({ ...asset, format: 'GLB' }, 1))).toThrow(
      'ASSET_VERSION_CONFLICT',
    );
    const changed = Uint8Array.from(bytes);
    changed[changed.length - 1] = 4;
    expect(() => store.save(authority, withAsset({ ...asset, bytes: changed }, 1))).toThrow(
      'ASSET_VERSION_CONFLICT',
    );
    expect(store.list(authority)).toHaveLength(1);
  });

  it('keeps separate project scopes independent for the same supplied version ID', () => {
    const { store } = setup();
    const asset: SceneAsset = {
      versionId: randomUUID(),
      format: 'OBJ',
      bytes: new Uint8Array([1]),
    };
    store.save(authority, withAsset(asset));
    const other: WorldMapStorageAuthority = { ...authority, projectId: randomUUID() };
    const changed = { ...asset, bytes: new Uint8Array([2]) };
    expect(store.save(other, withAsset(changed, 0, other)).revision).toBe(1);
    expect(store.load(authority).scene?.assets[0]?.bytes).toEqual(asset.bytes);
    expect(store.load(other).scene?.assets[0]?.bytes).toEqual(changed.bytes);
  });
});

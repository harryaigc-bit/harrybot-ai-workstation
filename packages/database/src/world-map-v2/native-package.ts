import AdmZip from 'adm-zip';
import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type {
  TerrainSnapshot,
  WorldMapSaveAck,
  WorldMapStorageAuthority,
} from '@hairuibo/shared-types';
import { assertAuthority, hashBytes, MAX_CHUNK_BYTES, type SnapshotManifest } from './contracts';
import { sceneManifest } from './scene-resources';
import type { RevisionStore } from './revision-store';
import {
  inspectNativePackage,
  NATIVE_PACKAGE_LIMITS,
  packageCancelled,
  type NativePackageManifest,
  type NativePackageOptions,
} from './package-validation';
export interface NativePackageExportOptions extends NativePackageOptions {
  readonly currentOnly?: boolean;
}

/** Saved immutable revisions only; draft bytes are never implicitly saved here. */
export function exportNativePackage(
  authority: WorldMapStorageAuthority,
  store: RevisionStore,
  options: NativePackageExportOptions = {},
): Uint8Array {
  packageCancelled(options);
  assertAuthority(authority);
  if (options.currentOnly !== undefined && typeof options.currentOnly !== 'boolean')
    throw new Error('INVALID_HISTORY_EXPORT_CHOICE');
  const history = store.list(authority),
    selected = options.currentOnly ? history.slice(-1) : history;
  if (!selected.length) throw new Error('NO_SAVED_HISTORY');
  const resources = new Map<string, Buffer>();
  const assetVersions = new Map<string, string>();
  let total = 0,
    materialized = 0;
  const chunks = (bytes: Uint8Array): { hash: string; size: number }[] => {
    const refs: { hash: string; size: number }[] = [];
    materialized += bytes.length;
    if (materialized > NATIVE_PACKAGE_LIMITS.uncompressedBytes)
      throw new Error('PACKAGE_HISTORY_MATERIALIZATION_BUDGET');
    for (let offset = 0; offset < bytes.length; offset += MAX_CHUNK_BYTES) {
      const chunk = bytes.subarray(offset, offset + MAX_CHUNK_BYTES),
        hash = hashBytes(chunk);
      if (!resources.has(hash)) {
        total += chunk.length;
        if (
          total > NATIVE_PACKAGE_LIMITS.uncompressedBytes ||
          resources.size >= NATIVE_PACKAGE_LIMITS.entries - 1
        )
          throw new Error('PACKAGE_RESOURCE_BUDGET');
        resources.set(hash, Buffer.from(chunk));
      }
      refs.push({ hash, size: chunk.length });
    }
    return refs;
  };
  const revisions = selected.map((r, index) => {
    packageCancelled(options);
    const snapshot = store.load(authority, r.revision);
    const manifest: SnapshotManifest = {
      version: snapshot.snapshotVersion,
      terrain: snapshot.terrain,
      byteLength: snapshot.samples.length,
      chunks: chunks(snapshot.samples),
      ...(snapshot.sparse ? { sparse: snapshot.sparse } : {}),
      ...(snapshot.scene ? { scene: sceneManifest(snapshot.scene) } : {}),
    };
    for (const asset of snapshot.scene?.assets ?? []) {
      const signature = `${asset.format}:${hashBytes(asset.bytes)}`,
        existing = assetVersions.get(asset.versionId);
      if (existing && existing !== signature) throw new Error('CONFLICTING_EXACT_ASSET_VERSION');
      assetVersions.set(asset.versionId, signature);
      chunks(asset.bytes);
    }
    options.onProgress?.({ phase: 'EXPORT', completed: index + 1, total: selected.length });
    packageCancelled(options);
    return {
      revision: r.revision,
      parentRevision: r.parentRevision,
      createdAt: r.createdAt,
      contentHash: r.contentHash,
      snapshot: manifest,
    };
  });
  const manifest: NativePackageManifest = {
    format: 'HAIRUIBO_WORLD_MAP_V2',
    packageVersion: '2.4.0',
    historyOmitted: options.currentOnly === true,
    source: {
      projectId: authority.projectId,
      worldMapId: authority.worldMapId,
      documentId: authority.documentId,
    },
    revisions,
  };
  const raw = Buffer.from(JSON.stringify(manifest));
  if (
    raw.length > NATIVE_PACKAGE_LIMITS.manifestBytes ||
    raw.length + total > NATIVE_PACKAGE_LIMITS.uncompressedBytes
  )
    throw new Error('PACKAGE_MANIFEST_BUDGET');
  const zip = new AdmZip();
  zip.addFile('manifest.json', raw);
  for (const [hash, bytes] of resources) zip.addFile(`resources/${hash}.bin`, bytes);
  const output = zip.toBuffer();
  packageCancelled(options);
  assertAuthority(authority);
  if (output.length > NATIVE_PACKAGE_LIMITS.compressedBytes)
    throw new Error('PACKAGE_ARCHIVE_BUDGET');
  return new Uint8Array(output);
}

/** Main supplies a fresh scope. One outer SQLite transaction protects all history rows. */
export function importNativePackage(
  db: Database,
  store: RevisionStore,
  authority: WorldMapStorageAuthority,
  bytes: Uint8Array,
  options: NativePackageOptions = {},
): WorldMapSaveAck[] {
  if (!store.usesDatabase(db)) throw new Error('IMPORT_DATABASE_STORE_MISMATCH');
  assertAuthority(authority, true);
  packageCancelled(options);
  const parsed = inspectNativePackage(bytes, options);
  if (
    authority.worldMapId === parsed.source.worldMapId ||
    authority.documentId === parsed.source.documentId
  )
    throw new Error('TARGET_MUST_USE_FRESH_SCOPE');
  const ids = new Map<string, string>();
  const remap = (id: string): string => {
    let value = ids.get(id);
    if (!value) {
      value = randomUUID();
      ids.set(id, value);
    }
    return value;
  };
  return db
    .transaction(() => {
      assertAuthority(authority, true);
      if (store.list(authority).length) throw new Error('TARGET_ALREADY_HAS_HISTORY');
      const acknowledgments: WorldMapSaveAck[] = [];
      for (const [index, snapshot] of parsed.snapshots.entries()) {
        packageCancelled(options);
        assertAuthority(authority, true);
        const scene = snapshot.scene
          ? {
              ...snapshot.scene,
              layers: snapshot.scene.layers.map((l) => ({ ...l, id: remap(l.id) })),
              objects: snapshot.scene.objects.map((o) => ({
                ...o,
                id: remap(o.id),
                layerId: remap(o.layerId),
                parentId: o.parentId === null ? null : remap(o.parentId),
              })),
            }
          : undefined;
        const remapped: TerrainSnapshot = {
          ...snapshot,
          terrain: {
            ...snapshot.terrain,
            identity: {
              projectId: authority.projectId,
              worldMapId: authority.worldMapId,
              documentId: authority.documentId,
            },
            regionId: remap(snapshot.terrain.regionId),
          },
          ...(scene ? { scene } : {}),
        };
        acknowledgments.push(
          store.save(authority, {
            operationId: randomUUID(),
            expectedHead: index,
            sessionEpoch: authority.sessionEpoch,
            snapshot: remapped,
          }),
        );
        options.onProgress?.({
          phase: 'IMPORT',
          completed: index + 1,
          total: parsed.snapshots.length,
        });
        packageCancelled(options);
      }
      assertAuthority(authority, true);
      return acknowledgments;
    })
    .immediate();
}

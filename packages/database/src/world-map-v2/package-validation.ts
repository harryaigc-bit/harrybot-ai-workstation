import type {
  TerrainSnapshot,
  WorldMapSavedRevision,
  WorldMapStorageAuthority,
} from '@hairuibo/shared-types';
import {
  hashBytes,
  normalizeSnapshot,
  parseManifest,
  type ChunkReference,
  type SnapshotManifest,
} from './contracts';
import { readScene, sceneReferences } from './scene-resources';
import { checkedZip, NATIVE_PACKAGE_LIMITS } from './package-zip';
export { NATIVE_PACKAGE_LIMITS } from './package-zip';
export interface NativePackageProgress {
  readonly phase: 'EXPORT' | 'INSPECT' | 'IMPORT';
  readonly completed: number;
  readonly total: number;
}
export interface NativePackageOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: NativePackageProgress) => void;
}
export interface NativePackageSource {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly documentId: string;
}
export interface NativePackageRevision {
  readonly revision: number;
  readonly parentRevision: number;
  readonly createdAt: string;
  readonly contentHash: string;
  readonly snapshot: SnapshotManifest;
}
export interface NativePackageManifest {
  readonly format: 'HAIRUIBO_WORLD_MAP_V2';
  readonly packageVersion: '2.4.0';
  readonly historyOmitted: boolean;
  readonly source: NativePackageSource;
  readonly revisions: readonly NativePackageRevision[];
}
export interface InspectedNativePackage {
  readonly snapshots: TerrainSnapshot[];
  readonly historyOmitted: boolean;
  readonly source: NativePackageSource;
  readonly revisions: Omit<WorldMapSavedRevision, 'operationId'>[];
}
export function packageCancelled(options: NativePackageOptions): void {
  if (options.signal?.aborted) throw new Error('PACKAGE_CANCELLED');
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function inspectNativePackage(
  input: Uint8Array,
  options: NativePackageOptions = {},
): InspectedNativePackage {
  packageCancelled(options);
  const archive = checkedZip(input, () => packageCancelled(options));
  const raw: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(archive.read('manifest.json')),
  );
  if (
    !record(raw) ||
    raw['format'] !== 'HAIRUIBO_WORLD_MAP_V2' ||
    raw['packageVersion'] !== '2.4.0' ||
    typeof raw['historyOmitted'] !== 'boolean' ||
    !record(raw['source']) ||
    !Array.isArray(raw['revisions']) ||
    !raw['revisions'].length ||
    raw['revisions'].length > 4096
  )
    throw new Error('UNSUPPORTED_OR_INVALID_NATIVE_MANIFEST');
  const source = raw['source'];
  if (!uuid(source['projectId']) || !uuid(source['worldMapId']) || !uuid(source['documentId']))
    throw new Error('INVALID_PACKAGE_SOURCE');
  const identity = {
    projectId: source['projectId'],
    worldMapId: source['worldMapId'],
    documentId: source['documentId'],
  };
  const authority: WorldMapStorageAuthority = {
    ...identity,
    sessionEpoch: identity.documentId,
    writable: false,
    active: () => true,
  };
  const manifests: SnapshotManifest[] = [],
    revisions: InspectedNativePackage['revisions'] = [],
    references = new Map<string, ChunkReference>();
  let previous = 0,
    materialized = 0;
  for (const entry of raw['revisions'] as unknown[]) {
    if (
      !record(entry) ||
      typeof entry['revision'] !== 'number' ||
      !Number.isSafeInteger(entry['revision']) ||
      entry['revision'] < 1 ||
      !Number.isSafeInteger(entry['parentRevision']) ||
      typeof entry['parentRevision'] !== 'number' ||
      entry['parentRevision'] !== entry['revision'] - 1 ||
      typeof entry['createdAt'] !== 'string' ||
      !Number.isFinite(Date.parse(entry['createdAt'])) ||
      typeof entry['contentHash'] !== 'string' ||
      !/^[a-f0-9]{64}$/.test(entry['contentHash']) ||
      (previous
        ? entry['parentRevision'] !== previous
        : !raw['historyOmitted'] && entry['parentRevision'] !== 0)
    )
      throw new Error('INVALID_PACKAGE_HISTORY_CHAIN');
    if (raw['historyOmitted'] && raw['revisions'].length !== 1)
      throw new Error('INVALID_OMITTED_HISTORY');
    previous = entry['revision'];
    const manifest = parseManifest(JSON.stringify(entry['snapshot']));
    manifests.push(manifest);
    const refs = [...manifest.chunks, ...sceneReferences(manifest.scene)];
    materialized += refs.reduce((n, r) => n + r.size, 0);
    if (materialized > NATIVE_PACKAGE_LIMITS.uncompressedBytes)
      throw new Error('PACKAGE_HISTORY_MATERIALIZATION_BUDGET');
    for (const ref of refs) {
      const old = references.get(ref.hash);
      if (old && old.size !== ref.size) throw new Error('CONFLICTING_PACKAGE_RESOURCE_SIZE');
      references.set(ref.hash, ref);
    }
    revisions.push({
      revision: entry['revision'],
      parentRevision: entry['parentRevision'],
      createdAt: entry['createdAt'],
      contentHash: entry['contentHash'],
    });
  }
  const paths = new Set([...references.keys()].map((hash) => `resources/${hash}.bin`));
  if (
    archive.names.length !== paths.size + 1 ||
    archive.names.some((name) => name !== 'manifest.json' && !paths.has(name))
  )
    throw new Error('DANGLING_OR_UNDECLARED_PACKAGE_RESOURCE');
  const resources = new Map<string, Buffer>();
  for (const [hash, ref] of references) {
    const bytes = archive.read(`resources/${hash}.bin`);
    if (bytes.length !== ref.size || hashBytes(bytes) !== hash)
      throw new Error('PACKAGE_RESOURCE_HASH_OR_SIZE');
    resources.set(hash, bytes);
  }
  const read = (reference: ChunkReference): Buffer => {
    const bytes = resources.get(reference.hash);
    if (!bytes || bytes.length !== reference.size) throw new Error('MISSING_PACKAGE_RESOURCE');
    return bytes;
  };
  const snapshots = manifests.map((m, index) => {
    packageCancelled(options);
    const snapshot = normalizeSnapshot(
      {
        snapshotVersion: m.version,
        terrain: m.terrain,
        samples: Buffer.concat(m.chunks.map(read), m.byteLength),
        ...(m.sparse ? { sparse: m.sparse } : {}),
        ...(m.scene ? { scene: readScene(m.scene, read) } : {}),
      },
      authority,
    );
    options.onProgress?.({ phase: 'INSPECT', completed: index + 1, total: manifests.length });
    packageCancelled(options);
    return snapshot;
  });
  const assetVersions = new Map<string, string>();
  for (const snapshot of snapshots)
    for (const asset of snapshot.scene?.assets ?? []) {
      const signature = `${asset.format}:${hashBytes(asset.bytes)}`,
        existing = assetVersions.get(asset.versionId);
      if (existing && existing !== signature) throw new Error('CONFLICTING_EXACT_ASSET_VERSION');
      assetVersions.set(asset.versionId, signature);
    }
  packageCancelled(options);
  return { snapshots, historyOmitted: raw['historyOmitted'], source: identity, revisions };
}

import { createHash } from 'node:crypto';
import { validateTerrainSnapshot } from '@hairuibo/world-map-core';
import type { SceneManifest } from './scene-resources';
import type {
  TerrainSnapshot,
  WorldMapStorageAuthority,
  WorldMapSaveRequest,
} from '@hairuibo/shared-types';

export const MAX_CHUNK_BYTES = 327_680;
export const MAX_SNAPSHOT_BYTES = 5_242_880;
export const MAX_SPARSE_SNAPSHOT_BYTES = 41_943_040;
export const MAX_MANIFEST_BYTES = 1_048_576;
export const MAX_STORAGE_BYTES = 536_870_912;
export const MAX_HISTORY_BYTES = 16_777_216;
export const MAX_SAVED_REVISIONS = 4096;
export type FaultPoint =
  'staging' | 'staged' | 'publication' | 'linked' | 'published' | 'beforeCommit' | 'afterCommit';
export interface StorageOptions {
  readonly fault?: (point: FaultPoint) => void;
  readonly maxDiskBytes?: number;
  readonly maxHistoryBytes?: number;
}
export interface ChunkReference {
  readonly hash: string;
  readonly size: number;
}
export interface SnapshotManifest {
  readonly scene?: SceneManifest;
  readonly version: TerrainSnapshot['snapshotVersion'];
  readonly sparse?: TerrainSnapshot['sparse'];
  readonly terrain: TerrainSnapshot['terrain'];
  readonly byteLength: number;
  readonly chunks: readonly ChunkReference[];
}
export function hashBytes(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}
export function assertHash(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new Error('INVALID_HASH');
}
export function assertAuthority(
  authority: WorldMapStorageAuthority | null | undefined,
  write = false,
): string {
  if (!authority || typeof authority.active !== 'function' || !authority.active())
    throw new Error('REVOKED_AUTHORITY');
  for (const value of [
    authority.projectId,
    authority.worldMapId,
    authority.documentId,
    authority.sessionEpoch,
  ]) {
    if (
      typeof value !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    )
      throw new Error('INVALID_ID');
  }
  if (write && authority.writable !== true) throw new Error('READ_ONLY');
  return JSON.stringify([authority.projectId, authority.worldMapId, authority.documentId]);
}
export function normalizeSnapshot(
  unknownSnapshot: unknown,
  authority: WorldMapStorageAuthority,
): TerrainSnapshot {
  const restored = validateTerrainSnapshot(unknownSnapshot);
  if (!restored.ok) throw new Error(`INVALID_SNAPSHOT: ${restored.error.message}`);
  const snapshot = restored.value;
  const identity = snapshot.terrain.identity;
  if (
    identity.projectId !== authority.projectId ||
    identity.worldMapId !== authority.worldMapId ||
    identity.documentId !== authority.documentId
  )
    throw new Error('SCOPE_MISMATCH');
  if (
    snapshot.samples.byteLength >
    (snapshot.snapshotVersion === '2.2.0' ? MAX_SPARSE_SNAPSHOT_BYTES : MAX_SNAPSHOT_BYTES)
  )
    throw new Error('SNAPSHOT_BUDGET');
  return snapshot;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function validateRequest(
  request: unknown,
  authority: WorldMapStorageAuthority,
): asserts request is WorldMapSaveRequest {
  if (
    !record(request) ||
    Object.keys(request).some(
      (key) => !['operationId', 'expectedHead', 'sessionEpoch', 'snapshot'].includes(key),
    )
  ) {
    throw new Error('INVALID_REQUEST');
  }
  if (
    typeof request['operationId'] !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      request['operationId'],
    )
  ) {
    throw new Error('INVALID_OPERATION_ID');
  }
  if (
    typeof request['expectedHead'] !== 'number' ||
    !Number.isSafeInteger(request['expectedHead']) ||
    request['expectedHead'] < 0
  )
    throw new Error('INVALID_HEAD');
  if (request['sessionEpoch'] !== authority.sessionEpoch) throw new Error('STALE_EPOCH');
}
export function parseManifest(raw: string): SnapshotManifest {
  if (Buffer.byteLength(raw) > MAX_MANIFEST_BYTES) throw new Error('MANIFEST_BUDGET');
  const value: unknown = JSON.parse(raw);
  if (
    !record(value) ||
    (value['version'] !== '2.1.0' && value['version'] !== '2.2.0') ||
    typeof value['byteLength'] !== 'number' ||
    !Number.isSafeInteger(value['byteLength']) ||
    value['byteLength'] <= 0 ||
    value['byteLength'] >
      (value['version'] === '2.2.0' ? MAX_SPARSE_SNAPSHOT_BYTES : MAX_SNAPSHOT_BYTES) ||
    !Array.isArray(value['chunks']) ||
    value['chunks'].length >
      Math.ceil(
        (value['version'] === '2.2.0' ? MAX_SPARSE_SNAPSHOT_BYTES : MAX_SNAPSHOT_BYTES) /
          MAX_CHUNK_BYTES,
      )
  )
    throw new Error('INVALID_MANIFEST');
  let total = 0;
  const chunks: ChunkReference[] = [];
  for (const chunk of value['chunks'] as unknown[]) {
    if (!record(chunk)) throw new Error('INVALID_CHUNK');
    assertHash(chunk['hash']);
    if (
      typeof chunk['size'] !== 'number' ||
      !Number.isInteger(chunk['size']) ||
      chunk['size'] <= 0 ||
      chunk['size'] > MAX_CHUNK_BYTES
    )
      throw new Error('INVALID_CHUNK_SIZE');
    total += chunk['size'];
    chunks.push({ hash: chunk['hash'], size: chunk['size'] });
  }
  if (total !== value['byteLength']) throw new Error('INVALID_MANIFEST_SIZE');
  return {
    version: value['version'],
    ...(value['scene'] !== undefined ? { scene: value['scene'] as SceneManifest } : {}),
    ...(value['version'] === '2.2.0'
      ? { sparse: value['sparse'] as TerrainSnapshot['sparse'] }
      : {}),
    terrain: value['terrain'] as TerrainSnapshot['terrain'],
    byteLength: total,
    chunks,
  };
}

import type {
  TerrainDirtySet,
  TerrainPatch,
  TerrainSnapshot,
  TerrainSessionToken,
} from '@hairuibo/shared-types';
import { WORLD_MAP_V2_SCHEMA } from '@hairuibo/shared-types';
export type SessionHistoryEntry =
  TerrainPatch | { before: TerrainSnapshot; after: TerrainSnapshot };
export function historyCost(entries: readonly SessionHistoryEntry[]): {
  samples: number;
  bytes: number;
} {
  let samples = 0,
    bytes = 0;
  const buffers = new Set<Uint8Array>();
  const snapshotCost = (snapshot: TerrainSnapshot): number => {
    let size = snapshotHistoryBytes(snapshot);
    for (const buffer of [
      snapshot.samples,
      ...(snapshot.scene?.assets.map((a) => a.bytes) ?? []),
    ]) {
      if (buffers.has(buffer)) size -= buffer.byteLength;
      else buffers.add(buffer);
    }
    return size;
  };
  for (const e of entries)
    if ('changes' in e) samples += e.changes.length;
    else bytes += snapshotCost(e.before) + snapshotCost(e.after);
  return { samples, bytes };
}
export function snapshotHistoryBytes(snapshot: TerrainSnapshot): number {
  const s = snapshot.scene;
  return (
    snapshot.samples.byteLength +
    (s?.assets.reduce((sum, a) => sum + a.bytes.byteLength, 0) ?? 0) +
    JSON.stringify({
      ...snapshot,
      samples: undefined,
      scene: s ? { ...s, assets: s.assets.map((a) => ({ ...a, bytes: undefined })) } : undefined,
    }).length *
      2
  );
}
/** Both inputs are private detached validated history, never renderer-owned mutable arrays. */
export function shareHistorySnapshot(
  snapshot: TerrainSnapshot,
  previous: TerrainSnapshot | undefined,
): TerrainSnapshot {
  const same = (a: Uint8Array, b: Uint8Array): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  return {
    ...snapshot,
    samples:
      previous && same(snapshot.samples, previous.samples) ? previous.samples : snapshot.samples,
    ...(snapshot.scene
      ? {
          scene: {
            ...snapshot.scene,
            assets: snapshot.scene.assets.map((asset) => {
              const old = previous?.scene?.assets.find(
                (a) => a.versionId === asset.versionId && a.format === asset.format,
              );
              return old && same(asset.bytes, old.bytes) ? { ...asset, bytes: old.bytes } : asset;
            }),
          },
        }
      : {}),
  };
}
export function fullInvalidation(snapshot: TerrainSnapshot): TerrainDirtySet {
  const b = snapshot.terrain.bounds,
    renderTileIds: string[] = [];
  for (let y = Math.floor(b.minY / 256); y <= Math.floor((b.maxY - 1) / 256); y++)
    for (let x = Math.floor(b.minX / 256); x <= Math.floor((b.maxX - 1) / 256); x++)
      renderTileIds.push(`${x},${y}`);
  const ownerTileIds: string[] = [];
  for (let y = Math.floor(b.minY / 256); y <= Math.floor(b.maxY / 256); y++)
    for (let x = Math.floor(b.minX / 256); x <= Math.floor(b.maxX / 256); x++)
      ownerTileIds.push(`${x},${y}`);
  return { sampleBounds: { ...b }, cellBounds: { ...b }, ownerTileIds, renderTileIds };
}
export function sameScope(a: TerrainSnapshot, b: TerrainSnapshot): boolean {
  const x = a.terrain.identity,
    y = b.terrain.identity;
  return (
    x.projectId === y.projectId && x.worldMapId === y.worldMapId && x.documentId === y.documentId
  );
}
export function validTokenVersion(token: unknown): boolean {
  return (
    typeof token === 'object' &&
    token !== null &&
    'schemaVersion' in token &&
    token.schemaVersion === WORLD_MAP_V2_SCHEMA
  );
}
export interface TerrainSessionState {
  readonly token: TerrainSessionToken;
  readonly dirty: boolean;
  readonly invalidation: TerrainDirtySet;
  readonly undoDepth: number;
  readonly redoDepth: number;
  readonly closed: boolean;
}

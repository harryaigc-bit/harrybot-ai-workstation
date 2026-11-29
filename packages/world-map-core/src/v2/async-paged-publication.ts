import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { validateTerrainSnapshot } from './terrain-snapshot';
import { sampleOwner } from './terrain-ownership';
import { sameIdentity } from './terrain-validation';
import { sparsePageIds, SPARSE_LIMITS } from './sparse-validation';
import { checkPagedState, pagingMetadata, stateFromManifest } from './async-paged-terrain-state';
import type { AsyncPagedTerrainState, AsyncTerrainPageWrite } from './async-paged-terrain-types';
import { pagedElevationRange } from './paged-elevation-range';

/** Detached, bounded proposal. No persistent authority changes until one head CAS. */
export async function publishPagedSnapshot(
  state: AsyncPagedTerrainState,
  source: TerrainSnapshot,
  revision: number,
  extension: Readonly<Record<string, unknown>>,
  signal?: globalThis.AbortSignal,
): Promise<AsyncPagedTerrainState> {
  checkPagedState(state, signal);
  if (!Number.isSafeInteger(revision) || revision < state.revision)
    throw new Error('PAGED_PUBLICATION_REVISION');
  const checked = validateTerrainSnapshot(source);
  if (!checked.ok) throw new Error(checked.error.message);
  const snapshot = checked.value;
  if (!sameIdentity(snapshot.terrain.identity, state.scope))
    throw new Error('PAGED_SCOPE_MISMATCH');
  const b = snapshot.terrain.bounds,
    layout = snapshot.sparse ?? {
      tileSize: 256 as const,
      pageIds: sparsePageIds(b),
      logicalSampleCount: (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1),
    };
  const writes: AsyncTerrainPageWrite[] = [];
  const dense = snapshot.snapshotVersion === '2.1.0';
  for (let index = 0; index < layout.pageIds.length; index++) {
    const id = layout.pageIds[index];
    if (id === undefined) throw new Error('INVALID_PAGED_OWNER_LAYOUT');
    const bytes = dense
      ? new Uint8Array(SPARSE_LIMITS.pageBytes)
      : snapshot.samples.slice(
          index * SPARSE_LIMITS.pageBytes,
          (index + 1) * SPARSE_LIMITS.pageBytes,
        );
    if (dense) {
      const [tx = 0, ty = 0] = id.split(',').map(Number);
      for (let y = Math.max(b.minY, ty * 256); y <= Math.min(b.maxY, ty * 256 + 255); y++)
        for (let x = Math.max(b.minX, tx * 256); x <= Math.min(b.maxX, tx * 256 + 255); x++) {
          const offset = ((y - b.minY) * (b.maxX - b.minX + 1) + x - b.minX) * 5;
          bytes.set(snapshot.samples.subarray(offset, offset + 5), sampleOwner(x, y).offset * 5);
        }
    }
    writes.push({
      id,
      bytes,
      expectedVersion: state.manifest.pages.find((p) => p.id === id)?.version ?? null,
    });
  }
  const range = pagedElevationRange(snapshot.samples);
  const metadata = {
    ...pagingMetadata(snapshot.terrain, layout, revision),
    pageSetReplacement: true,
    extension: globalThis.structuredClone(extension),
    minElevation: range?.min ?? 0,
    maxElevation: range?.max ?? 0,
  };
  checkPagedState(state, signal);
  const manifest = await state.store.commit(
    state.scope,
    state.manifest.draftRevision,
    state.manifest.draftRevision + 1,
    writes,
    signal,
    metadata,
  );
  // Publication is the commit point. Do not reject a successfully acknowledged
  // commit merely because cancellation arrived immediately after the atomic rename.
  const next = stateFromManifest(manifest, state.scope, state.store, {
    residentPages: state.capacity,
  });
  return { ...next, active: state.active, closed: state.closed };
}

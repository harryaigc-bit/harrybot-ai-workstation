import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { SPARSE_LIMITS } from './sparse-validation';
import { checkPagedState, pagingMetadata, validatePageSamples } from './async-paged-terrain-state';
import type { AsyncPagedTerrainState, AsyncTerrainPageWrite } from './async-paged-terrain-types';

export async function flushPagedTerrain(
  state: AsyncPagedTerrainState,
  signal?: globalThis.AbortSignal,
): Promise<void> {
  checkPagedState(state, signal);
  if (!state.dirty.size) return;
  const pages: AsyncTerrainPageWrite[] = [];
  for (const id of state.dirty) {
    const bytes = state.resident.get(id),
      descriptor = state.manifest.pages.find((page) => page.id === id);
    if (!bytes || !descriptor) throw new Error('PAGED_DIRTY_PAGE_MISSING');
    pages.push({ id, bytes, expectedVersion: descriptor.version });
  }
  const next = await state.store.commit(
    state.scope,
    state.manifest.draftRevision,
    state.manifest.draftRevision + 1,
    pages,
    signal,
    {
      ...pagingMetadata(state.input, state.layout, state.revision),
      ...(state.manifest.metadata?.['extension']
        ? { extension: state.manifest.metadata['extension'] }
        : {}),
      minElevation: state.minElevation,
      maxElevation: state.maxElevation,
    },
  );
  // A successful atomic store commit is acknowledged even if the signal was
  // canceled just after publication; retain its generation to prevent stale CAS.
  state.manifest = next;
  state.dirty.clear();
  checkPagedState(state);
}
export async function ensurePagedTerrain(
  state: AsyncPagedTerrainState,
  ids: readonly string[],
  signal?: globalThis.AbortSignal,
): Promise<void> {
  checkPagedState(state, signal);
  const requested = new Set(ids);
  if (requested.size > state.capacity) throw new Error('RESIDENT_PAGE_BUDGET');
  const descriptors = new Map(state.manifest.pages.map((page) => [page.id, page]));
  for (const id of requested) if (!descriptors.has(id)) throw new Error('PAGED_UNKNOWN_OWNER');
  for (const id of requested) {
    checkPagedState(state, signal);
    const existing = state.resident.get(id);
    if (existing) {
      state.resident.delete(id);
      state.resident.set(id, existing);
      continue;
    }
    while (state.resident.size >= state.capacity) {
      const candidate = [...state.resident.keys()].find((owner) => !requested.has(owner));
      if (candidate === undefined) throw new Error('RESIDENT_PAGE_BUDGET');
      if (state.dirty.has(candidate)) await flushPagedTerrain(state, signal);
      state.resident.delete(candidate);
      state.evictions++;
    }
    const descriptor = state.manifest.pages.find((page) => page.id === id);
    if (!descriptor) throw new Error('PAGED_UNKNOWN_OWNER');
    const bytes = await state.store.load(state.scope, descriptor, signal);
    checkPagedState(state, signal);
    validatePageSamples(bytes, id, state.input.bounds);
    state.resident.set(id, bytes);
    state.loads++;
  }
}
export async function snapshotPagedTerrain(
  state: AsyncPagedTerrainState,
  signal?: globalThis.AbortSignal,
): Promise<TerrainSnapshot> {
  checkPagedState(state, signal);
  await flushPagedTerrain(state, signal);
  const samples = new Uint8Array(state.layout.pageIds.length * SPARSE_LIMITS.pageBytes);
  let offset = 0;
  for (const id of state.layout.pageIds) {
    checkPagedState(state, signal);
    const descriptor = state.manifest.pages.find((page) => page.id === id);
    if (!descriptor) throw new Error('PAGED_UNKNOWN_OWNER');
    // Stream one immutable disk page into the explicit Save/export buffer.
    // This buffer is returned to its caller and is never retained by the document.
    const bytes = await state.store.load(state.scope, descriptor, signal);
    checkPagedState(state, signal);
    validatePageSamples(bytes, id, state.input.bounds);
    samples.set(bytes, offset);
    offset += bytes.byteLength;
  }
  return {
    snapshotVersion: '2.2.0',
    terrain: {
      ...state.input,
      identity: { ...state.input.identity },
      bounds: { ...state.input.bounds },
      coordinates: { ...state.input.coordinates },
      noData: [],
    },
    sparse: globalThis.structuredClone(state.layout),
    samples,
  };
}

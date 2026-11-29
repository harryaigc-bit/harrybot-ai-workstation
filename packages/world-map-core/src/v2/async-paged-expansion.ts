import type { TerrainIndexBounds, SparseTerrainLayout } from '@hairuibo/shared-types';
import { SPARSE_LIMITS, sparsePageIds, validateSparseInput } from './sparse-validation';
import {
  checkPagedState,
  pagingMetadata,
  stateFromManifest,
  validatePageSamples,
} from './async-paged-terrain-state';
import { flushPagedTerrain } from './async-paged-terrain-io';
import type { AsyncPagedTerrainState, AsyncTerrainPageWrite } from './async-paged-terrain-types';

/** Explicit flat expansion. Atomic transient batch is capped at 128 × 327680 bytes.
 * No old owner is removed and no existing sample is resampled or rounded. */
export async function expandPagedTerrain(
  state: AsyncPagedTerrainState,
  bounds: TerrainIndexBounds,
  baseElevation: number,
  signal?: globalThis.AbortSignal,
): Promise<AsyncPagedTerrainState> {
  checkPagedState(state, signal);
  const b = state.input.bounds;
  if (bounds.minX > b.minX || bounds.minY > b.minY || bounds.maxX < b.maxX || bounds.maxY < b.maxY)
    throw new Error('PAGED_EXPANSION_CANNOT_SHRINK');
  if (JSON.stringify(bounds) === JSON.stringify(b)) return state;
  const input = validateSparseInput({ ...state.input, bounds, baseElevation, noData: [] });
  if (!input.ok) throw new Error(input.error.message);
  if (state.revision >= Number.MAX_SAFE_INTEGER) throw new Error('REVISION_LIMIT');
  await flushPagedTerrain(state, signal);
  const layout: SparseTerrainLayout = {
    ...state.layout,
    pageIds: sparsePageIds(bounds),
    logicalSampleCount: (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1),
  };
  const pages: AsyncTerrainPageWrite[] = [];
  for (const id of layout.pageIds) {
    checkPagedState(state, signal);
    const [tx = 0, ty = 0] = id.split(',').map(Number),
      old = state.manifest.pages.find((p) => p.id === id);
    const minX = tx * 256,
      minY = ty * 256;
    if (old && minX >= b.minX && minY >= b.minY && minX + 255 <= b.maxX && minY + 255 <= b.maxY)
      continue;
    const bytes = old
      ? await state.store.load(state.scope, old, signal)
      : new Uint8Array(SPARSE_LIMITS.pageBytes);
    checkPagedState(state, signal);
    if (old) validatePageSamples(bytes, id, b);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let changed = !old;
    for (let y = Math.max(minY, bounds.minY); y <= Math.min(minY + 255, bounds.maxY); y++)
      for (let x = Math.max(minX, bounds.minX); x <= Math.min(minX + 255, bounds.maxX); x++) {
        if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) continue;
        const offset = ((y - minY) * 256 + x - minX) * 5;
        view.setFloat32(offset, Math.fround(baseElevation), true);
        bytes[offset + 4] = 1;
        changed = true;
      }
    if (changed) pages.push({ id, bytes, expectedVersion: old?.version ?? null });
  }
  const manifest = await state.store.commit(
    state.scope,
    state.manifest.draftRevision,
    state.manifest.draftRevision + 1,
    pages,
    signal,
    {
      ...pagingMetadata(input.value, layout, state.revision + 1),
      ...(state.manifest.metadata?.['extension']
        ? { extension: state.manifest.metadata['extension'] }
        : {}),
      minElevation: Math.min(state.minElevation, Math.fround(baseElevation)),
      maxElevation: Math.max(state.maxElevation, Math.fround(baseElevation)),
    },
  );
  checkPagedState(state);
  return stateFromManifest(manifest, state.scope, state.store, {
    residentPages: state.capacity,
    ...(state.active ? { active: state.active } : {}),
  });
}

import type { TerrainIndexBounds } from '@hairuibo/shared-types';
import type { AsyncPagedTerrainState } from './async-paged-terrain-types';
import { checkPagedState } from './async-paged-terrain-state';
import { ensurePagedTerrain } from './async-paged-terrain-io';

/** Bounded disposable display copy. Outside/NoData keep validity zero; values
 * are never used as editable truth. At most one owner is requested at a time. */
export async function readPagedWindow(
  state: AsyncPagedTerrainState,
  bounds: TerrainIndexBounds,
  signal?: globalThis.AbortSignal,
): Promise<{
  heights: Float32Array;
  valid: Uint8Array;
}> {
  const width = bounds.maxX - bounds.minX + 1,
    height = bounds.maxY - bounds.minY + 1;
  if (
    !Object.values(bounds).every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    width > 259 ||
    height > 259
  )
    throw new Error('PAGED_WINDOW_BUDGET');
  checkPagedState(state, signal);
  const heights = new Float32Array(width * height),
    valid = new Uint8Array(width * height),
    b = state.input.bounds;
  const minX = Math.max(b.minX, bounds.minX),
    maxX = Math.min(b.maxX, bounds.maxX),
    minY = Math.max(b.minY, bounds.minY),
    maxY = Math.min(b.maxY, bounds.maxY);
  if (minX > maxX || minY > maxY) return { heights, valid };
  for (let ty = Math.floor(minY / 256); ty <= Math.floor(maxY / 256); ty++)
    for (let tx = Math.floor(minX / 256); tx <= Math.floor(maxX / 256); tx++) {
      checkPagedState(state, signal);
      const id = `${tx},${ty}`;
      await ensurePagedTerrain(state, [id], signal);
      checkPagedState(state, signal);
      const bytes = state.resident.get(id);
      if (!bytes) throw new Error('PENDING_WINDOW_OWNER');
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let y = Math.max(minY, ty * 256); y <= Math.min(maxY, ty * 256 + 255); y++)
        for (let x = Math.max(minX, tx * 256); x <= Math.min(maxX, tx * 256 + 255); x++) {
          const source = ((y - ty * 256) * 256 + x - tx * 256) * 5,
            index = (y - bounds.minY) * width + x - bounds.minX;
          if (bytes[source + 4] === 1) {
            heights[index] = view.getFloat32(source, true);
            valid[index] = 1;
          }
        }
    }
  return { heights, valid };
}

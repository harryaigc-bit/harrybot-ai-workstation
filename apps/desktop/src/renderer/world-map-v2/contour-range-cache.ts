import type { TerrainDirtySet, TerrainReader } from '@hairuibo/shared-types';
import type { ContourSettings } from './contour-settings';
import { renderTileIds } from './tile-projection';

/** Exact global extrema, with only dirty display tiles rescanned after an edit. */
export class ContourRangeCache {
  private readonly ranges = new Map<string, { minimum: number; maximum: number }>();
  private descriptorKey = '';
  clear(): void {
    this.ranges.clear();
    this.descriptorKey = '';
  }
  resolve(reader: TerrainReader, dirty?: TerrainDirtySet): ContourSettings {
    const d = reader.describe();
    const key = JSON.stringify([d.identity, d.bounds, d.coordinates]);
    if (!dirty || key !== this.descriptorKey) this.ranges.clear();
    this.descriptorKey = key;
    const ids = renderTileIds(reader),
      changed = new Set(dirty?.renderTileIds);
    for (const id of ids) {
      if (this.ranges.has(id) && !changed.has(id)) continue;
      const [tx = 0, ty = 0] = id.split(',').map(Number);
      const b = d.bounds;
      let minimum = Infinity,
        maximum = -Infinity;
      for (let y = Math.max(b.minY, ty * 256); y <= Math.min(b.maxY, (ty + 1) * 256); y++)
        for (let x = Math.max(b.minX, tx * 256); x <= Math.min(b.maxX, (tx + 1) * 256); x++) {
          const value = reader.readSample(x, y);
          if (value.status !== 'VALID') continue;
          minimum = Math.min(minimum, value.elevation);
          maximum = Math.max(maximum, value.elevation);
        }
      this.ranges.set(id, { minimum, maximum });
    }
    let minimum = Infinity,
      maximum = -Infinity;
    for (const range of this.ranges.values()) {
      minimum = Math.min(minimum, range.minimum);
      maximum = Math.max(maximum, range.maximum);
    }
    if (!Number.isFinite(minimum)) return { interval: 8, minimum: 0, maximum: 0 };
    const interval = Math.max(
      8,
      2 ** Math.ceil(Math.log2(Math.max(8, maximum - minimum) / 64)),
      2 ** Math.ceil(Math.log2(Math.max(Math.abs(minimum), Math.abs(maximum)) / 2 ** 20)),
    );
    return {
      interval,
      minimum: Math.floor(minimum / interval) * interval,
      maximum: Math.ceil(maximum / interval) * interval,
    };
  }
}

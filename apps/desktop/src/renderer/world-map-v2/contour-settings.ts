import type { TerrainReader } from '@hairuibo/shared-types';
export interface ContourSettings {
  interval: number;
  minimum: number;
  maximum: number;
}
export function validateContours(c: ContourSettings): void {
  if (
    !Number.isFinite(c.interval) ||
    c.interval <= 0 ||
    !Number.isFinite(c.minimum) ||
    !Number.isFinite(c.maximum) ||
    c.minimum > c.maximum ||
    (c.maximum - c.minimum) / c.interval > 256 ||
    Math.max(Math.abs(c.minimum / c.interval), Math.abs(c.maximum / c.interval)) >
      Number.MAX_SAFE_INTEGER / 2
  )
    throw new Error(
      'Contour settings require a finite increasing range and at most 257 global levels',
    );
}
/** One global range/interval for all tiles; explicit controls may override auto selection. */
export function autoContours(reader: TerrainReader): ContourSettings {
  const b = reader.describe().bounds;
  let minimum = Infinity,
    maximum = -Infinity;
  for (let y = b.minY; y <= b.maxY; y++)
    for (let x = b.minX; x <= b.maxX; x++) {
      const s = reader.readSample(x, y);
      if (s.status === 'VALID') {
        minimum = Math.min(minimum, s.elevation);
        maximum = Math.max(maximum, s.elevation);
      }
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
export function displayOrigin(reader: TerrainReader): { east: number; north: number } {
  const d = reader.describe(),
    b = d.bounds,
    c = d.coordinates;
  return Math.max(Math.abs(b.minX), Math.abs(b.minY), Math.abs(b.maxX), Math.abs(b.maxY)) > 16384
    ? { east: b.minX * c.spacingEast, north: b.minY * c.spacingNorth }
    : { east: 0, north: 0 };
}

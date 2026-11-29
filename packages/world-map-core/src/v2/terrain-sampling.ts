import type { TerrainHeightResult, TerrainReader } from '@hairuibo/shared-types';

/** Snap only when the world coordinate equals the reconstructed lattice coordinate exactly. */
function lattice(world: number, origin: number, spacing: number): number {
  const value = (world - origin) / spacing,
    nearest = Math.round(value);
  return origin + nearest * spacing === world ? nearest : value;
}
/** Fixed SW-NE diagonal. World map north is the negative display-Z axis. */
export function sampleHeight(
  document: TerrainReader,
  east: number,
  north: number,
): TerrainHeightResult {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return { status: 'INVALID_COORDINATE' };
  const { coordinates: c, bounds: b } = document.describe();
  const x = lattice(east, c.originEast, c.spacingEast),
    y = lattice(north, c.originNorth, c.spacingNorth);
  if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { status: 'OUTSIDE' };
  const ix = Math.min(Math.floor(x), b.maxX - 1),
    iy = Math.min(Math.floor(y), b.maxY - 1);
  const u = x - ix,
    v = y - iy;
  const vertices =
    v <= u
      ? [
          [ix, iy, 1 - u],
          [ix + 1, iy, u - v],
          [ix + 1, iy + 1, v],
        ]
      : [
          [ix, iy, 1 - v],
          [ix + 1, iy + 1, u],
          [ix, iy + 1, v - u],
        ];
  let elevation = 0;
  for (const vertex of vertices) {
    const [sx = 0, sy = 0, weight = 0] = vertex;
    if (weight === 0) continue;
    const sample = document.readSample(sx, sy);
    if (sample.status !== 'VALID') return sample;
    elevation += weight * sample.elevation;
  }
  return { status: 'VALID', elevation };
}

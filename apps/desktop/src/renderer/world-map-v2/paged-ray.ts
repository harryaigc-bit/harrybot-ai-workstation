import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type { TerrainHeightResult } from '@hairuibo/shared-types';
import { Ray, Vector3 } from 'three';
import { authoritativeRayHit } from './terrain-ray';
import type { MapPoint } from './terrain-brush';

/** Traverse cells in ray order, loading exact owner samples before intersection. */
export async function pagedRayHit(
  document: AsyncPagedTerrain,
  ray: Ray,
  signal?: AbortSignal,
): Promise<MapPoint | null> {
  const descriptor = document.describe(),
    b = descriptor.bounds,
    c = descriptor.coordinates;
  const check = (): void => {
    if (signal?.aborted || document.describe().draftRevision !== descriptor.draftRevision)
      throw new Error('STALE_OR_ABORTED_RAY');
  };
  let first = 0,
    last = Infinity;
  for (const [origin, direction, min, max] of [
    [ray.origin.x, ray.direction.x, b.minX * c.spacingEast, b.maxX * c.spacingEast],
    [-ray.origin.z, -ray.direction.z, b.minY * c.spacingNorth, b.maxY * c.spacingNorth],
  ]) {
    if (origin === undefined || direction === undefined || min === undefined || max === undefined)
      return null;
    if (Math.abs(direction) < 1e-12) {
      if (origin < min || origin > max) return null;
      continue;
    }
    const a = (min - origin) / direction,
      z = (max - origin) / direction;
    first = Math.max(first, Math.min(a, z));
    last = Math.min(last, Math.max(a, z));
  }
  if (first > last) return null;
  const start = ray.at(first, new Vector3()),
    sx = ray.direction.x >= 0 ? 1 : -1,
    sy = -ray.direction.z >= 0 ? 1 : -1;
  let x = Math.max(b.minX, Math.min(b.maxX - 1, Math.floor(start.x / c.spacingEast))),
    y = Math.max(b.minY, Math.min(b.maxY - 1, Math.floor(-start.z / c.spacingNorth)));
  for (let step = 0; step < 8192; step++) {
    check();
    const samples = new Map<string, TerrainHeightResult>();
    for (const [ix, iy] of [
      [x, y],
      [x + 1, y],
      [x + 1, y + 1],
      [x, y + 1],
    ] as const) {
      const v = document.readSample(ix, iy);
      if (v.status === 'PENDING') await document.ensurePages([v.pageId], signal);
      check();
      const sample = document.readSample(ix, iy);
      if (sample.status === 'PENDING') throw new Error('PENDING_RAY_SAMPLE');
      samples.set(`${ix},${iy}`, sample);
    }
    const hit = authoritativeRayHit(
      {
        describe: () => ({ ...descriptor, bounds: { minX: x, minY: y, maxX: x + 1, maxY: y + 1 } }),
        readSample: (ix, iy) => samples.get(`${ix},${iy}`) ?? { status: 'OUTSIDE' },
      },
      ray,
    );
    if (hit) {
      check();
      return hit;
    }
    const tx =
      Math.abs(ray.direction.x) < 1e-12
        ? Infinity
        : ((sx > 0 ? x + 1 : x) * c.spacingEast - ray.origin.x) / ray.direction.x;
    const ty =
      Math.abs(ray.direction.z) < 1e-12
        ? Infinity
        : ((sy > 0 ? y + 1 : y) * c.spacingNorth + ray.origin.z) / -ray.direction.z;
    if (Math.min(tx, ty) > last || !Number.isFinite(Math.min(tx, ty))) return null;
    if (tx <= ty) x += sx;
    if (ty <= tx) y += sy;
    if (x < b.minX || x >= b.maxX || y < b.minY || y >= b.maxY) return null;
  }
  throw new Error('PAGED_RAY_CELL_BUDGET');
}

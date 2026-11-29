import * as THREE from 'three';
import type { TerrainReader } from '@hairuibo/shared-types';
import type { MapPoint } from './terrain-brush';
/** Inclusive shared edges: roundoff at a vertex must not turn a near hit into a distant face. */
function triangleHit(
  ray: THREE.Ray,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  out: THREE.Vector3,
): boolean {
  const normal = new THREE.Vector3().crossVectors(
    new THREE.Vector3().subVectors(b, a),
    new THREE.Vector3().subVectors(c, a),
  );
  const denominator = normal.dot(ray.direction);
  if (Math.abs(denominator) < Number.EPSILON * normal.length()) return false;
  const t = normal.dot(new THREE.Vector3().subVectors(a, ray.origin)) / denominator;
  if (t < 0) return false;
  ray.at(t, out);
  const bary = new THREE.Vector3();
  new THREE.Triangle(a, b, c).getBarycoord(out, bary);
  return Math.min(bary.x, bary.y, bary.z) >= -1e-9 && Math.max(bary.x, bary.y, bary.z) <= 1 + 1e-9;
}
export function authoritativeRayHit(reader: TerrainReader, ray: THREE.Ray): MapPoint | null {
  const d = reader.describe(),
    b = d.bounds,
    c = d.coordinates;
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
  const start = ray.at(first, new THREE.Vector3());
  let x = Math.max(b.minX, Math.min(b.maxX - 1, Math.floor(start.x / c.spacingEast))),
    y = Math.max(b.minY, Math.min(b.maxY - 1, Math.floor(-start.z / c.spacingNorth)));
  const sx = ray.direction.x >= 0 ? 1 : -1,
    sy = -ray.direction.z >= 0 ? 1 : -1;
  const hit = new THREE.Vector3();
  for (let guard = 0; guard < b.maxX - b.minX + b.maxY - b.minY + 4; guard++) {
    const coords = [
      [x, y],
      [x + 1, y],
      [x + 1, y + 1],
      [x, y + 1],
    ];
    const vs = coords.map(([ix, iy]) => {
      const px = ix ?? 0,
        py = iy ?? 0,
        v = reader.readSample(px, py);
      return v.status === 'VALID'
        ? new THREE.Vector3(px * c.spacingEast, v.elevation, -py * c.spacingNorth)
        : null;
    });
    let nearest: THREE.Vector3 | null = null;
    for (const ids of [
      [0, 1, 2],
      [0, 2, 3],
    ]) {
      const a = vs[ids[0] ?? 0],
        v = vs[ids[1] ?? 0],
        z = vs[ids[2] ?? 0];
      if (
        a &&
        v &&
        z &&
        triangleHit(ray, a, v, z, hit) &&
        (!nearest || hit.distanceToSquared(ray.origin) < nearest.distanceToSquared(ray.origin))
      )
        nearest = hit.clone();
    }
    if (nearest) return { east: c.originEast + nearest.x, north: c.originNorth - nearest.z };
    const tx =
      Math.abs(ray.direction.x) < 1e-12
        ? Infinity
        : ((sx > 0 ? x + 1 : x) * c.spacingEast - ray.origin.x) / ray.direction.x;
    const ty =
      Math.abs(ray.direction.z) < 1e-12
        ? Infinity
        : ((sy > 0 ? y + 1 : y) * c.spacingNorth + ray.origin.z) / -ray.direction.z;
    if (Math.min(tx, ty) > last || !Number.isFinite(Math.min(tx, ty))) break;
    if (tx <= ty) x += sx;
    if (ty <= tx) y += sy;
    if (x < b.minX || x >= b.maxX || y < b.minY || y >= b.maxY) break;
  }
  return null;
}

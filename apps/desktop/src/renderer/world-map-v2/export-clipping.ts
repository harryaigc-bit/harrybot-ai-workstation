import { ShapeUtils, Vector2, BufferGeometry, Float32BufferAttribute } from 'three';
import type { ScenePoint } from '@hairuibo/shared-types';
import { polygonValid } from '@hairuibo/world-map-core';
export function validateSelection(points: readonly ScenePoint[]): void {
  if (
    points.length > 128 ||
    points.some((p) => !Number.isFinite(p.east) || !Number.isFinite(p.north)) ||
    !polygonValid(points)
  )
    throw new Error('Invalid export polygon (simple, finite, maximum128points)');
}
export function clipGeometry(
  geometry: BufferGeometry,
  polygon: readonly ScenePoint[],
): BufferGeometry {
  validateSelection(polygon);
  const selection = ShapeUtils.triangulateShape(
      polygon.map((p) => new Vector2(p.east, p.north)),
      [],
    ),
    position = geometry.getAttribute('position'),
    index = geometry.index,
    output: number[] = [];
  const triangleCount = (index?.count ?? position.count) / 3;
  if (triangleCount * selection.length > 4_000_000) throw new Error('Export clipping work budget');
  for (let i = 0; i < triangleCount; i++) {
    const vertices = [0, 1, 2].map((k) => {
      const j = index ? index.getX(i * 3 + k) : i * 3 + k;
      return [position.getX(j), position.getY(j), position.getZ(j)];
    });
    for (const ids of selection) {
      const a = polygon[ids[0] ?? 0],
        b = polygon[ids[1] ?? 0],
        c = polygon[ids[2] ?? 0];
      if (!a || !b || !c) continue;
      const area =
          (b.east - a.east) * (c.north - a.north) - (b.north - a.north) * (c.east - a.east),
        sign = Math.sign(area);
      let clipped = vertices.map((v) => [...v]);
      const edges = [
        [a, b],
        [b, c],
        [c, a],
      ];
      for (const edge of edges) {
        const p = edge[0],
          q = edge[1];
        if (!p || !q) continue;
        const side = (v: number[]): number =>
          sign *
          ((q.east - p.east) * (-(v[2] ?? 0) - p.north) -
            (q.north - p.north) * ((v[0] ?? 0) - p.east));
        const result: number[][] = [];
        for (let j = 0; j < clipped.length; j++) {
          const x = clipped[j],
            y = clipped[(j + 1) % clipped.length];
          if (!x || !y) continue;
          const sx = side(x),
            sy = side(y),
            insideX = sx >= -1e-9,
            insideY = sy >= -1e-9;
          if (insideX) result.push(x);
          if (insideX !== insideY) {
            const t = sx / (sx - sy);
            result.push(x.map((v, k) => v + t * ((y[k] ?? 0) - v)));
          }
        }
        clipped = result;
        if (!clipped.length) break;
      }
      for (let j = 1; j < clipped.length - 1; j++) {
        const x = clipped[0],
          y = clipped[j],
          z = clipped[j + 1];
        if (!x || !y || !z) continue;
        const area = Math.abs(
          ((y[0] ?? 0) - (x[0] ?? 0)) * ((z[2] ?? 0) - (x[2] ?? 0)) -
            ((z[0] ?? 0) - (x[0] ?? 0)) * ((y[2] ?? 0) - (x[2] ?? 0)),
        );
        if (area > 1e-12) output.push(...x, ...y, ...z);
      }
      if (output.length > 9_000_000) throw new Error('Clipped geometry budget');
    }
  }
  const result = new BufferGeometry();
  result.setAttribute('position', new Float32BufferAttribute(output, 3));
  result.computeVertexNormals();
  return result;
}
export function polygonsIntersect(a: readonly ScenePoint[], b: readonly ScenePoint[]): boolean {
  const within = (p: ScenePoint, poly: readonly ScenePoint[]): boolean => {
    let yes = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const x = poly[i],
        y = poly[j];
      if (
        x &&
        y &&
        x.north > p.north !== y.north > p.north &&
        p.east < ((y.east - x.east) * (p.north - x.north)) / (y.north - x.north) + x.east
      )
        yes = !yes;
    }
    return yes;
  };
  if (a.some((p) => within(p, b)) || b.some((p) => within(p, a))) return true;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const p = a[i],
        q = a[(i + 1) % a.length],
        r = b[j],
        s = b[(j + 1) % b.length];
      if (!p || !q || !r || !s) continue;
      const cross = (x: ScenePoint, y: ScenePoint, z: ScenePoint): number =>
        (y.east - x.east) * (z.north - x.north) - (y.north - x.north) * (z.east - x.east);
      if (
        Math.max(p.east, q.east) < Math.min(r.east, s.east) ||
        Math.max(r.east, s.east) < Math.min(p.east, q.east) ||
        Math.max(p.north, q.north) < Math.min(r.north, s.north) ||
        Math.max(r.north, s.north) < Math.min(p.north, q.north)
      )
        continue;
      if (cross(p, q, r) * cross(p, q, s) <= 0 && cross(r, s, p) * cross(r, s, q) <= 0) return true;
    }
  return false;
}

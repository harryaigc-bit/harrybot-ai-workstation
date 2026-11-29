import type {
  SceneObject,
  ScenePoint,
  SceneTransform,
  TerrainReader,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { sampleHeight } from './terrain-sampling';
import type { TerrainPatch } from '@hairuibo/shared-types';
export function terrainAffectsLockedScene(
  scene: WorldMapScene,
  patch: TerrainPatch,
  terrain: TerrainReader,
): boolean {
  const c = terrain.describe().coordinates;
  for (const root of scene.objects) {
    if (root.parentId !== null || root.anchor !== 'FOLLOW_TERRAIN') continue;
    const x = (root.transform.east - c.originEast) / c.spacingEast,
      y = (root.transform.north - c.originNorth) / c.spacingNorth;
    if (!patch.changes.some((p) => Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1)) continue;
    const affected = new Set([root.id]);
    let more = true;
    while (more) {
      more = false;
      for (const child of scene.objects)
        if (child.parentId && affected.has(child.parentId) && !affected.has(child.id)) {
          affected.add(child.id);
          more = true;
        }
    }
    if (
      scene.objects.some(
        (o) => affected.has(o.id) && scene.layers.find((l) => l.id === o.layerId)?.locked,
      )
    )
      return true;
  }
  return false;
}
export function transformPoint(point: ScenePoint, t: SceneTransform): ScenePoint {
  const a = (t.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return {
    east: t.east + (point.east * c - point.north * s) * t.scale,
    north: t.north + (point.east * s + point.north * c) * t.scale,
  };
}
export function resolveObject(
  scene: WorldMapScene,
  object: SceneObject,
  terrain: TerrainReader,
): { status: 'VALID' | 'UNRESOLVED_TERRAIN'; transform: SceneTransform } {
  const parent = object.parentId ? scene.objects.find((o) => o.id === object.parentId) : undefined;
  if (parent) {
    const p = resolveObject(scene, parent, terrain),
      point = transformPoint(object.transform, p.transform);
    return {
      status: p.status,
      transform: {
        ...point,
        up: p.transform.up + object.transform.up * p.transform.scale,
        rotation: p.transform.rotation + object.transform.rotation,
        scale: p.transform.scale * object.transform.scale,
      },
    };
  }
  if (object.anchor === 'FIXED_WORLD')
    return { status: 'VALID', transform: { ...object.transform } };
  const height = sampleHeight(terrain, object.transform.east, object.transform.north);
  return {
    status: height.status === 'VALID' ? 'VALID' : 'UNRESOLVED_TERRAIN',
    transform: {
      ...object.transform,
      up: object.transform.up + (height.status === 'VALID' ? height.elevation : 0),
    },
  };
}
export function pathPoints(object: SceneObject, segments = 8): ScenePoint[] {
  const points = object.geometry.points;
  if (!object.geometry.curved || points.length < 3) return points.map((p) => ({ ...p }));
  const out: ScenePoint[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[Math.max(0, i - 1)],
      b = points[i],
      c = points[i + 1],
      d = points[Math.min(points.length - 1, i + 2)];
    if (!a || !b || !c || !d) continue;
    for (let j = 0; j < segments; j++) {
      const t = j / segments,
        t2 = t * t,
        t3 = t2 * t;
      const axis = (k: 'east' | 'north'): number =>
        0.5 *
        (2 * b[k] +
          (-a[k] + c[k]) * t +
          (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 +
          (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3);
      out.push({ east: axis('east'), north: axis('north') });
    }
  }
  const last = points.at(-1);
  if (last) out.push({ ...last });
  return out;
}
export function pathLength(object: SceneObject): number {
  const points = pathPoints(object);
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (a && b) length += Math.hypot(b.east - a.east, b.north - a.north) * object.transform.scale;
  }
  return length;
}
export function pointInPolygon(point: ScenePoint, points: readonly ScenePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (
      a &&
      b &&
      a.north > point.north !== b.north > point.north &&
      point.east < ((b.east - a.east) * (point.north - a.north)) / (b.north - a.north) + a.east
    )
      inside = !inside;
  }
  return inside;
}

/**
 * Plan-view outlines of spatial objects in WORLD coordinates (map frame), for the 2D editor.
 * Pure: composed through the object's ancestors with the shared rigid math, so a child follows its
 * parent without any stored world coordinates.
 */
import {
  rigidApply,
  worldFootprint,
  worldRigid,
  type SpatialObject,
  type SpatialPrimitiveShape,
  type SpatialScene,
} from '@hairuibo/shared-types';

export interface PlanPoint {
  readonly x: number;
  readonly y: number;
}
export type PlanOutline =
  | { readonly kind: 'polygon'; readonly points: readonly PlanPoint[] }
  | { readonly kind: 'polyline'; readonly points: readonly PlanPoint[]; readonly width: number };

/** The primitive shape an object is drawn with (its fallback while a future model is not loaded). */
export function shapeOf(o: SpatialObject): SpatialPrimitiveShape | 'PATH' {
  const r = o.representation;
  if (r.type === 'PATH') return 'PATH';
  return r.type === 'PRIMITIVE' ? r.shape : r.fallbackShape;
}

const ELLIPSE_SEGMENTS = 28;

export function planOutline(scene: SpatialScene, id: string): PlanOutline | null {
  const o = scene.get(id);
  if (!o) return null;
  const shape = shapeOf(o);
  if (o.representation.type === 'PATH') {
    return { kind: 'polyline', points: worldFootprint(scene, id), width: o.representation.width };
  }
  if (shape === 'CYLINDER' || shape === 'CONE') {
    const w = worldRigid(scene, id);
    const points: PlanPoint[] = [];
    for (let i = 0; i < ELLIPSE_SEGMENTS; i++) {
      const t = (i / ELLIPSE_SEGMENTS) * Math.PI * 2;
      const p = rigidApply(w, {
        x: Math.cos(t) * (o.size.x / 2),
        y: Math.sin(t) * (o.size.y / 2),
        z: 0,
      });
      points.push({ x: p.x, y: p.y });
    }
    return { kind: 'polygon', points };
  }
  return { kind: 'polygon', points: worldFootprint(scene, id) };
}

export function centroid(points: readonly PlanPoint[]): PlanPoint {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

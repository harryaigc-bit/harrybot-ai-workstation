import type { SceneObject, SceneTransform, ScenePoint } from '@hairuibo/shared-types';
import { transformPoint } from '@hairuibo/world-map-core';
export function exportObjectFootprint(o: SceneObject, t: SceneTransform): ScenePoint[] {
  return o.geometry.type === 'POLYGON'
    ? o.geometry.points.map((p) => transformPoint(p, t))
    : [
        { east: -o.geometry.width / 2, north: -o.geometry.depth / 2 },
        { east: o.geometry.width / 2, north: -o.geometry.depth / 2 },
        { east: o.geometry.width / 2, north: o.geometry.depth / 2 },
        { east: -o.geometry.width / 2, north: o.geometry.depth / 2 },
      ].map((p) => transformPoint(p, t));
}

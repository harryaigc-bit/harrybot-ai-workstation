import {
  makeSceneObject,
  pathPoints,
  pointInPolygon,
  resolveObject,
  transformPoint,
  emptyScene,
  type SceneCommand,
} from '@hairuibo/world-map-core';
import type { SceneObject, TerrainEditReceipt, TerrainV2Result } from '@hairuibo/shared-types';
import type { SceneEditor } from './scene-editor';
export function arrangeObjects(
  editor: SceneEditor,
  source: SceneObject,
  mode: 'PATH' | 'AREA',
  spacing: number,
): TerrainV2Result<TerrainEditReceipt> {
  if (!Number.isFinite(spacing) || spacing <= 0)
    return { ok: false, error: { code: 'INVALID_COMMAND', message: 'Spacing must be positive' } };
  const scene = editor.session.scene() ?? emptyScene(),
    layer = scene.layers.find((l) => l.category === 'VEGETATION');
  if (!layer)
    return { ok: false, error: { code: 'INVALID_COMMAND', message: 'Vegetation layer missing' } };
  const t = resolveObject(scene, source, editor.session.terrain);
  if (t.status !== 'VALID')
    return { ok: false, error: { code: 'NO_DATA', message: 'Unresolved arrangement anchor' } };
  const points = pathPoints(source).map((p) => transformPoint(p, t.transform)),
    locations: { east: number; north: number }[] = [];
  if (mode === 'PATH')
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      if (!a || !b) continue;
      const length = Math.hypot(b.east - a.east, b.north - a.north),
        count = Math.ceil(length / spacing);
      if (locations.length + count > 512)
        return {
          ok: false,
          error: { code: 'ALLOCATION_LIMIT', message: 'Arrangement budget 512 objects' },
        };
      for (let j = 0; j < count; j++)
        locations.push({
          east: a.east + ((b.east - a.east) * j) / count,
          north: a.north + ((b.north - a.north) * j) / count,
        });
    }
  else {
    const minX = Math.min(...points.map((p) => p.east)),
      maxX = Math.max(...points.map((p) => p.east)),
      minY = Math.min(...points.map((p) => p.north)),
      maxY = Math.max(...points.map((p) => p.north));
    if ((((maxX - minX) / spacing) * (maxY - minY)) / spacing > 512)
      return {
        ok: false,
        error: { code: 'ALLOCATION_LIMIT', message: 'Area arrangement candidate budget512' },
      };
    for (let y = minY; y <= maxY; y += spacing)
      for (let x = minX; x <= maxX; x += spacing)
        if (pointInPolygon({ east: x, north: y }, points)) locations.push({ east: x, north: y });
  }
  const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = locations.map((p) => ({
    kind: 'PUT_OBJECT',
    object: makeSceneObject(crypto.randomUUID(), layer.id, 'TREE', p),
  }));
  return editor.command({ kind: 'BATCH', commands });
}

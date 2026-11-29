import type {
  SceneObject,
  ScenePoint,
  SceneTransform,
  TerrainReader,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { pathPoints, resolveObject, transformPoint } from '@hairuibo/world-map-core';

/** Inverse of the core degree-based transform; parent scale is divided exactly once. */
export function directLocalPoint(point: ScenePoint, transform: SceneTransform): ScenePoint {
  const angle = (transform.rotation * Math.PI) / 180;
  const east = (point.east - transform.east) / transform.scale;
  const north = (point.north - transform.north) / transform.scale;
  return {
    east: east * Math.cos(angle) + north * Math.sin(angle),
    north: -east * Math.sin(angle) + north * Math.cos(angle),
  };
}

export function directMovePoint(
  scene: WorldMapScene,
  object: SceneObject,
  terrain: TerrainReader,
  point: ScenePoint,
  origin: ScenePoint,
): ScenePoint {
  const world = resolveObject(scene, object, terrain).transform;
  const target = {
    east: world.east + point.east - origin.east,
    north: world.north + point.north - origin.north,
  };
  const parent = scene.objects.find((candidate) => candidate.id === object.parentId);
  return parent
    ? directLocalPoint(target, resolveObject(scene, parent, terrain).transform)
    : target;
}

export function directWorldPoints(
  scene: WorldMapScene,
  object: SceneObject,
  terrain: TerrainReader,
  sampled = false,
): ScenePoint[] {
  const resolved = resolveObject(scene, object, terrain);
  return (sampled ? pathPoints(object) : object.geometry.points).map((point) =>
    transformPoint(point, resolved.transform),
  );
}

export function directFootprint(
  scene: WorldMapScene,
  object: SceneObject,
  terrain: TerrainReader,
): ScenePoint[] {
  if (object.geometry.points.length) return directWorldPoints(scene, object, terrain, true);
  const { width, depth } = object.geometry;
  const transform = resolveObject(scene, object, terrain).transform;
  return [
    { east: -width / 2, north: -depth / 2 },
    { east: width / 2, north: -depth / 2 },
    { east: width / 2, north: depth / 2 },
    { east: -width / 2, north: depth / 2 },
  ].map((point) => transformPoint(point, transform));
}

export function directPointValid(point: ScenePoint): boolean {
  return (
    Number.isFinite(point.east) &&
    Number.isFinite(point.north) &&
    Math.abs(point.east) <= 1e8 &&
    Math.abs(point.north) <= 1e8
  );
}

export function directLayerEditable(scene: WorldMapScene, object: SceneObject): boolean {
  let current: SceneObject | undefined = object;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current.id)) return false;
    seen.add(current.id);
    const layer = scene.layers.find((candidate) => candidate.id === current?.layerId);
    if (!layer || !layer.visible || layer.locked) return false;
    current = current.parentId
      ? scene.objects.find((candidate) => candidate.id === current?.parentId)
      : undefined;
  }
  return true;
}

export function directGridPoint(point: ScenePoint, gridSize: number): ScenePoint {
  const size = Number.isFinite(gridSize) && gridSize > 0 ? gridSize : 0;
  return size
    ? { east: Math.round(point.east / size) * size, north: Math.round(point.north / size) * size }
    : { ...point };
}

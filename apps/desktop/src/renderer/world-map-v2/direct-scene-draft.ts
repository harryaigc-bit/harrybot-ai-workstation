import type {
  SceneObject,
  ScenePoint,
  TerrainReader,
  TerrainV2Result,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { makeSceneObject, resolveObject } from '@hairuibo/world-map-core';
import { directLayerEditable, directLocalPoint } from './direct-geometry';
import type { DirectCreationKind, DirectProperties } from './direct-scene-types';

export function directSceneDraft(
  scene: WorldMapScene,
  kind: DirectCreationKind,
  activeLayer: string | null,
  parentId: string | null,
  floors: number,
): TerrainV2Result<SceneObject> {
  const category =
    kind === 'ROAD'
      ? 'ROADS'
      : kind === 'RIVER' || kind === 'LAKE'
        ? 'WATER'
        : kind === 'FURNITURE'
          ? 'FURNITURE'
          : 'BUILDINGS';
  const layer =
    scene.layers.find((candidate) => candidate.id === activeLayer) ??
    scene.layers.find((candidate) => candidate.category === category);
  if (!layer)
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Initialize semantic layers first' },
    };
  const object = makeSceneObject(crypto.randomUUID(), layer.id, kind, { east: 0, north: 0 });
  if (kind === 'ROOM' || kind === 'FURNITURE') {
    const parent = scene.objects.find((candidate) => candidate.id === parentId);
    if (
      !parent ||
      parent.kind !== (kind === 'ROOM' ? 'FLOOR' : 'ROOM') ||
      !directLayerEditable(scene, parent)
    )
      return {
        ok: false,
        error: {
          code: 'INVALID_COMMAND',
          message: 'Select an editable floor for a room, or a room for furniture',
        },
      };
    object.parentId = parent.id;
    object.anchor = 'FIXED_WORLD';
    object.geometry.type = kind === 'ROOM' ? 'POLYGON' : 'BOX';
    object.geometry.height = Math.min(object.geometry.height, parent.geometry.height);
  }
  if (!directLayerEditable(scene, object))
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Layer or parent is hidden or locked' },
    };
  object.geometry.points = [];
  if (kind === 'BUILDING') object.geometry.height = floors * 3;
  return { ok: true, value: object };
}

export function directAppendPoint(
  scene: WorldMapScene,
  object: SceneObject,
  terrain: TerrainReader,
  point: ScenePoint,
  first: boolean,
): void {
  if (first) {
    const parent = scene.objects.find((candidate) => candidate.id === object.parentId);
    const local = parent
      ? directLocalPoint(point, resolveObject(scene, parent, terrain).transform)
      : point;
    object.transform = { ...object.transform, ...local };
  }
  if (object.kind === 'FURNITURE') return;
  const local = directLocalPoint(point, resolveObject(scene, object, terrain).transform);
  const points = object.geometry.points,
    last = points.at(-1);
  if (!last || last.east !== local.east || last.north !== local.north)
    object.geometry.points = [...points, local];
}

export function directUpdateProperties(object: SceneObject, properties: DirectProperties): void {
  const { rotation, scale, up, ...geometry } = properties;
  object.geometry = { ...object.geometry, ...geometry };
  object.transform = {
    ...object.transform,
    ...(rotation !== undefined ? { rotation } : {}),
    ...(scale !== undefined ? { scale } : {}),
    ...(up !== undefined ? { up } : {}),
  };
}

export function directConstructionAnchor(
  scene: WorldMapScene,
  object: SceneObject,
  reader: TerrainReader,
  mode: 'NONE' | 'GRADE' | 'CARVE',
): TerrainV2Result<true> {
  if (!['ROAD', 'RIVER', 'LAKE'].includes(object.kind))
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Select a road or water object' },
    };
  const resolved = resolveObject(scene, object, reader);
  if (resolved.status !== 'VALID')
    return {
      ok: false,
      error: { code: 'NO_DATA', message: 'Construction requires available terrain' },
    };
  object.anchor = mode === 'NONE' ? 'FOLLOW_TERRAIN' : 'FIXED_WORLD';
  object.transform.up = mode === 'NONE' ? 0 : resolved.transform.up;
  return { ok: true, value: true };
}

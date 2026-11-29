import type {
  WorldMapScene,
  TerrainV2Result,
  SceneObject,
  SceneLayer,
  SceneAsset,
  SceneGeometry,
} from '@hairuibo/shared-types';
import { failure, isRecord, validId, finite } from './terrain-validation';
import { pointInPolygon, transformPoint } from './scene-spatial';
import { validSceneProvenance } from './scene-provenance';
function insideOrBoundary(point: SceneObject['transform'], parent: SceneObject): boolean {
  const points = parent.geometry.points;
  if (!points.length)
    return (
      Math.abs(point.east) <= parent.geometry.width / 2 &&
      Math.abs(point.north) <= parent.geometry.depth / 2
    );
  if (pointInPolygon(point, points)) return true;
  return points.some((a, i) => {
    const b = points[(i + 1) % points.length];
    if (!b) return false;
    const cross =
      (point.east - a.east) * (b.north - a.north) - (point.north - a.north) * (b.east - a.east);
    return (
      Math.abs(cross) < 1e-7 &&
      point.east >= Math.min(a.east, b.east) - 1e-7 &&
      point.east <= Math.max(a.east, b.east) + 1e-7 &&
      point.north >= Math.min(a.north, b.north) - 1e-7 &&
      point.north <= Math.max(a.north, b.north) + 1e-7
    );
  });
}
export const SCENE_LIMITS = {
  objects: 4096,
  layers: 64,
  depth: 16,
  points: 1024,
  assets: 64,
  assetBytes: 16 * 1024 * 1024,
  allAssetBytes: 32 * 1024 * 1024,
};
export function emptyScene(): WorldMapScene {
  return {
    schemaVersion: '2.3.0',
    layers: [],
    objects: [],
    assets: [],
    displayUnit: 'METER',
    abstractUnitsPerMeter: 1,
  };
}
const kinds = [
  'ROAD',
  'RIVER',
  'LAKE',
  'BUILDING',
  'FLOOR',
  'ROOM',
  'FURNITURE',
  'TREE',
  'FENCE',
  'OBSTACLE',
  'MODEL',
];
const categories = [
  'TERRAIN',
  'WATER',
  'ROADS',
  'BUILDINGS',
  'VEGETATION',
  'OBSTACLES',
  'FURNITURE',
];
const bounded = (x: unknown, limit = 1e8): x is number => finite(x) && Math.abs(x) <= limit;
const text = (x: unknown): x is string =>
  typeof x === 'string' &&
  x.length > 0 &&
  x.length <= 128 &&
  [...x].every((c) => c.charCodeAt(0) >= 32);
function transform(value: unknown): value is SceneObject['transform'] {
  return (
    isRecord(value) &&
    ['east', 'north', 'up', 'rotation', 'scale'].every((k) => bounded(value[k])) &&
    typeof value['scale'] === 'number' &&
    value['scale'] > 0
  );
}
function geometry(value: unknown): value is SceneGeometry {
  return (
    isRecord(value) &&
    ['BOX', 'PATH', 'POLYGON', 'MODEL'].includes(String(value['type'])) &&
    Array.isArray(value['points']) &&
    value['points'].length <= SCENE_LIMITS.points &&
    value['points'].every(
      (p: unknown) => isRecord(p) && bounded(p['east']) && bounded(p['north']),
    ) &&
    ['width', 'depth', 'height'].every((k) => bounded(value[k], 1e6) && value[k] > 0) &&
    typeof value['curved'] === 'boolean' &&
    (value['assetVersionId'] === undefined || validId(value['assetVersionId']))
  );
}
function crosses(points: SceneGeometry['points']): boolean {
  const cross = (a: (typeof points)[number], b: typeof a, c: typeof a): number =>
    (b.east - a.east) * (c.north - a.north) - (b.north - a.north) * (c.east - a.east);
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      const a = points[i],
        b = points[(i + 1) % points.length],
        c = points[j],
        d = points[(j + 1) % points.length];
      if (
        a &&
        b &&
        c &&
        d &&
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return true;
    }
  return false;
}
export function polygonValid(points: SceneGeometry['points']): boolean {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (a && b) area += a.east * b.north - b.east * a.north;
  }
  return points.length >= 3 && Math.abs(area) > 1e-8 && !crosses(points);
}
export function validateScene(input: unknown): TerrainV2Result<WorldMapScene> {
  if (input === undefined) return { ok: true, value: emptyScene() };
  if (
    !isRecord(input) ||
    input['schemaVersion'] !== '2.3.0' ||
    (input['generation'] !== undefined && !validSceneProvenance(input['generation'])) ||
    !Array.isArray(input['layers']) ||
    !Array.isArray(input['objects']) ||
    !Array.isArray(input['assets']) ||
    input['layers'].length > SCENE_LIMITS.layers ||
    input['objects'].length > SCENE_LIMITS.objects ||
    input['assets'].length > SCENE_LIMITS.assets ||
    !['METER', 'KILOMETER', 'ABSTRACT'].includes(String(input['displayUnit'])) ||
    !bounded(input['abstractUnitsPerMeter'], 1e6) ||
    input['abstractUnitsPerMeter'] <= 0
  )
    return failure('INVALID_CONTRACT', 'Invalid scene schema or budgets');
  const layers: SceneLayer[] = [],
    objects: SceneObject[] = [],
    assets: SceneAsset[] = [],
    ids = new Set<string>();
  let bytes = 0;
  for (const l of input['layers']) {
    if (
      !isRecord(l) ||
      !validId(l['id']) ||
      ids.has(l['id']) ||
      !text(l['name']) ||
      !categories.includes(String(l['category'])) ||
      typeof l['visible'] !== 'boolean' ||
      typeof l['locked'] !== 'boolean' ||
      !Number.isSafeInteger(l['order'])
    )
      return failure('INVALID_CONTRACT', 'Invalid or duplicate layer');
    ids.add(l['id']);
    layers.push({
      id: l['id'],
      name: l['name'],
      category: l['category'] as SceneLayer['category'],
      visible: l['visible'],
      locked: l['locked'],
      order: l['order'] as number,
    });
  }
  for (const asset of input['assets']) {
    if (
      !isRecord(asset) ||
      !validId(asset['versionId']) ||
      assets.some((a) => a.versionId === asset['versionId']) ||
      !['GLB', 'GLTF', 'OBJ'].includes(String(asset['format'])) ||
      !(asset['bytes'] instanceof Uint8Array) ||
      !asset['bytes'].length ||
      asset['bytes'].length > SCENE_LIMITS.assetBytes
    )
      return failure('INVALID_CONTRACT', 'Invalid exact asset dependency');
    bytes += asset['bytes'].length;
    if (bytes > SCENE_LIMITS.allAssetBytes)
      return failure('ALLOCATION_LIMIT', 'Scene asset budget');
    assets.push({
      versionId: asset['versionId'],
      format: asset['format'] as SceneAsset['format'],
      bytes: new Uint8Array(asset['bytes']),
    });
  }
  for (const o of input['objects']) {
    if (
      !isRecord(o) ||
      !validId(o['id']) ||
      ids.has(o['id']) ||
      !text(o['name']) ||
      !kinds.includes(String(o['kind'])) ||
      !validId(o['layerId']) ||
      !layers.some((l) => l.id === o['layerId']) ||
      (o['parentId'] !== null && !validId(o['parentId'])) ||
      !transform(o['transform']) ||
      !['FOLLOW_TERRAIN', 'FIXED_WORLD'].includes(String(o['anchor'])) ||
      !geometry(o['geometry']) ||
      typeof o['color'] !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(o['color'])
    )
      return failure('INVALID_CONTRACT', 'Invalid scene object');
    const g = o['geometry'];
    if (
      (g.type === 'PATH' && g.points.length < 2) ||
      (g.type === 'POLYGON' && !polygonValid(g.points)) ||
      (g.type === 'MODEL' &&
        (!g.assetVersionId || !assets.some((a) => a.versionId === g.assetVersionId)))
    )
      return failure('INVALID_CONTRACT', 'Invalid geometry or missing pinned asset');
    ids.add(o['id']);
    objects.push({
      id: o['id'],
      name: o['name'],
      kind: o['kind'] as SceneObject['kind'],
      layerId: o['layerId'],
      parentId: o['parentId'],
      transform: {
        east: o['transform']['east'],
        north: o['transform']['north'],
        up: o['transform']['up'],
        rotation: o['transform']['rotation'],
        scale: o['transform']['scale'],
      },
      anchor: o['anchor'] as SceneObject['anchor'],
      geometry: { ...g, points: g.points.map((p) => ({ ...p })) },
      color: o['color'],
    });
  }
  const map = new Map(objects.map((o) => [o.id, o]));
  for (const o of objects) {
    let node: SceneObject | undefined = o,
      depth = 0;
    const seen = new Set<string>();
    while (node) {
      if (seen.has(node.id) || ++depth > SCENE_LIMITS.depth)
        return failure('INVALID_CONTRACT', 'Parent cycle or hierarchy budget');
      seen.add(node.id);
      if (node.parentId && !map.has(node.parentId))
        return failure('INVALID_CONTRACT', 'Missing parent');
      node = node.parentId ? map.get(node.parentId) : undefined;
    }
    const parent = o.parentId ? map.get(o.parentId) : undefined;
    if (parent && ['FLOOR', 'ROOM', 'FURNITURE'].includes(o.kind)) {
      const points = o.geometry.points.length ? o.geometry.points : [{ east: 0, north: 0 }];
      if (
        points.some(
          (p) => !insideOrBoundary({ ...o.transform, ...transformPoint(p, o.transform) }, parent),
        )
      )
        return failure('INVALID_CONTRACT', 'Child footprint outside parent layout');
      if (
        o.kind === 'FURNITURE' &&
        (o.transform.up < 0 ||
          o.transform.up + o.geometry.height * o.transform.scale > parent.geometry.height)
      )
        return failure('INVALID_CONTRACT', 'Furniture outside room height');
    }
    if (
      (o.kind === 'FLOOR' && parent?.kind !== 'BUILDING') ||
      (o.kind === 'ROOM' && parent?.kind !== 'FLOOR') ||
      (o.kind === 'FURNITURE' && parent?.kind !== 'ROOM') ||
      (o.parentId !== null && o.anchor === 'FOLLOW_TERRAIN')
    )
      return failure(
        'INVALID_CONTRACT',
        'Invalid building/floor/room/furniture containment or nested terrain anchor',
      );
  }
  return {
    ok: true,
    value: {
      schemaVersion: '2.3.0',
      ...(input['generation']
        ? {
            generation: globalThis.structuredClone(input['generation']),
          }
        : {}),
      layers,
      objects,
      assets,
      displayUnit: input['displayUnit'] as WorldMapScene['displayUnit'],
      abstractUnitsPerMeter: input['abstractUnitsPerMeter'],
    },
  };
}

import type {
  GenerateSceneRequest,
  SceneObject,
  TerrainSnapshot,
  TerrainV2Result,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { emptyScene, validateScene } from './scene-validation';
import { defaultLayers } from './scene-commands';
import { makeSceneObject } from './scene-construction';
import { resolveObject, transformPoint } from './scene-spatial';
import { restoreTerrain } from './terrain-snapshot';
import { failure } from './terrain-validation';
export function generationId(seed: string, label: string): string {
  const hash = (salt: number): string => {
    let value = (2166136261 ^ salt) >>> 0;
    for (const c of `${seed}:${label}`) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
    return (value >>> 0).toString(16).padStart(8, '0');
  };
  const h = [0, 1, 2, 3].map(hash).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export function replacementIds(snapshot: TerrainSnapshot, request: GenerateSceneRequest): string[] {
  if (request.mode !== 'REPLACE_REGION') return [];
  const scene = snapshot.scene ?? emptyScene(),
    c = snapshot.terrain.coordinates,
    r = request.targetRegion;
  const doc = restoreTerrain(snapshot);
  if (!doc.ok) return [];
  const minE = c.originEast + r.minX * c.spacingEast,
    maxE = c.originEast + r.maxX * c.spacingEast,
    minN = c.originNorth + r.minY * c.spacingNorth,
    maxN = c.originNorth + r.maxY * c.spacingNorth;
  const selected = new Set<string>();
  for (const o of scene.objects.filter((o) => o.parentId === null)) {
    const t = resolveObject(scene, o, doc.value).transform;
    const points = o.geometry.points.length
      ? o.geometry.points
      : [
          { east: -o.geometry.width / 2, north: -o.geometry.depth / 2 },
          { east: o.geometry.width / 2, north: o.geometry.depth / 2 },
        ];
    const world = points.map((p) => transformPoint(p, t)),
      margin = o.geometry.type === 'PATH' ? (o.geometry.width * t.scale) / 2 : 0;
    if (
      Math.max(...world.map((p) => p.east)) + margin >= minE &&
      Math.min(...world.map((p) => p.east)) - margin <= maxE &&
      Math.max(...world.map((p) => p.north)) + margin >= minN &&
      Math.min(...world.map((p) => p.north)) - margin <= maxN
    )
      selected.add(o.id);
  }
  for (let depth = 0; depth < 16; depth++)
    for (const o of scene.objects) if (o.parentId && selected.has(o.parentId)) selected.add(o.id);
  return [...selected].sort();
}
export function offlineScene(
  snapshot: TerrainSnapshot,
  request: GenerateSceneRequest,
): TerrainV2Result<{
  scene: WorldMapScene;
  generatedObjectIds: string[];
  replacedObjectIds: string[];
}> {
  const old = snapshot.scene ?? emptyScene(),
    seed = JSON.stringify([request.requestId, request.scope, request.seed, request.prompt]);
  const layers = defaultLayers(
    Array.from({ length: 7 }, (_, i) => generationId(seed, `layer:${i}`)),
  ).layers;
  const availableLayers = layers.filter(
    (l) => !old.layers.some((o) => o.category === l.category && !o.locked),
  );
  const layerId = (category: (typeof layers)[number]['category']): string =>
    old.layers.find((l) => l.category === category && !l.locked)?.id ??
    layers.find((l) => l.category === category)?.id ??
    '';
  const c = snapshot.terrain.coordinates,
    r = request.targetRegion,
    w = (r.maxX - r.minX) * c.spacingEast,
    h = (r.maxY - r.minY) * c.spacingNorth;
  const minE = c.originEast + r.minX * c.spacingEast,
    minN = c.originNorth + r.minY * c.spacingNorth,
    u = Math.min(w, h) / 64;
  if (!(u > 0)) return failure('INVALID_CONTRACT', 'Generation region requires positive area');
  const objects: SceneObject[] = [];
  const category = (kind: SceneObject['kind']): (typeof layers)[number]['category'] =>
    kind === 'ROAD'
      ? 'ROADS'
      : kind === 'RIVER' || kind === 'LAKE'
        ? 'WATER'
        : ['BUILDING', 'FLOOR', 'ROOM'].includes(kind)
          ? 'BUILDINGS'
          : kind === 'FURNITURE'
            ? 'FURNITURE'
            : kind === 'TREE'
              ? 'VEGETATION'
              : 'OBSTACLES';
  const root = (kind: SceneObject['kind'], label: string, x: number, y: number): SceneObject => {
    const o = makeSceneObject(generationId(seed, label), layerId(category(kind)), kind, {
      east: minE + x * w,
      north: minN + y * h,
    });
    o.name = `Offline ${label}`;
    o.geometry = { ...o.geometry, width: 2 * u, depth: 2 * u, height: 2 * u, points: [] };
    if (kind === 'BUILDING' || kind === 'LAKE')
      o.geometry = {
        ...o.geometry,
        type: 'POLYGON',
        points: [
          { east: -4 * u, north: -3 * u },
          { east: 4 * u, north: -3 * u },
          { east: 4 * u, north: 3 * u },
          { east: -4 * u, north: 3 * u },
        ],
        width: 8 * u,
        depth: 6 * u,
        height: kind === 'BUILDING' ? 8 * u : 0.3 * u,
      };
    if (kind === 'TREE') o.geometry = { ...o.geometry, height: 6 * u };
    objects.push(o);
    return o;
  };
  const allowed = (kind: SceneObject['kind']): boolean => request.allowedElements.includes(kind);
  for (const kind of ['ROAD', 'RIVER'] as const)
    if (allowed(kind)) {
      const o = root(
        kind,
        kind.toLowerCase(),
        kind === 'ROAD' ? 0.5 : 0.7,
        kind === 'ROAD' ? 0.28 : 0.5,
      );
      o.geometry = {
        ...o.geometry,
        type: 'PATH',
        width: 3 * u,
        height: 0.2 * u,
        curved: true,
        points:
          kind === 'ROAD'
            ? [
                { east: -w * 0.4, north: 0 },
                { east: 0, north: h * 0.03 },
                { east: w * 0.4, north: 0 },
              ]
            : [
                { east: 0, north: -h * 0.4 },
                { east: -w * 0.04, north: 0 },
                { east: w * 0.02, north: h * 0.4 },
              ],
      };
      o.transform.up = kind === 'RIVER' ? u : 0.05 * u;
    }
  if (allowed('LAKE')) {
    const lake = root('LAKE', 'lake', 0.76, 0.78);
    lake.transform.up = 0.7 * u;
  }
  if (allowed('BUILDING'))
    for (let i = 0; i < (/village|town|村|镇/i.test(request.prompt) ? 2 : 1); i++) {
      const building = root('BUILDING', `building ${i + 1}`, i ? 0.48 : 0.28, 0.55);
      if (allowed('FLOOR'))
        for (let floorIndex = 0; floorIndex < 2; floorIndex++) {
          const floor: SceneObject = {
            ...building,
            id: generationId(seed, `floor:${i}:${floorIndex}`),
            name: `Floor ${floorIndex + 1}`,
            kind: 'FLOOR',
            parentId: building.id,
            anchor: 'FIXED_WORLD',
            transform: { east: 0, north: 0, up: floorIndex * 4 * u, rotation: 0, scale: 1 },
            geometry: { ...building.geometry, height: 0.2 * u },
          };
          objects.push(floor);
          if (allowed('ROOM')) {
            const room: SceneObject = {
              ...floor,
              id: generationId(seed, `room:${i}:${floorIndex}`),
              name: `Room ${floorIndex + 1}`,
              kind: 'ROOM',
              parentId: floor.id,
              transform: { ...floor.transform, up: 0.2 * u },
              geometry: { ...floor.geometry, height: 3.6 * u },
            };
            objects.push(room);
            if (allowed('FURNITURE'))
              objects.push({
                ...room,
                id: generationId(seed, `furniture:${i}:${floorIndex}`),
                name: 'Editable furniture placeholder',
                kind: 'FURNITURE',
                layerId: layerId('FURNITURE'),
                parentId: room.id,
                transform: { east: 0, north: 0, up: 0, rotation: 0, scale: 1 },
                geometry: {
                  type: 'BOX',
                  points: [],
                  width: u,
                  depth: u,
                  height: 0.8 * u,
                  curved: false,
                },
              });
          }
        }
    }
  for (const [kind, count] of [
    ['TREE', 5],
    ['OBSTACLE', 2],
    ['FENCE', 1],
    ['MODEL', 1],
  ] as const)
    if (allowed(kind))
      for (let i = 0; i < count; i++)
        root(
          kind,
          `${kind.toLowerCase()} ${i + 1}`,
          0.12 + (i % 3) * 0.17,
          0.82 - Math.floor(i / 3) * 0.16,
        );
  const replacedObjectIds = replacementIds(snapshot, request),
    remove = new Set(replacedObjectIds);
  if (
    old.objects.some(
      (o) => remove.has(o.id) && old.layers.some((l) => l.id === o.layerId && l.locked),
    )
  )
    return failure('INVALID_COMMAND', 'Replacement would remove locked content');
  const usedLayers = new Set(objects.map((o) => o.layerId));
  if (request.allowedElements.includes('TERRAIN')) usedLayers.add(layerId('TERRAIN'));
  const generatedLayers = availableLayers.filter((l) => usedLayers.has(l.id));
  if (
    objects.length > request.budgets.maxObjects ||
    generatedLayers.length > request.budgets.maxLayers
  )
    return failure('ALLOCATION_LIMIT', 'Offline semantic scene exceeds requested budgets');
  if (
    objects.some((o) => old.objects.some((p) => p.id === o.id)) ||
    generatedLayers.some((l) => old.layers.some((p) => p.id === l.id))
  )
    return failure(
      'INVALID_COMMAND',
      'Generation request IDs already exist; use a fresh request ID',
    );
  const scene = validateScene({
    ...old,
    layers: [...old.layers, ...generatedLayers],
    objects: [...old.objects.filter((o) => !remove.has(o.id)), ...objects],
  });
  return scene.ok
    ? {
        ok: true,
        value: {
          scene: scene.value,
          generatedObjectIds: objects.map((o) => o.id),
          replacedObjectIds,
        },
      }
    : scene;
}

import type {
  SceneObject,
  ScenePoint,
  TerrainSnapshot,
  TerrainSampleChange,
  TerrainV2Result,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { restoreTerrain, captureTerrain } from './terrain-snapshot';
import { planSceneCommand, type SceneCommand } from './scene-commands';
import { failure } from './terrain-validation';
import { resolveObject, pathPoints, transformPoint, pointInPolygon } from './scene-spatial';
export function makeSceneObject(
  id: string,
  layerId: string,
  kind: SceneObject['kind'],
  point: ScenePoint,
): SceneObject {
  return {
    id,
    layerId,
    kind,
    name: kind,
    parentId: null,
    anchor: 'FOLLOW_TERRAIN',
    transform: { ...point, up: 0, rotation: 0, scale: 1 },
    geometry: {
      type:
        kind === 'ROAD' || kind === 'RIVER'
          ? 'PATH'
          : kind === 'BUILDING' || kind === 'LAKE'
            ? 'POLYGON'
            : 'BOX',
      points:
        kind === 'ROAD' || kind === 'RIVER'
          ? [
              { east: 0, north: 0 },
              { east: 20, north: 0 },
            ]
          : kind === 'BUILDING' || kind === 'LAKE'
            ? [
                { east: -5, north: -4 },
                { east: 5, north: -4 },
                { east: 5, north: 4 },
                { east: -5, north: 4 },
              ]
            : [],
      width: kind === 'RIVER' ? 5 : 3,
      depth: 3,
      height: kind === 'BUILDING' ? 9 : kind === 'TREE' ? 6 : 1,
      curved: false,
    },
    color:
      kind === 'ROAD'
        ? '#766451'
        : kind === 'RIVER' || kind === 'LAKE'
          ? '#408ab8'
          : kind === 'TREE'
            ? '#408149'
            : '#c4ab86',
  };
}
function lineDistance(p: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  const dx = b.east - a.east,
    dy = b.north - a.north,
    t = Math.max(
      0,
      Math.min(1, ((p.east - a.east) * dx + (p.north - a.north) * dy) / (dx * dx + dy * dy || 1)),
    );
  return Math.hypot(p.east - a.east - t * dx, p.north - a.north - t * dy);
}
/** Water/road creation and terrain grading/carving are one complete snapshot proposal. */
export function previewConstruction(
  snapshot: TerrainSnapshot,
  object: SceneObject,
  terrainMode: 'NONE' | 'GRADE' | 'CARVE',
  depth: number,
): TerrainV2Result<TerrainSnapshot> {
  if (
    !Number.isFinite(depth) ||
    depth < 0 ||
    depth > 10000 ||
    !['NONE', 'GRADE', 'CARVE'].includes(terrainMode)
  )
    return failure('INVALID_COMMAND', 'Invalid terrain construction mode/depth');
  const sceneResult = planSceneCommand(snapshot, { kind: 'PUT_OBJECT', object });
  if (!sceneResult.ok || terrainMode === 'NONE') return sceneResult;
  const doc = restoreTerrain(snapshot);
  if (!doc.ok) return doc;
  const scene = sceneResult.value.scene;
  if (!scene) return failure('INVALID_COMMAND', 'Scene missing');
  const resolved = resolveObject(scene, object, doc.value);
  if (resolved.status !== 'VALID') return failure('NO_DATA', 'Unresolved construction anchor');
  const points = pathPoints(object).map((p) => transformPoint(p, resolved.transform)),
    width = object.geometry.width * resolved.transform.scale;
  if (points.length < 2) return failure('INVALID_COMMAND', 'Construction needs a path or polygon');
  const d = doc.value.describe(),
    b = d.bounds,
    c = d.coordinates;
  const minX = Math.max(
      b.minX,
      Math.floor((Math.min(...points.map((p) => p.east)) - width - c.originEast) / c.spacingEast),
    ),
    maxX = Math.min(
      b.maxX,
      Math.ceil((Math.max(...points.map((p) => p.east)) + width - c.originEast) / c.spacingEast),
    );
  const minY = Math.max(
      b.minY,
      Math.floor(
        (Math.min(...points.map((p) => p.north)) - width - c.originNorth) / c.spacingNorth,
      ),
    ),
    maxY = Math.min(
      b.maxY,
      Math.ceil((Math.max(...points.map((p) => p.north)) + width - c.originNorth) / c.spacingNorth),
    );
  if ((maxX - minX + 1) * (maxY - minY + 1) > 16384)
    return failure('ALLOCATION_LIMIT', 'Construction sample footprint budget');
  const changes: TerrainSampleChange[] = [];
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const p = {
        east: c.originEast + x * c.spacingEast,
        north: c.originNorth + y * c.spacingNorth,
      };
      let inside = object.geometry.type === 'POLYGON' && pointInPolygon(p, points),
        distance = Infinity;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          bb = points[i];
        if (a && bb) distance = Math.min(distance, lineDistance(p, a, bb));
      }
      inside ||= distance <= width / 2;
      if (!inside) continue;
      const old = doc.value.readSample(x, y);
      if (old.status !== 'VALID') return failure('NO_DATA', 'Construction crosses missing terrain');
      const h = Math.fround(
        terrainMode === 'GRADE'
          ? resolved.transform.up
          : Math.min(old.elevation, resolved.transform.up - depth),
      );
      if (!Number.isFinite(h)) return failure('INVALID_COMMAND', 'Construction elevation overflow');
      if (!Object.is(h, old.elevation))
        changes.push({
          x,
          y,
          before: { valid: true, elevation: old.elevation },
          after: { valid: true, elevation: h },
        });
    }
  const applied = doc.value.applyPatch(
    { schemaVersion: d.schemaVersion, identity: d.identity, changes },
    d.draftRevision,
  );
  if (!applied.ok) return applied;
  return { ok: true, value: { ...captureTerrain(doc.value), scene } };
}
export function buildingInteriors(
  building: SceneObject,
  floors: number,
  ids: readonly string[],
): TerrainV2Result<SceneCommand> {
  if (
    building.kind !== 'BUILDING' ||
    !Number.isSafeInteger(floors) ||
    floors < 1 ||
    floors > 128 ||
    ids.length !== floors * 2
  )
    return failure('INVALID_COMMAND', 'Building floor count/IDs invalid');
  const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = [
    { kind: 'PUT_OBJECT', object: building },
  ];
  for (let i = 0; i < floors; i++) {
    const floorId = ids[i * 2] ?? '',
      roomId = ids[i * 2 + 1] ?? '',
      height = building.geometry.height / floors;
    const floor = {
      ...building,
      id: floorId,
      name: `Floor ${i + 1}`,
      kind: 'FLOOR' as const,
      parentId: building.id,
      anchor: 'FIXED_WORLD' as const,
      transform: { east: 0, north: 0, up: i * height, rotation: 0, scale: 1 },
      geometry: { ...building.geometry, height: 0.2 },
    };
    const room = {
      ...floor,
      id: roomId,
      name: `Room ${i + 1}`,
      kind: 'ROOM' as const,
      parentId: floorId,
      transform: { east: 0, north: 0, up: 0.2, rotation: 0, scale: 1 },
      geometry: { ...building.geometry, height: height - 0.2 },
    };
    commands.push({ kind: 'PUT_OBJECT', object: floor }, { kind: 'PUT_OBJECT', object: room });
  }
  return { ok: true, value: { kind: 'BATCH', commands } };
}
export function visibleSceneObjects(
  scene: WorldMapScene,
  cutawayBuilding: string | null,
  selectedFloor: string | null,
): SceneObject[] {
  return scene.objects
    .filter((o) => scene.layers.find((l) => l.id === o.layerId)?.visible)
    .filter((o) => {
      if (!cutawayBuilding) return true;
      if (o.id === cutawayBuilding) return false;
      if (o.kind === 'FLOOR' && o.parentId === cutawayBuilding)
        return !selectedFloor || o.id === selectedFloor;
      if (o.kind === 'ROOM' && selectedFloor) return o.parentId === selectedFloor;
      if (o.kind === 'FURNITURE' && selectedFloor)
        return scene.objects.find((room) => room.id === o.parentId)?.parentId === selectedFloor;
      return true;
    });
}

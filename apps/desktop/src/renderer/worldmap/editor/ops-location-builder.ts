/**
 * Atomic AI Story-Location Architect: builds a complete multi-layer 3D world-map address
 * (terrain patches, roads, waters, courtyards/plazas, buildings with subdivided floors/rooms/furniture,
 * enclosure fences/walls, semantic landmarks, individual trees, and deterministic groves) in one
 * undoable revision so the AI assistant can recreate a full story setting from script & scene data.
 */
import {
  buildingInteriors,
  defaultLayers,
  makeSceneObject,
  planSceneCommand,
  polygonValid,
  previewConstruction,
  previewControlPointConstraint,
  type SceneCommand,
} from '@hairuibo/world-map-core';
import type {
  SceneLayer,
  SceneObject,
  ScenePoint,
  TerrainIndexBounds,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import type { WorldEditor } from './WorldEditor';
import { KIND_LAYER, LAYER_CATEGORY, type AtmospherePreset, type LayerKey } from './types';

export interface BlueprintPoint {
  readonly east: number;
  readonly north: number;
}

export interface TerrainPatchSpec {
  readonly east: number;
  readonly north: number;
  readonly elevation: number;
  readonly radius?: number;
}

export interface RoadBlueprint {
  readonly name: string;
  readonly points: readonly BlueprintPoint[];
  readonly width?: number;
  readonly curved?: boolean;
  readonly color?: string;
  readonly gradeTerrain?: boolean;
}

export interface WaterBlueprint {
  readonly name: string;
  readonly kind: 'RIVER' | 'LAKE';
  readonly points: readonly BlueprintPoint[];
  readonly width?: number;
  readonly elevation?: number;
  readonly depth?: number;
  readonly color?: string;
  readonly carveTerrain?: boolean;
}

export interface PlazaBlueprint {
  readonly name: string;
  readonly centerEast: number;
  readonly centerNorth: number;
  readonly width: number;
  readonly depth: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly color?: string;
}

export interface FurnitureBlueprint {
  readonly name: string;
  readonly eastOffset?: number;
  readonly northOffset?: number;
  readonly up?: number;
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly color?: string;
}

export interface RoomBlueprint {
  readonly name: string;
  readonly floor?: number;
  readonly eastOffset?: number;
  readonly northOffset?: number;
  readonly width?: number;
  readonly depth?: number;
  readonly color?: string;
  readonly furniture?: readonly FurnitureBlueprint[];
}

export interface BuildingBlueprint {
  readonly name: string;
  readonly centerEast: number;
  readonly centerNorth: number;
  readonly width?: number;
  readonly depth?: number;
  readonly points?: readonly BlueprintPoint[];
  readonly height?: number;
  readonly floors?: number;
  readonly rotation?: number;
  readonly color?: string;
  readonly shellOnly?: boolean;
  readonly rooms?: readonly RoomBlueprint[];
}

export interface FenceBlueprint {
  readonly name: string;
  readonly points: readonly BlueprintPoint[];
  readonly height?: number;
  readonly thickness?: number;
  readonly color?: string;
}

export interface LandmarkBlueprint {
  readonly name: string;
  readonly east: number;
  readonly north: number;
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly color?: string;
}

export interface TreeBlueprint {
  readonly name?: string;
  readonly east: number;
  readonly north: number;
  readonly variant?: 'broadleaf' | 'pine' | 'blossom' | 'willow';
  readonly height?: number;
  readonly spread?: number;
  readonly color?: string;
}

export interface GroveBlueprint {
  readonly centerEast: number;
  readonly centerNorth: number;
  readonly radius: number;
  readonly count: number;
  readonly variant?: 'broadleaf' | 'pine' | 'blossom' | 'willow';
  readonly minHeight?: number;
  readonly maxHeight?: number;
  readonly color?: string;
}

export interface LocationBlueprint {
  readonly clearExisting?: boolean;
  readonly atmosphere?: AtmospherePreset;
  readonly terrainPatches?: readonly TerrainPatchSpec[];
  readonly roads?: readonly RoadBlueprint[];
  readonly waters?: readonly WaterBlueprint[];
  readonly plazas?: readonly PlazaBlueprint[];
  readonly buildings?: readonly BuildingBlueprint[];
  readonly fences?: readonly FenceBlueprint[];
  readonly landmarks?: readonly LandmarkBlueprint[];
  readonly trees?: readonly TreeBlueprint[];
  readonly groves?: readonly GroveBlueprint[];
  readonly focus?: {
    readonly east: number;
    readonly north: number;
    readonly extent?: number;
  };
}

export interface LocationBuildSummary {
  readonly applied: boolean;
  readonly revision: number;
  readonly buildingCount: number;
  readonly floorCount: number;
  readonly roomCount: number;
  readonly furnitureCount: number;
  readonly roadCount: number;
  readonly waterCount: number;
  readonly landscapeCount: number;
  readonly atmosphere: AtmospherePreset;
}

const MAX_BATCH_OBJECTS = 3200;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

function cleanName(raw: string | undefined, fallback: string): string {
  const s = (raw ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!s) return fallback;
  return s.slice(0, 80);
}

function cleanColor(raw: string | undefined, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw.trim())) return raw.trim();
  return fallback;
}

function seededPrng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointInPoly(p: ScenePoint, poly: readonly ScenePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (!a || !b) continue;
    if (
      a.north > p.north !== b.north > p.north &&
      p.east < ((b.east - a.east) * (p.north - a.north)) / (b.north - a.north) + a.east
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function polyBounds(pts: readonly ScenePoint[]): {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
  cx: number;
  cn: number;
} {
  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const p of pts) {
    minE = Math.min(minE, p.east);
    maxE = Math.max(maxE, p.east);
    minN = Math.min(minN, p.north);
    maxN = Math.max(maxN, p.north);
  }
  return {
    minE,
    maxE,
    minN,
    maxN,
    cx: (minE + maxE) / 2,
    cn: (minN + maxN) / 2,
  };
}

function clampRectIntoPolygon(
  floorPts: readonly ScenePoint[],
  offsetEast: number,
  offsetNorth: number,
  reqWidth: number,
  reqDepth: number,
): ScenePoint[] {
  const b = polyBounds(floorPts);
  const maxW = Math.max(0.8, b.maxE - b.minE - 0.1);
  const maxD = Math.max(0.8, b.maxN - b.minN - 0.1);
  const w = clamp(reqWidth, 0.8, maxW);
  const d = clamp(reqDepth, 0.8, maxD);
  const halfW = w / 2;
  const halfD = d / 2;
  const cx = clamp(b.cx + offsetEast, b.minE + halfW + 0.05, b.maxE - halfW - 0.05);
  const cn = clamp(b.cn + offsetNorth, b.minN + halfD + 0.05, b.maxN - halfD - 0.05);

  let corners: ScenePoint[] = [
    { east: cx - halfW, north: cn - halfD },
    { east: cx + halfW, north: cn - halfD },
    { east: cx + halfW, north: cn + halfD },
    { east: cx - halfW, north: cn + halfD },
  ];

  // If the floor polygon is non-rectangular (e.g. L-shape), shrink toward floor center until valid
  for (let step = 0; step < 6; step++) {
    if (corners.every((pt) => pointInPoly(pt, floorPts))) return corners;
    corners = corners.map((pt) => ({
      east: b.cx + (pt.east - b.cx) * 0.72,
      north: b.cn + (pt.north - b.cn) * 0.72,
    }));
  }
  return floorPts.map((pt) => ({ ...pt }));
}

function furnitureDefaults(name: string): { width: number; depth: number; height: number; color: string } {
  if (/病床|无菌/i.test(name)) return { width: 1.2, depth: 2.1, height: 0.9, color: '#e2e8f0' };
  if (/床|榻|bed/i.test(name)) return { width: 1.8, depth: 2.1, height: 0.75, color: '#a16207' };
  if (/会议桌|审判台/i.test(name)) return { width: 3.4, depth: 1.5, height: 0.8, color: '#475569' };
  if (/灶|厨|炉|水池|洗手|stove|sink/i.test(name)) return { width: 2.4, depth: 0.9, height: 0.9, color: '#cbd5e1' };
  if (/楼梯|台阶|stair/i.test(name)) return { width: 1.4, depth: 2.8, height: 2.2, color: '#78350f' };
  if (/画架|画板|easel/i.test(name)) return { width: 0.9, depth: 0.9, height: 1.75, color: '#92400e' };
  if (/大提琴|谱架|琴|cello|music/i.test(name)) return { width: 0.75, depth: 0.7, height: 1.35, color: '#7c2d12' };
  if (/沙|长椅|长凳|couch|sofa|bench/i.test(name)) return { width: 2.1, depth: 0.8, height: 0.85, color: '#64748b' };
  if (/桌|台|案|desk|table/i.test(name)) return { width: 1.4, depth: 0.9, height: 0.78, color: '#78350f' };
  if (/电闸|配电|电表/i.test(name)) return { width: 0.9, depth: 0.45, height: 1.4, color: '#64748b' };
  if (/垃圾桶|bin/i.test(name)) return { width: 0.45, depth: 0.45, height: 0.65, color: '#475569' };
  if (/柜|架|橱|箱|cabinet|shelf|wardrobe/i.test(name)) return { width: 1.4, depth: 0.5, height: 1.9, color: '#713f12' };
  if (/椅|凳|chair|stool/i.test(name)) return { width: 0.65, depth: 0.65, height: 0.9, color: '#92400e' };
  if (/风扇|录音|电脑|fan|lamp/i.test(name)) return { width: 0.55, depth: 0.55, height: 1.1, color: '#334155' };
  return { width: 1.0, depth: 0.9, height: 0.9, color: '#854d0e' };
}

function layerMapFrom(layers: readonly SceneLayer[]): Map<LayerKey, string> {
  const out = new Map<LayerKey, string>();
  const entries: LayerKey[] = ['terrain', 'water', 'road', 'building', 'veg', 'obstacle', 'furn'];
  for (const key of entries) {
    const found = layers.find((l) => l.category === LAYER_CATEGORY[key]);
    if (found) out.set(key, found.id);
  }
  return out;
}

function worldBoundsInfo(ed: WorldEditor) {
  const d = ed.document.describe();
  const c = d.coordinates;
  const minE = c.originEast + d.bounds.minX * c.spacingEast;
  const maxE = c.originEast + d.bounds.maxX * c.spacingEast;
  const minN = c.originNorth + d.bounds.minY * c.spacingNorth;
  const maxN = c.originNorth + d.bounds.maxY * c.spacingNorth;
  const clampPt = (p: BlueprintPoint): ScenePoint => ({
    east: clamp(p.east, minE + 0.5, maxE - 0.5),
    north: clamp(p.north, minN + 0.5, maxN - 0.5),
  });
  return { d, c, minE, maxE, minN, maxN, clampPt };
}

function ensureNonDegeneratePoly(pts: readonly ScenePoint[], fallbackCenter: ScenePoint): ScenePoint[] {
  if (pts.length >= 3 && polygonValid(pts)) return [...pts];
  const r = 10;
  return [
    { east: fallbackCenter.east - r, north: fallbackCenter.north - r * 0.7 },
    { east: fallbackCenter.east + r, north: fallbackCenter.north - r * 0.7 },
    { east: fallbackCenter.east + r, north: fallbackCenter.north + r * 0.7 },
    { east: fallbackCenter.east - r, north: fallbackCenter.north + r * 0.7 },
  ];
}

export async function applyLocationBlueprint(
  ed: WorldEditor,
  blueprint: LocationBlueprint,
): Promise<LocationBuildSummary> {
  if (ed.readOnly) throw new Error('当前地图是只读的，无法构建场景。');

  let buildingCount = 0;
  let floorCount = 0;
  let roomCount = 0;
  let furnitureCount = 0;
  let roadCount = 0;
  let waterCount = 0;
  let landscapeCount = 0;
  const boundsPts: ScenePoint[] = [];

  const ok = await ed.execute('构建 3D 故事场景', async () => {
    let snapshot: TerrainSnapshot = await ed.session.snapshot();
    const baseScene =
      snapshot.scene ?? defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
    if (!snapshot.scene) {
      snapshot = {
        ...snapshot,
        scene: baseScene,
      };
    }

    const layerMap = layerMapFrom(baseScene.layers);
    const layerOf = (kind: SceneObject['kind']): string =>
      layerMap.get(KIND_LAYER[kind]) ?? baseScene.layers[0]!.id;

    const { d, c, minE, maxE, minN, maxN, clampPt } = worldBoundsInfo(ed);

    // 1. Sculpt gentle hills/plains/mounds first so buildings/trees sit on updated elevation
    if (blueprint.terrainPatches?.length) {
      const byRadius = new Map<number, { east: number; north: number; elevation: number }[]>();
      for (const patch of blueprint.terrainPatches.slice(0, 64)) {
        if (
          !Number.isFinite(patch.east) ||
          !Number.isFinite(patch.north) ||
          !Number.isFinite(patch.elevation)
        )
          continue;
        const radius = clamp(patch.radius ?? 45, 5, Math.max(maxE - minE, maxN - minN));
        const p = clampPt(patch);
        const rx = c.originEast + Math.round((p.east - c.originEast) / c.spacingEast) * c.spacingEast;
        const rn = c.originNorth + Math.round((p.north - c.originNorth) / c.spacingNorth) * c.spacingNorth;
        byRadius.set(radius, [...(byRadius.get(radius) ?? []), { east: rx, north: rn, elevation: patch.elevation }]);
      }
      for (const [radius, points] of byRadius) {
        const region: TerrainIndexBounds = {
          minX: Math.max(
            d.bounds.minX,
            Math.floor((Math.min(...points.map((p) => p.east)) - radius - c.originEast) / c.spacingEast),
          ),
          maxX: Math.min(
            d.bounds.maxX,
            Math.ceil((Math.max(...points.map((p) => p.east)) + radius - c.originEast) / c.spacingEast),
          ),
          minY: Math.max(
            d.bounds.minY,
            Math.floor((Math.min(...points.map((p) => p.north)) - radius - c.originNorth) / c.spacingNorth),
          ),
          maxY: Math.min(
            d.bounds.maxY,
            Math.ceil((Math.max(...points.map((p) => p.north)) + radius - c.originNorth) / c.spacingNorth),
          ),
        };
        const shaped = previewControlPointConstraint(snapshot, { region, points, radius });
        if (!shaped.ok) return { ok: false, message: shaped.error.message };
        snapshot = shaped.value;
      }
    }

    const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = [];
    const constructions: { object: SceneObject; mode: 'GRADE' | 'CARVE'; depth: number }[] = [];
    const occupiedFootprints: { east: number; north: number; radius: number }[] = [];
    let addedObjects = 0;

    if (blueprint.clearExisting && snapshot.scene) {
      for (const obj of snapshot.scene.objects) {
        if (obj.parentId === null) {
          commands.push({ kind: 'DELETE_SUBTREE', id: obj.id });
        }
      }
    }

    const pushObject = (object: SceneObject): boolean => {
      if (addedObjects >= MAX_BATCH_OBJECTS) return false;
      commands.push({ kind: 'PUT_OBJECT', object });
      addedObjects++;
      return true;
    };

    // 2. Plazas / courtyards
    for (const pl of blueprint.plazas ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const pos = clampPt({ east: pl.centerEast, north: pl.centerNorth });
      const obj = makeSceneObject(crypto.randomUUID(), layerOf('OBSTACLE'), 'OBSTACLE', pos);
      obj.name = cleanName(pl.name, '广场院坪');
      obj.color = cleanColor(pl.color, '#cbd5e1');
      obj.transform = { ...obj.transform, rotation: Number.isFinite(pl.rotation) ? pl.rotation! : 0 };
      obj.geometry = {
        type: 'BOX',
        points: [],
        width: clamp(pl.width, 2, 420),
        depth: clamp(pl.depth, 2, 420),
        height: clamp(pl.height ?? 0.25, 0.08, 0.4),
        curved: false,
      };
      if (pushObject(obj)) {
        landscapeCount++;
        boundsPts.push(pos);
      }
    }

    // 3. Roads
    for (const r of blueprint.roads ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const worldPts = r.points.map(clampPt);
      if (worldPts.length < 2) continue;
      const origin = worldPts[0]!;
      const localPts = worldPts.map((p) => ({ east: p.east - origin.east, north: p.north - origin.north }));
      const width = clamp(r.width ?? 8, 1.5, 45);
      const obj = makeSceneObject(crypto.randomUUID(), layerOf('ROAD'), 'ROAD', origin);
      obj.name = cleanName(r.name, `道路 ${roadCount + 1}`);
      obj.color = cleanColor(r.color, '#766451');
      obj.geometry = {
        type: 'PATH',
        points: localPts,
        width,
        depth: width,
        height: 0.25,
        curved: r.curved !== false,
      };
      boundsPts.push(...worldPts);
      roadCount++;
      if (r.gradeTerrain) {
        constructions.push({ object: obj, mode: 'GRADE', depth: 0 });
      } else {
        pushObject(obj);
      }
    }

    // 4. Waters (rivers & lakes)
    for (const w of blueprint.waters ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const worldPts = w.points.map(clampPt);
      if (worldPts.length < 2) continue;
      const center = worldPts[0]!;
      if (w.kind === 'LAKE') {
        const poly = ensureNonDegeneratePoly(worldPts, center);
        const pb = polyBounds(poly);
        const origin = { east: pb.cx, north: pb.cn };
        const localPoly = poly.map((p) => ({ east: p.east - origin.east, north: p.north - origin.north }));
        const obj = makeSceneObject(crypto.randomUUID(), layerOf('LAKE'), 'LAKE', origin);
        obj.name = cleanName(w.name, `湖泊 ${waterCount + 1}`);
        obj.color = cleanColor(w.color, '#256fa3');
        if (Number.isFinite(w.elevation)) {
          obj.anchor = 'FIXED_WORLD';
          obj.transform = { ...obj.transform, up: w.elevation! };
        }
        obj.geometry = {
          type: 'POLYGON',
          points: localPoly,
          width: Math.max(4, pb.maxE - pb.minE),
          depth: Math.max(4, pb.maxN - pb.minN),
          height: 0.4,
          curved: false,
        };
        occupiedFootprints.push({
          east: origin.east,
          north: origin.north,
          radius: Math.hypot(pb.maxE - pb.minE, pb.maxN - pb.minN) / 2,
        });
        boundsPts.push(origin);
        waterCount++;
        if (w.carveTerrain) {
          constructions.push({ object: obj, mode: 'CARVE', depth: clamp(w.depth ?? 2.2, 0.5, 25) });
        } else {
          pushObject(obj);
        }
      } else {
        const localPts = worldPts.map((p) => ({ east: p.east - center.east, north: p.north - center.north }));
        const width = clamp(w.width ?? 10, 1.5, 180);
        const obj = makeSceneObject(crypto.randomUUID(), layerOf('RIVER'), 'RIVER', center);
        obj.name = cleanName(w.name, `河流 ${waterCount + 1}`);
        obj.color = cleanColor(w.color, '#2e7fb8');
        if (Number.isFinite(w.elevation)) {
          obj.anchor = 'FIXED_WORLD';
          obj.transform = { ...obj.transform, up: w.elevation! };
        }
        obj.geometry = {
          type: 'PATH',
          points: localPts,
          width,
          depth: width,
          height: 0.3,
          curved: true,
        };
        boundsPts.push(...worldPts);
        waterCount++;
        if (w.carveTerrain) {
          constructions.push({ object: obj, mode: 'CARVE', depth: clamp(w.depth ?? 2.0, 0.5, 25) });
        } else {
          pushObject(obj);
        }
      }
    }

    // 5. Buildings with floors, clamped rooms & furniture
    for (const b of blueprint.buildings ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const anchorPt = clampPt({ east: b.centerEast, north: b.centerNorth });
      let localPoly: ScenePoint[];
      let bw: number;
      let bd: number;

      if (b.points && b.points.length >= 3) {
        const clampedWorld = b.points.map(clampPt);
        const safeWorld = ensureNonDegeneratePoly(clampedWorld, anchorPt);
        const pb = polyBounds(safeWorld);
        anchorPt.east = pb.cx;
        anchorPt.north = pb.cn;
        localPoly = safeWorld.map((p) => ({ east: p.east - anchorPt.east, north: p.north - anchorPt.north }));
        bw = Math.max(2, pb.maxE - pb.minE);
        bd = Math.max(2, pb.maxN - pb.minN);
      } else {
        bw = clamp(b.width ?? 12, 2.5, 180);
        bd = clamp(b.depth ?? 9, 2.5, 180);
        const hw = bw / 2;
        const hd = bd / 2;
        localPoly = [
          { east: -hw, north: -hd },
          { east: hw, north: -hd },
          { east: hw, north: hd },
          { east: -hw, north: hd },
        ];
      }

      const floors = Math.max(1, Math.min(60, Math.round(b.floors ?? Math.max(1, (b.height ?? 6.8) / 3.4))));
      const totalHeight = clamp(b.height ?? floors * 3.4, floors * 2.4, 280);
      const building = makeSceneObject(crypto.randomUUID(), layerOf('BUILDING'), 'BUILDING', anchorPt);
      building.name = cleanName(b.name, `建筑 ${buildingCount + 1}`);
      building.color = cleanColor(b.color, '#9a3412');
      building.transform = {
        ...building.transform,
        rotation: Number.isFinite(b.rotation) ? b.rotation! : 0,
      };
      building.geometry = {
        type: 'POLYGON',
        points: localPoly,
        width: bw,
        depth: bd,
        height: totalHeight,
        curved: false,
      };
      occupiedFootprints.push({
        east: anchorPt.east,
        north: anchorPt.north,
        radius: Math.hypot(bw, bd) / 2 + 2.5,
      });
      boundsPts.push(anchorPt);

      const customRooms = b.rooms ?? [];
      if (b.shellOnly && customRooms.length === 0) {
        if (!pushObject(building)) break;
        buildingCount++;
      } else if (customRooms.length === 0) {
        const ids = Array.from({ length: floors * 2 }, () => crypto.randomUUID());
        const built = buildingInteriors(building, floors, ids);
        if (!built.ok) return { ok: false, message: built.error.message };
        if (built.value.kind === 'BATCH') {
          for (const cmd of built.value.commands) {
            if (cmd.kind === 'PUT_OBJECT') pushObject(cmd.object);
          }
          buildingCount++;
          floorCount += floors;
          roomCount += floors;
        }
      } else {
        if (!pushObject(building)) break;
        buildingCount++;
        const floorH = totalHeight / floors;
        for (let fi = 0; fi < floors; fi++) {
          const floorId = crypto.randomUUID();
          const floorObj: SceneObject = {
            ...building,
            id: floorId,
            name: `${building.name} ${fi + 1}F`,
            kind: 'FLOOR',
            parentId: building.id,
            anchor: 'FIXED_WORLD',
            transform: { east: 0, north: 0, up: fi * floorH, rotation: 0, scale: 1 },
            geometry: { ...building.geometry, height: 0.2 },
          };
          if (!pushObject(floorObj)) break;
          floorCount++;

          const roomsForFloor = customRooms.filter((rm) => clamp(Math.round(rm.floor ?? 1), 1, floors) === fi + 1);
          const roomSpecs: RoomBlueprint[] = roomsForFloor.length
            ? roomsForFloor
            : [{ name: `${fi + 1}F 大空间`, floor: fi + 1 }];

          for (const rmSpec of roomSpecs) {
            const rPts = rmSpec.width || rmSpec.depth || rmSpec.eastOffset || rmSpec.northOffset
              ? clampRectIntoPolygon(
                  localPoly,
                  rmSpec.eastOffset ?? 0,
                  rmSpec.northOffset ?? 0,
                  rmSpec.width ?? bw * 0.45,
                  rmSpec.depth ?? bd * 0.45,
                )
              : localPoly.map((p) => ({ ...p }));
            const rb = polyBounds(rPts);
            const roomHeight = Math.max(2.0, floorH - 0.2);
            const roomId = crypto.randomUUID();
            const roomObj: SceneObject = {
              id: roomId,
              layerId: layerOf('ROOM'),
              kind: 'ROOM',
              name: cleanName(rmSpec.name, `房间 ${roomCount + 1}`),
              parentId: floorId,
              anchor: 'FIXED_WORLD',
              color: cleanColor(rmSpec.color, '#e2e8f0'),
              transform: { east: 0, north: 0, up: 0.2, rotation: 0, scale: 1 },
              geometry: {
                type: 'POLYGON',
                points: rPts,
                width: Math.max(0.8, rb.maxE - rb.minE),
                depth: Math.max(0.8, rb.maxN - rb.minN),
                height: roomHeight,
                curved: false,
              },
            };
            if (!pushObject(roomObj)) break;
            roomCount++;

            for (const fItem of rmSpec.furniture ?? []) {
              const defs = furnitureDefaults(fItem.name);
              const rW = Math.max(0.5, rb.maxE - rb.minE);
              const rD = Math.max(0.5, rb.maxN - rb.minN);
              const fw = clamp(fItem.width ?? defs.width, 0.35, Math.max(0.4, rW - 0.25));
              const fd = clamp(fItem.depth ?? defs.depth, 0.35, Math.max(0.4, rD - 0.25));
              const fh = clamp(fItem.height ?? defs.height, 0.25, Math.max(0.4, roomHeight - 0.15));
              const fUp = clamp(fItem.up ?? 0, 0, Math.max(0, roomHeight - fh));
              let fx = clamp(rb.cx + (fItem.eastOffset ?? 0), rb.minE + 0.2, rb.maxE - 0.2);
              let fn = clamp(rb.cn + (fItem.northOffset ?? 0), rb.minN + 0.2, rb.maxN - 0.2);
              if (!pointInPoly({ east: fx, north: fn }, rPts)) {
                fx = rb.cx;
                fn = rb.cn;
              }
              const furnObj: SceneObject = {
                id: crypto.randomUUID(),
                layerId: layerOf('FURNITURE'),
                kind: 'FURNITURE',
                name: cleanName(fItem.name, '家具'),
                parentId: roomId,
                anchor: 'FIXED_WORLD',
                color: cleanColor(fItem.color, defs.color),
                transform: {
                  east: fx,
                  north: fn,
                  up: fUp,
                  rotation: Number.isFinite(fItem.rotation) ? fItem.rotation! : 0,
                  scale: 1,
                },
                geometry: {
                  type: 'BOX',
                  points: [],
                  width: fw,
                  depth: fd,
                  height: fh,
                  curved: false,
                },
              };
              if (pushObject(furnObj)) furnitureCount++;
            }
          }
        }
      }
    }

    // 6. Fences & courtyard walls
    for (const f of blueprint.fences ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const worldPts = f.points.map(clampPt);
      if (worldPts.length < 2) continue;
      const origin = worldPts[0]!;
      const localPts = worldPts.map((p) => ({ east: p.east - origin.east, north: p.north - origin.north }));
      const thick = clamp(f.thickness ?? 0.6, 0.25, 2.2);
      const wall = makeSceneObject(crypto.randomUUID(), layerOf('FENCE'), 'FENCE', origin);
      wall.name = cleanName(f.name, '院墙');
      wall.color = cleanColor(f.color, '#78716c');
      wall.geometry = {
        type: 'PATH',
        points: localPts,
        width: thick,
        depth: thick,
        height: clamp(f.height ?? 2.1, 0.5, 6),
        curved: false,
      };
      if (pushObject(wall)) {
        landscapeCount++;
        boundsPts.push(...worldPts);
      }
    }

    // 7. Semantic landmarks (gates, streetlamps, wells, pavilions, vehicles, props)
    for (const lm of blueprint.landmarks ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const pos = clampPt({ east: lm.east, north: lm.north });
      const obj = makeSceneObject(crypto.randomUUID(), layerOf('OBSTACLE'), 'OBSTACLE', pos);
      obj.name = cleanName(lm.name, '场景构件');
      obj.color = cleanColor(lm.color, '#64748b');
      obj.transform = { ...obj.transform, rotation: Number.isFinite(lm.rotation) ? lm.rotation! : 0 };
      obj.geometry = {
        type: 'BOX',
        points: [],
        width: clamp(lm.width ?? 2.4, 0.3, 120),
        depth: clamp(lm.depth ?? 2.4, 0.3, 120),
        height: clamp(lm.height ?? 2.8, 0.25, 80),
        curved: false,
      };
      if (pushObject(obj)) {
        landscapeCount++;
        boundsPts.push(pos);
      }
    }

    // 8. Individual trees
    const treeDefaults = (v?: 'broadleaf' | 'pine' | 'blossom' | 'willow') =>
      v === 'pine'
        ? { label: '松树', color: '#2f5e41', h: 7.5 }
        : v === 'blossom'
          ? { label: '花树', color: '#e598b2', h: 5.2 }
          : v === 'willow'
            ? { label: '垂柳', color: '#5a8f52', h: 6.8 }
            : { label: '树', color: '#4d7c4f', h: 6.2 };

    for (const tr of blueprint.trees ?? []) {
      if (addedObjects >= MAX_BATCH_OBJECTS) break;
      const td = treeDefaults(tr.variant);
      const pos = clampPt({ east: tr.east, north: tr.north });
      const obj = makeSceneObject(crypto.randomUUID(), layerOf('TREE'), 'TREE', pos);
      obj.name = cleanName(tr.name, td.label);
      obj.color = cleanColor(tr.color, td.color);
      const spread = clamp(tr.spread ?? 4.2, 1.2, 14);
      obj.geometry = {
        type: 'BOX',
        points: [],
        width: spread,
        depth: spread,
        height: clamp(tr.height ?? td.h, 0.6, 22),
        curved: false,
      };
      if (pushObject(obj)) {
        landscapeCount++;
        boundsPts.push(pos);
      }
    }

    // 9. Deterministic seeded groves (avoids building/lake footprints)
    (blueprint.groves ?? []).forEach((gr, gi) => {
      if (addedObjects >= MAX_BATCH_OBJECTS) return;
      const td = treeDefaults(gr.variant);
      const targetCount = Math.min(160, Math.max(1, Math.round(gr.count)));
      const rad = clamp(gr.radius, 4, 500);
      const rand = seededPrng(Math.round(gr.centerEast * 17 + gr.centerNorth * 31 + gi * 97));
      const minH = clamp(gr.minHeight ?? td.h * 0.78, 2, 20);
      const maxH = clamp(gr.maxHeight ?? td.h * 1.25, minH, 24);
      let placed = 0;
      for (let attempt = 0; attempt < targetCount * 3 && placed < targetCount; attempt++) {
        if (addedObjects >= MAX_BATCH_OBJECTS) break;
        const angle = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * rad;
        const pt = clampPt({
          east: gr.centerEast + Math.cos(angle) * dist,
          north: gr.centerNorth + Math.sin(angle) * dist,
        });
        if (occupiedFootprints.some((occ) => Math.hypot(pt.east - occ.east, pt.north - occ.north) < occ.radius)) {
          continue;
        }
        const h = minH + rand() * (maxH - minH);
        const w = clamp(h * 0.65, 2.2, 10);
        const tree = makeSceneObject(crypto.randomUUID(), layerOf('TREE'), 'TREE', pt);
        tree.name = `${td.label} ${placed + 1}`;
        tree.color = cleanColor(gr.color, td.color);
        tree.transform = { ...tree.transform, rotation: Math.round(rand() * 360) };
        tree.geometry = {
          type: 'BOX',
          points: [],
          width: w,
          depth: w,
          height: h,
          curved: false,
        };
        if (pushObject(tree)) {
          placed++;
          landscapeCount++;
          boundsPts.push(pt);
        }
      }
    });

    if (commands.length > 0) {
      const planned = planSceneCommand(snapshot, { kind: 'BATCH', commands });
      if (!planned.ok) return { ok: false, message: planned.error.message };
      snapshot = planned.value;
    }

    for (const op of constructions) {
      const constructed = previewConstruction(snapshot, op.object, op.mode, op.depth);
      if (constructed.ok) {
        snapshot = constructed.value;
      } else if (constructed.error.code === 'ALLOCATION_LIMIT') {
        const plain = planSceneCommand(snapshot, { kind: 'PUT_OBJECT', object: op.object });
        if (!plain.ok) return { ok: false, message: plain.error.message };
        snapshot = plain.value;
      } else {
        return { ok: false, message: constructed.error.message };
      }
    }

    const restored = await ed.session.restore(ed.session.token(), snapshot);
    if (!restored.ok) return { ok: false, message: restored.error.message };
    ed.changed(restored.value);
    return undefined;
  });

  if (!ok) {
    throw new Error(ed.getState().status.text || '构建故事场景失败');
  }

  const atmosphere: AtmospherePreset = blueprint.atmosphere ?? ed.getState().atmosphere;
  if (blueprint.atmosphere) {
    ed.setAtmosphere(blueprint.atmosphere);
  }

  if (blueprint.focus) {
    const { clampPt } = worldBoundsInfo(ed);
    const center = clampPt({ east: blueprint.focus.east, north: blueprint.focus.north });
    ed.focusWorld(center, clamp(blueprint.focus.extent ?? 90, 20, 2000));
  } else if (boundsPts.length > 0) {
    const b = polyBounds(boundsPts);
    const extent = Math.max(48, Math.min(800, Math.max(b.maxE - b.minE, b.maxN - b.minN)));
    ed.focusWorld({ east: b.cx, north: b.cn }, extent);
  }

  return {
    applied: true,
    revision: ed.getState().revision,
    buildingCount,
    floorCount,
    roomCount,
    furnitureCount,
    roadCount,
    waterCount,
    landscapeCount,
    atmosphere,
  };
}

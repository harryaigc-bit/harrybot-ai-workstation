/**
 * Drawing tools: river, lake, road, building footprint (polygon or rectangle), area / path arrangement and
 * the export-region selection. A draft lives only in memory (the engine's direct controller) until the
 * user applies it; applying creates the object and, when chosen, grades or carves the terrain in ONE
 * undoable operation. Escape, a tool change, blur or a lost pointer discards the draft untouched.
 */
import { makeSceneObject } from '@hairuibo/world-map-core';
import type { SceneCommand } from '@hairuibo/world-map-core';
import type { SceneObjectKind } from '@hairuibo/shared-types';
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import type { DirectCreationKind } from '../../world-map-v2/direct-scene-types';
import type { WorldEditor } from './WorldEditor';
import { messageOf } from './explain';
import { KIND_LAYER, KIND_NAME, type ToolId } from './types';
import { ASSETS, layerIdFor, selectObject } from './ops-scene';

interface DirectDef {
  readonly kind: DirectCreationKind;
  readonly min: number;
  readonly label: string;
}

export const DIRECT_TOOLS: Readonly<Partial<Record<ToolId, DirectDef>>> = {
  'draw-river': { kind: 'RIVER', min: 2, label: '河流' },
  'draw-lake': { kind: 'LAKE', min: 3, label: '湖泊' },
  'draw-road': { kind: 'ROAD', min: 2, label: '道路' },
  'draw-fp': { kind: 'BUILDING', min: 3, label: '建筑体量' },
  'draw-rect': { kind: 'BUILDING', min: 3, label: '建筑体量' },
};

const BUDGET_OBJECTS = 400;

function layerKeyForKind(kind: DirectCreationKind) {
  return KIND_LAYER[kind as SceneObjectKind];
}

/** Starts (or restarts) a draft for the chosen drawing tool. */
export async function beginDraw(ed: WorldEditor, tool: ToolId): Promise<boolean> {
  const def = DIRECT_TOOLS[tool];
  const isArrangement = tool === 'draw-area' || tool === 'draw-path';
  if (!def && !isArrangement) {
    ed.setTool(tool);
    return true;
  }
  const activeAsset = ASSETS.find((a) => a.id === ed.ui.object.assetId);
  const key = def
    ? layerKeyForKind(def.kind)
    : activeAsset
      ? KIND_LAYER[activeAsset.kind]
      : 'veg';
  const block = ed.layerEditable(key);
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return false;
  }
  ed.cancelDrafts();
  ed.ui.draftDone = false;
  ed.ui.tool = tool;
  ed.configureOrbit();
  if (def) {
    try {
      await ed.prepare();
    } catch (error) {
      ed.setStatus('rejected', `已拒绝：${messageOf(error)}`);
      return false;
    }
    ed.direct.gridSize = 0;
    ed.direct.readOnly = ed.readOnly;
    const carve =
      (tool === 'draw-river' || tool === 'draw-lake') && ed.ui.water.mode === 'carve'
        ? 'CARVE'
        : tool === 'draw-road' && ed.ui.road.mode === 'grade'
          ? 'GRADE'
          : 'NONE';
    const depth = tool === 'draw-road' ? 0 : ed.ui.water.depth;
    const ok = ed.direct.start(def.kind, {
      construction: carve,
      depth: carve === 'GRADE' ? ed.ui.road.width * 0.1 + 1 : depth,
      floors: ed.ui.build.floors,
    });
    if (!ok) {
      ed.setStatus('rejected', `已拒绝：${ed.direct.state().error ?? '无法开始绘制'}`);
      return false;
    }
  }
  ed.setStatus('editing', '请在地图上点击绘制（双击或回车完成，Esc 取消）');
  ed.scheduleOverlay();
  ed.notify();
  return true;
}

export async function addDraftPoint(ed: WorldEditor, point: MapPoint): Promise<void> {
  const tool = ed.ui.tool;
  if (tool === 'draw-area' || tool === 'draw-path') {
    if (ed.ui.draftDone) ed.areaDraft = [];
    ed.ui.draftDone = false;
    ed.areaDraft.push(point);
    ed.setStatus('editing', `绘制中：已有 ${ed.areaDraft.length} 个点（双击或回车完成，Esc 取消）`);
    return;
  }
  if (tool === 'region') {
    const result = ed.exportSelection.handlePointer({ type: 'DOWN', pointerId: -1, point });
    if (!result.ok) ed.setStatus('invalid', result.error.message);
    else
      ed.setStatus(
        'editing',
        `框选：已有 ${ed.exportSelection.state().points.length} 个顶点（双击或回车完成）`,
      );
    ed.scheduleOverlay();
    ed.notify();
    return;
  }
  const def = DIRECT_TOOLS[tool];
  if (!def) return;
  if (ed.direct.state().mode !== 'CREATE' || ed.ui.draftDone) {
    if (!(await beginDraw(ed, tool))) return;
  }
  const result = ed.direct.handlePointer({ type: 'DOWN', pointerId: -1, point });
  if (!result.ok) {
    ed.setStatus('invalid', result.error.message);
    return;
  }
  ed.setStatus(
    'editing',
    `绘制中：已有 ${ed.direct.state().points.length} 个点（双击或回车完成，Esc 取消）`,
  );
  ed.scheduleOverlay();
  ed.notify();
}

export function hoverDraft(ed: WorldEditor, point: MapPoint | null): void {
  if (!point) return;
  if (ed.ui.tool === 'region') {
    ed.exportSelection.handlePointer({ type: 'MOVE', pointerId: -1, point });
  } else if (ed.direct.state().mode === 'CREATE') {
    ed.direct.handlePointer({ type: 'MOVE', pointerId: -1, point });
  } else return;
  ed.scheduleOverlay();
}

/** Enter / double click: the draft is complete and ready to be applied; nothing is created yet. */
export async function finishDraftOp(ed: WorldEditor): Promise<void> {
  const tool = ed.ui.tool;
  if (tool === 'region') {
    const result = ed.exportSelection.finish();
    if (!result.ok) {
      ed.setStatus('invalid', '选区无效：需要至少 3 个不交叉的顶点');
      return;
    }
    acceptRegion(ed);
    return;
  }
  if (tool === 'draw-area' || tool === 'draw-path') {
    const min = tool === 'draw-area' ? 3 : 2;
    if (ed.areaDraft.length < min) {
      ed.setStatus('invalid', `点数不够：${min === 3 ? '至少需要 3 个点' : '至少需要 2 个点'}`);
      return;
    }
    ed.ui.draftDone = true;
    ed.setStatus('editing', '草稿已完成，可以生成对象');
    ed.scheduleOverlay();
    ed.notify();
    return;
  }
  const def = DIRECT_TOOLS[tool];
  if (!def || ed.direct.state().mode !== 'CREATE') return;
  const count = ed.direct.state().points.length;
  if (count < def.min) {
    ed.setStatus('invalid', `点数不够：${def.min === 3 ? '至少需要 3 个点' : '至少需要 2 个点'}`);
    return;
  }
  ed.ui.draftDone = true;
  ed.setStatus('editing', '草稿已完成，可以创建');
  ed.scheduleOverlay();
  ed.notify();
}

export function cancelDraftOp(ed: WorldEditor): void {
  ed.cancelDrafts();
  ed.ui.draftDone = false;
  ed.setStatus('ready', '已取消草稿，地图不变');
}

/** Applies the completed draft: one object (and optional terrain work) as one undo entry. */
export async function applyDraft(ed: WorldEditor): Promise<boolean> {
  const tool = ed.ui.tool;
  if (tool === 'draw-area' || tool === 'draw-path') return generateArrangement(ed);
  const def = DIRECT_TOOLS[tool];
  if (!def || !ed.ui.draftDone) return false;
  const label = `创建${def.label}`;
  const ok = await ed.execute(
    label,
    async () => {
      const w = ed.ui.water,
        r = ed.ui.road,
        b = ed.ui.build;
      if (def.kind === 'RIVER') ed.direct.updateProperties({ width: w.width });
      else if (def.kind === 'ROAD')
        ed.direct.updateProperties({ width: r.width, curved: r.curve > 0 });
      else if (def.kind === 'BUILDING') {
        const area = polygonArea(ed.direct.state().points);
        if (area < 80) return { ok: false, message: '轮廓面积过小（至少 80 平方米），未生成' };
        ed.direct.updateProperties({ height: b.height, rotation: b.rotation });
      }
      const result = ed.direct.finish();
      if (!result.ok) return { ok: false, message: result.error.message };
      return undefined;
    },
    { prepare: true },
  );
  ed.ui.draftDone = false;
  if (ok) {
    const id = ed.direct.selected;
    if (id) selectObject(ed, id);
    if (def.kind === 'LAKE' && ed.ui.water.elevationUser && id)
      await setLakeLevel(ed, id, ed.ui.water.elevation);
    await beginDraw(ed, tool); // keep drawing: a fresh draft is ready
  } else {
    // A refused draft stays so the user can correct the settings and try again.
    await restoreDraft(ed, tool);
  }
  return ok;
}

async function restoreDraft(ed: WorldEditor, _tool: ToolId): Promise<void> {
  ed.ui.draftDone = false;
  ed.notify();
}

async function setLakeLevel(ed: WorldEditor, id: string, elevation: number): Promise<void> {
  await ed.execute(
    '设置水面高程',
    () => {
      const object = ed.scene()?.objects.find((o) => o.id === id);
      if (!object) return { ok: false, message: '这个对象已经不存在' };
      const next = structuredClone(object);
      next.anchor = 'FIXED_WORLD';
      next.transform = { ...next.transform, up: elevation };
      const result = ed.sceneEditor.command({ kind: 'PUT_OBJECT', object: next });
      return result.ok ? undefined : { ok: false, message: result.error.message };
    },
    { prepare: true },
  );
}

function polygonArea(points: readonly MapPoint[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      q = points[(i + 1) % points.length];
    if (p && q) a += p.east * q.north - q.east * p.north;
  }
  return Math.abs(a) / 2;
}

// ---- rectangles (footprint and export region) -------------------------------------------------

export function rectCorners(a: MapPoint, b: MapPoint): MapPoint[] {
  return [
    { east: a.east, north: a.north },
    { east: b.east, north: a.north },
    { east: b.east, north: b.north },
    { east: a.east, north: b.north },
  ];
}

export function setRectDrag(ed: WorldEditor, start: MapPoint | null, current: MapPoint): void {
  if (!start) return;
  ed.ui.rectDrag = { start, current };
  ed.scheduleOverlay();
}

export async function finishRectDrag(
  ed: WorldEditor,
  start: MapPoint | null,
  end: MapPoint | null,
): Promise<void> {
  ed.ui.rectDrag = null;
  if (!start || !end) {
    ed.cancelDrafts();
    return;
  }
  const size = Math.hypot(end.east - start.east, end.north - start.north);
  if (ed.ui.tool === 'region') {
    if (size > 30) {
      ed.exportSelection.cancel();
      ed.exportSelection.start('POLYGON');
      for (const p of rectCorners(start, end))
        ed.exportSelection.handlePointer({ type: 'DOWN', pointerId: -1, point: p });
      if (ed.exportSelection.finish().ok) {
        acceptRegion(ed);
        return;
      }
    }
    ed.exportSelection.clear();
    ed.setStatus('invalid', '选区太小，已忽略');
    ed.scheduleOverlay();
    return;
  }
  // Building footprint rectangle: four corners become the draft polygon (allow compact 4m+ story buildings).
  if (size <= 3) {
    ed.cancelDrafts();
    ed.setStatus('invalid', '轮廓太小，已忽略');
    return;
  }
  if (ed.direct.state().mode !== 'CREATE') {
    if (!(await beginDraw(ed, 'draw-rect'))) return;
  }
  for (const p of rectCorners(start, end))
    ed.direct.handlePointer({ type: 'DOWN', pointerId: -1, point: p });
  ed.ui.draftDone = true;
  ed.setStatus('editing', '轮廓已完成，可以生成体量');
  ed.scheduleOverlay();
  ed.notify();
}

/** An accepted export region must be at least 2 500 m²; otherwise it is dropped with a message. */
function acceptRegion(ed: WorldEditor): void {
  const region = ed.exportSelection.selection();
  if (!region || polygonArea(region) < 2500) {
    ed.exportSelection.clear();
    ed.setStatus('invalid', '选区无效：面积太小或点数不足（至少 2500 平方米）');
    ed.ui.regionDraft = false;
  } else {
    ed.setStatus('completed', `已框选区域 ${(polygonArea(region) / 1e6).toFixed(2)} km²`);
  }
  ed.setTool('select');
  ed.scheduleOverlay();
  ed.notify();
  ed.onRegionDone?.();
}

export function startRegion(ed: WorldEditor, mode: 'rect' | 'poly'): void {
  ed.cancelDrafts();
  ed.exportSelection.clear();
  ed.ui.regionRect = mode === 'rect';
  if (mode === 'poly') ed.exportSelection.start('POLYGON');
  ed.ui.regionDraft = true;
  ed.ui.tool = 'region';
  ed.configureOrbit();
  ed.setStatus(
    'editing',
    mode === 'rect'
      ? '框选：在地图上拖拽矩形，松开完成'
      : '框选：依次点击多边形顶点，双击或回车完成',
  );
  ed.scheduleOverlay();
  ed.notify();
}

export function clearRegion(ed: WorldEditor): void {
  ed.exportSelection.clear();
  ed.scheduleOverlay();
  ed.notify();
}

// ---- arrangement along a path / inside an area -----------------------------------------------

export async function generateArrangement(ed: WorldEditor): Promise<boolean> {
  const tool = ed.ui.tool;
  const asset = ASSETS.find((a) => a.id === ed.ui.object.assetId) ?? ASSETS[0];
  if (!asset || !ed.ui.draftDone) return false;
  if (asset.roomOnly) {
    ed.setStatus('rejected', '已拒绝：家具只能放进房间');
    return false;
  }
  if (asset.fromFile) {
    ed.setStatus('invalid', '导入的模型请使用“直接放置”');
    return false;
  }
  const block = ed.layerEditable(KIND_LAYER[asset.kind]);
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return false;
  }
  const points = ed.areaDraft.map((p) => ({ ...p }));
  const density = ed.ui.object.density;
  const ok = await ed.execute(
    `生成${asset.name}`,
    () => {
      const locations: { at: MapPoint; to?: MapPoint }[] = [];
      if (tool === 'draw-area') {
        const east = points.map((p) => p.east),
          north = points.map((p) => p.north);
        const step = Math.max(14, 150 - density * 1.3);
        for (let x = Math.min(...east); x <= Math.max(...east); x += step)
          for (let y = Math.min(...north); y <= Math.max(...north); y += step) {
            const at = {
              east: x + (Math.random() - 0.5) * step * 0.7,
              north: y + (Math.random() - 0.5) * step * 0.7,
            };
            if (inside(points, at)) locations.push({ at });
          }
      } else {
        const spacing = density;
        for (let i = 0; i < points.length - 1; i++) {
          const a = points[i],
            b = points[i + 1];
          if (!a || !b) continue;
          const length = Math.hypot(b.east - a.east, b.north - a.north);
          for (let t = 0; t < length; t += spacing) {
            const at = {
              east: a.east + ((b.east - a.east) * t) / length,
              north: a.north + ((b.north - a.north) * t) / length,
            };
            const t2 = Math.min(length, t + spacing);
            const to = {
              east: a.east + ((b.east - a.east) * t2) / length,
              north: a.north + ((b.north - a.north) * t2) / length,
            };
            locations.push(asset.kind === 'FENCE' ? { at, to } : { at });
          }
        }
      }
      if (locations.length > BUDGET_OBJECTS)
        return {
          ok: false,
          message: `将生成 ${locations.length} 个对象，超过单次上限 ${BUDGET_OBJECTS}。请缩小区域或调低密度`,
        };
      if (!locations.length) return { ok: false, message: '区域内没有可放置的位置' };
      const layerId = layerIdFor(ed, KIND_LAYER[asset.kind]);
      if (!layerId) return { ok: false, message: 'Initialize semantic layers first' };
      const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = [];
      let n = (ed.scene()?.objects.filter((o) => o.kind === asset.kind).length ?? 0) + 1;
      for (const loc of locations) {
        const object = makeSceneObject(crypto.randomUUID(), layerId, asset.kind, loc.at);
        object.name = `${asset.defaultName ?? KIND_NAME[asset.kind]} ${n++}`;
        if (asset.color) object.color = asset.color;
        if (asset.kind === 'FENCE' && loc.to) {
          object.geometry = {
            ...object.geometry,
            type: 'PATH',
            points: [
              { east: 0, north: 0 },
              { east: loc.to.east - loc.at.east, north: loc.to.north - loc.at.north },
            ],
            width: asset.width ?? 0.9,
            height: asset.height ?? 1.8,
          };
        } else if (asset.width || asset.depth || asset.height) {
          object.geometry = {
            ...object.geometry,
            width: asset.width ?? object.geometry.width,
            depth: asset.depth ?? object.geometry.depth,
            height: asset.height ?? object.geometry.height,
          };
        }
        if (!ed.ui.object.follow) {
          const h = ed.sampleLoaded(loc.at.east, loc.at.north);
          object.anchor = 'FIXED_WORLD';
          object.transform = { ...object.transform, up: h ?? 0 };
        }
        commands.push({ kind: 'PUT_OBJECT', object: object });
      }
      const result = ed.sceneEditor.command({ kind: 'BATCH', commands });
      return result.ok ? undefined : { ok: false, message: result.error.message };
    },
    { prepare: true },
  );
  if (ok) {
    ed.areaDraft = [];
    ed.ui.draftDone = false;
    ed.scheduleOverlay();
    ed.notify();
  }
  return ok;
}

function inside(polygon: readonly MapPoint[], p: MapPoint): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (!a || !b) continue;
    if (
      a.north > p.north !== b.north > p.north &&
      p.east < ((b.east - a.east) * (p.north - a.north)) / (b.north - a.north) + a.east
    )
      hit = !hit;
  }
  return hit;
}

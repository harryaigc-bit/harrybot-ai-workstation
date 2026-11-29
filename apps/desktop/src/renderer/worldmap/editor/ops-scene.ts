/**
 * Scene operations: selection, semantic layers, the property inspector, duplicate / delete / model
 * replacement, the world → building → floor → room → furniture hierarchy, and placing single objects.
 * Every change is one scene command through the engine's validated planners and one undo entry.
 */
import {
  buildingInteriors,
  emptyScene,
  makeSceneObject,
  previewBuildingFloorCount,
  previewRoadTemplate,
  resolveObject,
  ROAD_TEMPLATES,
  type SceneCommand,
} from '@hairuibo/world-map-core';
import type { SceneObject, SceneObjectKind, TerrainV2Result } from '@hairuibo/shared-types';
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import { parseModelImport } from '../../world-map-v2/model-import';
import { directWorldPoints } from '../../world-map-v2/direct-geometry';
import type { WorldEditor } from './WorldEditor';
import { messageOf } from './explain';
import {
  KIND_LAYER,
  KIND_NAME,
  LAYER_CATEGORY,
  LAYER_NAME,
  type HierarchyLevel,
  type LayerKey,
} from './types';

type Outcome = { ok: boolean; message?: string };

const outcome = (result: TerrainV2Result<unknown>): Outcome =>
  result.ok ? { ok: true } : { ok: false, message: result.error.message };

export function layerIdFor(ed: WorldEditor, key: LayerKey): string | null {
  const scene = ed.scene();
  return scene?.layers.find((l) => l.category === LAYER_CATEGORY[key])?.id ?? null;
}

// ---- selection --------------------------------------------------------------------------------

export function selectObject(
  ed: WorldEditor,
  id: string | null,
  options: { focus?: boolean } = {},
): void {
  const scene = ed.scene();
  const object = id === null ? undefined : scene?.objects.find((o) => o.id === id);
  if (id !== null && !object) return;
  ed.ui.selection = object ? { kind: 'object', id: object.id } : { kind: null, id: null };
  ed.sceneEditor.selected = object?.id ?? null;
  if (ed.projection) {
    ed.projection.selected = object?.id ?? null;
    ed.projection.refreshSelection();
  }
  // The direct controller only ever holds an object the user may edit.
  const editable = object ? ed.layerEditable(KIND_LAYER[object.kind]).ok : false;
  if (object && editable) {
    const id = object.id;
    try {
      ed.direct.select(id);
    } catch {
      // The planning snapshot is not ready yet (a command was just committed): select once it is.
      void ed.prepare().then(() => {
        if (ed.ui.selection.id === id) ed.direct.select(id);
      });
    }
  } else ed.direct.select(null);
  if (object) {
    ed.ui.dockTab = 'props';
    const lk = ed.layerEditable(KIND_LAYER[object.kind]);
    ed.setStatus(
      'ready',
      `已选择：${object.name}${lk.ok ? '' : '（所在图层已锁定或隐藏，只能查看）'}`,
    );
    if (options.focus) focusObject(ed, object);
  } else {
    ed.notify();
  }
  ed.redraw();
}

export function selectTerrainAt(ed: WorldEditor, point: MapPoint): void {
  ed.ui.selection = { kind: 'terrain', id: null };
  ed.sceneEditor.selected = null;
  if (ed.projection) {
    ed.projection.selected = null;
    ed.projection.refreshSelection();
  }
  ed.direct.select(null);
  const h = ed.document.readSample(
    Math.round(
      (point.east - ed.document.describe().coordinates.originEast) /
        ed.document.describe().coordinates.spacingEast,
    ),
    Math.round(
      (point.north - ed.document.describe().coordinates.originNorth) /
        ed.document.describe().coordinates.spacingNorth,
    ),
  );
  ed.setStatus(
    'ready',
    `已选择：地形${h.status === 'VALID' ? `（高程 ${h.elevation.toFixed(1)} m）` : ''}`,
  );
  ed.redraw();
}

export function pickObjectAt(ed: WorldEditor, point: MapPoint): string | null {
  return ed.projection?.pick(point) ?? null;
}

export function focusObject(ed: WorldEditor, object: SceneObject): void {
  const scene = ed.scene();
  if (!scene) return;
  const pts = directWorldPoints(scene, object, ed.session.terrain);
  if (!pts.length) return;
  const xs = pts.map((p) => p.east),
    ys = pts.map((p) => p.north);
  const minExtent =
    object.kind === 'FURNITURE'
      ? 6
      : object.kind === 'ROOM' || object.kind === 'FLOOR'
        ? 14
        : object.kind === 'BUILDING'
          ? 22
          : 18;
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), minExtent);
  ed.focusWorld(
    {
      east: (Math.min(...xs) + Math.max(...xs)) / 2,
      north: (Math.min(...ys) + Math.max(...ys)) / 2,
    },
    extent,
  );
}

// ---- layers --------------------------------------------------------------------------------------

export function setActiveLayer(ed: WorldEditor, key: LayerKey): void {
  ed.ui.activeLayer = key;
  ed.sceneEditor.activeLayer = layerIdFor(ed, key);
  ed.direct.activeLayer = layerIdFor(ed, key);
  ed.setStatus('ready', `当前编辑图层：${LAYER_NAME[key]}`);
}

async function putLayer(
  ed: WorldEditor,
  key: LayerKey,
  patch: { visible?: boolean; locked?: boolean },
  label: string,
): Promise<boolean> {
  return ed.execute(
    label,
    () => {
      const layer = ed.scene()?.layers.find((l) => l.category === LAYER_CATEGORY[key]);
      if (!layer) return { ok: false, message: 'Initialize semantic layers first' };
      return outcome(ed.sceneEditor.command({ kind: 'PUT_LAYER', layer: { ...layer, ...patch } }));
    },
    { prepare: true },
  );
}

export function toggleLayerVisible(ed: WorldEditor, key: LayerKey): Promise<boolean> {
  const l = ed.getState().layers.find((x) => x.key === key);
  if (!l) return Promise.resolve(false);
  return putLayer(
    ed,
    key,
    { visible: !l.visible },
    `${l.visible ? '隐藏' : '显示'}图层「${LAYER_NAME[key]}」`,
  );
}

export function toggleLayerLock(ed: WorldEditor, key: LayerKey): Promise<boolean> {
  const l = ed.getState().layers.find((x) => x.key === key);
  if (!l) return Promise.resolve(false);
  return putLayer(
    ed,
    key,
    { locked: !l.locked },
    `${l.locked ? '解锁' : '锁定'}图层「${LAYER_NAME[key]}」`,
  );
}

/** For maps saved before they had semantic layers: creates the seven default layers, once. */
export function initializeLayers(ed: WorldEditor): Promise<boolean> {
  return ed.execute('建立语义图层', () => outcome(ed.sceneEditor.initialize()), { prepare: true });
}

// ---- generic object edits --------------------------------------------------------------------

async function putObject(
  ed: WorldEditor,
  label: string,
  id: string,
  change: (o: SceneObject) => SceneObject,
): Promise<boolean> {
  return ed.execute(
    label,
    () => {
      const object = ed.scene()?.objects.find((o) => o.id === id);
      if (!object) return { ok: false, message: '这个对象已经不存在' };
      return outcome(
        ed.sceneEditor.command({ kind: 'PUT_OBJECT', object: change(structuredClone(object)) }),
      );
    },
    { prepare: true },
  );
}

export function renameObject(ed: WorldEditor, id: string, name: string): Promise<boolean> {
  const clean = name.trim();
  if (!clean || clean.length > 80) {
    ed.setStatus('invalid', '名称需要是 1 到 80 个字符');
    return Promise.resolve(false);
  }
  return putObject(ed, '重命名对象', id, (o) => ({ ...o, name: clean }));
}

export function setObjectPosition(
  ed: WorldEditor,
  id: string,
  east: number,
  north: number,
): Promise<boolean> {
  const scene = ed.scene();
  const object = scene?.objects.find((o) => o.id === id);
  if (!object || !Number.isFinite(east) || !Number.isFinite(north)) {
    ed.setStatus('invalid', '位置需要是数字');
    return Promise.resolve(false);
  }
  if (object.parentId === null) {
    const d = ed.document.describe();
    const c = d.coordinates;
    const minE = c.originEast + d.bounds.minX * c.spacingEast,
      maxE = c.originEast + d.bounds.maxX * c.spacingEast,
      minN = c.originNorth + d.bounds.minY * c.spacingNorth,
      maxN = c.originNorth + d.bounds.maxY * c.spacingNorth;
    if (east < minE || east > maxE || north < minN || north > maxN) {
      ed.setStatus('invalid', '位置超出地图边界');
      return Promise.resolve(false);
    }
  }
  return putObject(ed, '移动对象', id, (o) => ({
    ...o,
    transform: { ...o.transform, east, north },
  }));
}

export function setObjectRotation(ed: WorldEditor, id: string, degrees: number): Promise<boolean> {
  if (!Number.isFinite(degrees)) return Promise.resolve(false);
  return putObject(ed, '旋转对象', id, (o) => ({
    ...o,
    transform: { ...o.transform, rotation: degrees },
  }));
}

export function setObjectColor(ed: WorldEditor, id: string, color: string): Promise<boolean> {
  const clean = color.trim();
  if (!/^#[0-9a-f]{6}$/i.test(clean)) {
    ed.setStatus('invalid', '颜色格式需要是 6 位十六进制（如 #9a3412）');
    return Promise.resolve(false);
  }
  return putObject(ed, '修改颜色', id, (o) => ({ ...o, color: clean }));
}

export function setObjectDimensions(
  ed: WorldEditor,
  id: string,
  patch: { width?: number; depth?: number; height?: number },
): Promise<boolean> {
  const scene = ed.scene();
  const object = scene?.objects.find((o) => o.id === id);
  if (!object) return Promise.resolve(false);
  const nextW = patch.width ?? object.geometry.width;
  const nextD = patch.depth ?? object.geometry.depth;
  const nextH = patch.height ?? object.geometry.height;
  if (
    !Number.isFinite(nextW) ||
    !Number.isFinite(nextD) ||
    !Number.isFinite(nextH) ||
    nextW <= 0 ||
    nextD <= 0 ||
    nextH <= 0
  ) {
    ed.setStatus('invalid', '尺寸需要是大于 0 的数字');
    return Promise.resolve(false);
  }
  if (object.kind === 'FURNITURE' && object.parentId) {
    const room = scene?.objects.find((o) => o.id === object.parentId);
    if (room && object.transform.up + nextH * object.transform.scale > room.geometry.height) {
      ed.setStatus('invalid', `家具高度不能超过房间净高（${room.geometry.height.toFixed(1)} m）`);
      return Promise.resolve(false);
    }
  }
  return putObject(ed, '调整尺寸', id, (o) => {
    let points = o.geometry.points;
    if (o.geometry.type === 'POLYGON' && points.length >= 3 && (patch.width || patch.depth)) {
      const xs = points.map((p) => p.east);
      const ns = points.map((p) => p.north);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cn = (Math.min(...ns) + Math.max(...ns)) / 2;
      const sx = o.geometry.width > 0 ? nextW / o.geometry.width : 1;
      const sz = o.geometry.depth > 0 ? nextD / o.geometry.depth : 1;
      points = points.map((p) => ({
        east: cx + (p.east - cx) * sx,
        north: cn + (p.north - cn) * sz,
      }));
    }
    return {
      ...o,
      geometry: {
        ...o.geometry,
        points,
        width: nextW,
        depth: nextD,
        height: nextH,
      },
    };
  });
}

export function moveObjectDelta(
  ed: WorldEditor,
  id: string,
  dEast: number,
  dNorth: number,
): Promise<boolean> {
  const object = ed.scene()?.objects.find((o) => o.id === id);
  if (!object || !Number.isFinite(dEast) || !Number.isFinite(dNorth)) return Promise.resolve(false);
  return setObjectPosition(ed, id, object.transform.east + dEast, object.transform.north + dNorth);
}

export function setObjectHeight(ed: WorldEditor, id: string, height: number): Promise<boolean> {
  if (!Number.isFinite(height) || height <= 0) {
    ed.setStatus('invalid', '高度需要是大于 0 的数字');
    return Promise.resolve(false);
  }
  return putObject(ed, '修改高度', id, (o) => ({ ...o, geometry: { ...o.geometry, height } }));
}

export function setObjectWidth(ed: WorldEditor, id: string, width: number): Promise<boolean> {
  if (!Number.isFinite(width) || width <= 0) {
    ed.setStatus('invalid', '宽度需要是大于 0 的数字');
    return Promise.resolve(false);
  }
  return putObject(ed, '修改宽度', id, (o) => ({ ...o, geometry: { ...o.geometry, width } }));
}

export function setObjectCurved(ed: WorldEditor, id: string, curved: boolean): Promise<boolean> {
  return putObject(ed, '修改曲线', id, (o) => ({ ...o, geometry: { ...o.geometry, curved } }));
}

/** A lake's surface level: the lake becomes fixed at that world height. */
export function setObjectLevel(ed: WorldEditor, id: string, level: number): Promise<boolean> {
  if (!Number.isFinite(level)) {
    ed.setStatus('invalid', '水面高程需要是数字');
    return Promise.resolve(false);
  }
  return putObject(ed, '设置水面高程', id, (o) => ({
    ...o,
    anchor: 'FIXED_WORLD',
    transform: { ...o.transform, up: level },
  }));
}

export function setObjectAnchor(ed: WorldEditor, id: string, follow: boolean): Promise<boolean> {
  return ed.execute(
    '修改高度策略',
    () => {
      const scene = ed.scene();
      const object = scene?.objects.find((o) => o.id === id);
      if (!scene || !object) return { ok: false, message: '这个对象已经不存在' };
      const next = structuredClone(object);
      if (follow) {
        next.anchor = 'FOLLOW_TERRAIN';
        next.transform = { ...next.transform, up: 0 };
      } else {
        const r = resolveObject(scene, object, ed.session.terrain);
        if (r.status !== 'VALID') return { ok: false, message: 'NO_DATA' };
        next.anchor = 'FIXED_WORLD';
        next.transform = { ...next.transform, up: r.transform.up };
      }
      return outcome(ed.sceneEditor.command({ kind: 'PUT_OBJECT', object: next }));
    },
    { prepare: true },
  );
}

export function deleteObject(ed: WorldEditor, id: string): Promise<boolean> {
  return ed.execute(
    '删除对象',
    () => outcome(ed.sceneEditor.command({ kind: 'DELETE_SUBTREE', id })),
    { prepare: true },
  );
}

/** A copy next to the original; a building brings its floors, rooms and furniture with new identities. */
export function duplicateObject(ed: WorldEditor, id: string): Promise<boolean> {
  return ed.execute(
    '复制对象',
    () => {
      const scene = ed.scene() ?? emptyScene();
      const root = scene.objects.find((o) => o.id === id);
      if (!root) return { ok: false, message: '这个对象已经不存在' };
      const family = new Map<string, string>();
      const collect = (oid: string): void => {
        family.set(oid, crypto.randomUUID());
        for (const child of scene.objects.filter((o) => o.parentId === oid)) collect(child.id);
      };
      collect(root.id);
      const commands: Exclude<SceneCommand, { kind: 'BATCH' }>[] = [];
      for (const [oldId, newId] of family) {
        const source = scene.objects.find((o) => o.id === oldId);
        if (!source) continue;
        const copy = structuredClone(source);
        copy.id = newId;
        copy.parentId =
          source.parentId && family.has(source.parentId)
            ? (family.get(source.parentId) ?? null)
            : source.parentId;
        if (oldId === root.id) {
          copy.name = `${source.name} 副本`;
          copy.transform = {
            ...copy.transform,
            east: copy.transform.east + 40,
            north: copy.transform.north + 40,
          };
        }
        commands.push({ kind: 'PUT_OBJECT', object: copy });
      }
      const result = ed.sceneEditor.command({ kind: 'BATCH', commands });
      if (result.ok) {
        const created = family.get(root.id);
        if (created) queueMicrotask(() => selectObject(ed, created));
      }
      return outcome(result);
    },
    { prepare: true },
  );
}

/** Replaces the simple look of an object with a detailed model; identity, position and children stay. */
export async function replaceModelFromFile(
  ed: WorldEditor,
  id: string,
  file: File,
): Promise<boolean> {
  const format = file.name.split('.').at(-1)?.toUpperCase();
  if (format !== 'GLB' && format !== 'GLTF' && format !== 'OBJ') {
    ed.setStatus('invalid', '不支持的模型格式：请选择 GLB、glTF 或 OBJ');
    return false;
  }
  if (file.size > 8 * 1024 * 1024) {
    ed.setStatus('invalid', '模型文件超过 8 MB 上限');
    return false;
  }
  const token = ed.session.token();
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const preview = await parseModelImport(
      { format, bytes, assetVersionId: crypto.randomUUID() },
      {
        isCurrent: () =>
          ed.session.token().expectedRevision === token.expectedRevision &&
          !ed.session.state().closed,
      },
    );
    const asset: { versionId: string; format: 'GLB' | 'GLTF' | 'OBJ'; bytes: Uint8Array } = {
      versionId: preview.assetVersionId,
      format,
      bytes: preview.originalBytes(),
    };
    preview.dispose();
    return ed.execute('替换为详细模型', () => outcome(ed.sceneEditor.replaceModel(id, asset)), {
      prepare: true,
    });
  } catch (error) {
    ed.setStatus('rejected', `已拒绝：${messageOf(error)}`);
    return false;
  }
}

// ---- placing ------------------------------------------------------------------------------------

export interface AssetDef {
  readonly id: string;
  readonly name: string;
  readonly kind: SceneObjectKind;
  readonly defaultName?: string;
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly color?: string;
  readonly roomOnly?: boolean;
  readonly fromFile?: boolean;
}

export interface BuildingPresetDef {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly floors: number;
  readonly color: string;
}

export const COLOR_SWATCHES: readonly string[] = [
  '#e2e8f0',
  '#cbd5e1',
  '#94a3b8',
  '#475569',
  '#9a3412',
  '#d97706',
  '#4d7c4f',
  '#2f5e41',
  '#3b82f6',
  '#0ea5e9',
  '#e598b2',
  '#7c2d12',
];

export const BUILDING_PRESETS: readonly BuildingPresetDef[] = [
  { id: 'courtyard_main', label: '院落正房', hint: '12×9 m · 1层', width: 12, depth: 9, height: 4.8, floors: 1, color: '#9a3412' },
  { id: 'lane_row', label: '老街民居', hint: '14×7 m · 2层', width: 14, depth: 7, height: 7.2, floors: 2, color: '#64748b' },
  { id: 'villa', label: '独栋小楼', hint: '11×10 m · 2层', width: 11, depth: 10, height: 7.5, floors: 2, color: '#d97706' },
  { id: 'apartment', label: '公寓/教学楼', hint: '24×12 m · 4层', width: 24, depth: 12, height: 14, floors: 4, color: '#cbd5e1' },
  { id: 'warehouse', label: '礼堂/厂房', hint: '22×16 m · 1层', width: 22, depth: 16, height: 8.5, floors: 1, color: '#475569' },
  { id: 'tower', label: '商业高楼', hint: '18×18 m · 8层', width: 18, depth: 18, height: 28, floors: 8, color: '#60a5fa' },
];

/** Presets built on top of the engine's semantic kinds so non-GIS creators can build story sets visually. */
export const ASSETS: readonly AssetDef[] = [
  { id: 'tree', name: '阔叶树', kind: 'TREE', defaultName: '树', width: 4.5, depth: 4.5, height: 6.5, color: '#4d7c4f' },
  { id: 'willow', name: '垂柳', kind: 'TREE', defaultName: '垂柳', width: 5.0, depth: 5.0, height: 6.8, color: '#5a8f52' },
  { id: 'pine', name: '松柏树', kind: 'TREE', defaultName: '松树', width: 4, depth: 4, height: 8, color: '#2f5e41' },
  { id: 'blossom', name: '花树', kind: 'TREE', defaultName: '花树', width: 4.2, depth: 4.2, height: 5.5, color: '#e598b2' },
  { id: 'flowerbed', name: '花坛绿篱', kind: 'TREE', defaultName: '花坛', width: 3.6, depth: 1.8, height: 1.1, color: '#4d7c4f' },
  { id: 'fence', name: '院墙围栏', kind: 'FENCE', defaultName: '院墙', width: 0.8, depth: 0.8, height: 2.0, color: '#78716c' },
  { id: 'gate', name: '大门/牌坊', kind: 'OBSTACLE', defaultName: '大门', width: 5.2, depth: 1.8, height: 4.2, color: '#7f1d1d' },
  { id: 'lamp', name: '路灯/灯笼', kind: 'OBSTACLE', defaultName: '路灯', width: 1.2, depth: 1.2, height: 4.2, color: '#2c313a' },
  { id: 'bench', name: '公园座椅', kind: 'OBSTACLE', defaultName: '公园座椅', width: 2.2, depth: 0.8, height: 0.9, color: '#92400e' },
  { id: 'trash', name: '垃圾桶', kind: 'OBSTACLE', defaultName: '垃圾桶', width: 1.1, depth: 0.65, height: 1.1, color: '#334155' },
  { id: 'busstop', name: '公交站亭', kind: 'OBSTACLE', defaultName: '公交站亭', width: 4.4, depth: 1.8, height: 2.8, color: '#475569' },
  { id: 'stall', name: '街边摊位', kind: 'OBSTACLE', defaultName: '街边书摊', width: 3.2, depth: 2.2, height: 2.4, color: '#b45309' },
  { id: 'pavilion', name: '凉亭', kind: 'OBSTACLE', defaultName: '凉亭', width: 4.8, depth: 4.8, height: 4.6, color: '#7c2d12' },
  { id: 'well', name: '古井/水台', kind: 'OBSTACLE', defaultName: '水井', width: 2.0, depth: 2.0, height: 1.4, color: '#78716c' },
  { id: 'plaza', name: '石板院坪', kind: 'OBSTACLE', defaultName: '石板坪', width: 12, depth: 10, height: 0.25, color: '#cbd5e1' },
  { id: 'ebike', name: '电动车/单车', kind: 'OBSTACLE', defaultName: '电动车', width: 0.9, depth: 2.1, height: 1.2, color: '#eab308' },
  { id: 'vehicle', name: '车辆', kind: 'OBSTACLE', defaultName: '汽车', width: 2.2, depth: 4.8, height: 1.6, color: '#475569' },
  { id: 'obstacle', name: '通用体块', kind: 'OBSTACLE', defaultName: '障碍物', width: 3, depth: 3, height: 2.5, color: '#94a3b8' },
  { id: 'furniture', name: '家具（仅房间）', kind: 'FURNITURE', roomOnly: true },
  { id: 'model', name: '导入模型…', kind: 'OBSTACLE', fromFile: true },
];

export const FURNITURE_NAMES: readonly string[] = [
  '床',
  '书桌',
  '餐桌',
  '沙发',
  '衣柜',
  '书架',
  '椅子',
  '灶台',
  '画架',
  '楼梯',
];

function newObject(
  ed: WorldEditor,
  kind: SceneObjectKind,
  point: MapPoint,
  name?: string,
  asset?: AssetDef,
): SceneObject | null {
  const id = layerIdFor(ed, KIND_LAYER[kind]);
  if (!id) return null;
  const object = makeSceneObject(crypto.randomUUID(), id, kind, point);
  const labelPrefix = asset?.defaultName ?? KIND_NAME[kind];
  object.name =
    name ??
    `${labelPrefix} ${(ed.scene()?.objects.filter((o) => o.kind === kind).length ?? 0) + 1}`;
  if (asset?.color) object.color = asset.color;
  if (kind === 'FENCE')
    object.geometry = {
      ...object.geometry,
      type: 'PATH',
      points: [
        { east: 0, north: 0 },
        { east: 16, north: 0 },
      ],
      width: asset?.width ?? 0.9,
      height: asset?.height ?? 1.8,
    };
  else if (asset?.width || asset?.depth || asset?.height)
    object.geometry = {
      ...object.geometry,
      width: asset.width ?? object.geometry.width,
      depth: asset.depth ?? object.geometry.depth,
      height: asset.height ?? object.geometry.height,
    };
  return object;
}

export function placeBuildingPreset(
  ed: WorldEditor,
  point: MapPoint,
  presetId?: string,
): Promise<boolean> {
  const block = ed.layerEditable('building');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return Promise.resolve(false);
  }
  const preset =
    BUILDING_PRESETS.find((p) => p.id === (presetId ?? ed.ui.build.presetId)) ?? BUILDING_PRESETS[0]!;
  const floors = Math.max(1, Math.min(64, Math.round(ed.ui.build.floors || preset.floors)));
  const height = Math.max(2.5, ed.ui.build.height || preset.height);
  const rotation = Number.isFinite(ed.ui.build.rotation) ? ed.ui.build.rotation : 0;
  return ed.execute(
    `放置${preset.label}`,
    () => {
      const layerId = layerIdFor(ed, 'building');
      if (!layerId) return { ok: false, message: 'Initialize semantic layers first' };
      const hw = preset.width / 2;
      const hd = preset.depth / 2;
      const count = (ed.scene()?.objects.filter((o) => o.kind === 'BUILDING').length ?? 0) + 1;
      const building = makeSceneObject(crypto.randomUUID(), layerId, 'BUILDING', point);
      building.name = `${preset.label} ${count}`;
      building.color = preset.color;
      building.transform = {
        ...building.transform,
        rotation,
      };
      building.geometry = {
        type: 'POLYGON',
        points: [
          { east: -hw, north: -hd },
          { east: hw, north: -hd },
          { east: hw, north: hd },
          { east: -hw, north: hd },
        ],
        width: preset.width,
        depth: preset.depth,
        height,
        curved: false,
      };
      const ids = Array.from({ length: floors * 2 }, () => crypto.randomUUID());
      const plan = buildingInteriors(building, floors, ids);
      if (!plan.ok) return outcome(plan);
      const result = ed.sceneEditor.command(plan.value);
      if (result.ok) queueMicrotask(() => selectObject(ed, building.id));
      return outcome(result);
    },
    { prepare: true },
  );
}

export function placeAt(ed: WorldEditor, point: MapPoint): Promise<void> {
  const asset = ASSETS.find((a) => a.id === ed.ui.object.assetId) ?? ASSETS[0];
  if (!asset) return Promise.resolve();
  if (asset.roomOnly) {
    ed.setStatus('rejected', '已拒绝：家具只能放进房间。请先进入建筑的房间，再用“添加家具”');
    return Promise.resolve();
  }
  if (asset.fromFile) {
    const pending = ed.pendingModel;
    if (!pending) {
      ed.setStatus('invalid', '请先在“对象”面板或右侧栏选择要导入的 GLB/glTF/OBJ 模型文件');
      return Promise.resolve();
    }
    ed.pendingModel = null;
    return placeModelFromFile(ed, pending.file, point, pending.kind).then(() => undefined);
  }
  const block = ed.layerEditable(KIND_LAYER[asset.kind]);
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return Promise.resolve();
  }
  return ed
    .execute(
      `放置${asset.name}`,
      () => {
        const object = newObject(ed, asset.kind, point, undefined, asset);
        if (!object) return { ok: false, message: 'Initialize semantic layers first' };
        if (!ed.ui.object.follow) {
          const h = ed.document.readSample(
            Math.round(
              (point.east - ed.document.describe().coordinates.originEast) /
                ed.document.describe().coordinates.spacingEast,
            ),
            Math.round(
              (point.north - ed.document.describe().coordinates.originNorth) /
                ed.document.describe().coordinates.spacingNorth,
            ),
          );
          object.anchor = 'FIXED_WORLD';
          object.transform = { ...object.transform, up: h.status === 'VALID' ? h.elevation : 0 };
        }
        const result = ed.sceneEditor.command({ kind: 'PUT_OBJECT', object });
        if (result.ok) queueMicrotask(() => selectObject(ed, object.id));
        return outcome(result);
      },
      { prepare: true },
    )
    .then(() => undefined);
}

/** Places a model picked from a file as an independent object (a building model goes to the building layer). */
export async function placeModelFromFile(
  ed: WorldEditor,
  file: File,
  point: MapPoint,
  kind: 'OBSTACLE' | 'BUILDING',
): Promise<boolean> {
  const format = file.name.split('.').at(-1)?.toUpperCase();
  if (format !== 'GLB' && format !== 'GLTF' && format !== 'OBJ') {
    ed.setStatus('invalid', '不支持的模型格式：请选择 GLB、glTF 或 OBJ');
    return false;
  }
  if (file.size > 8 * 1024 * 1024) {
    ed.setStatus('invalid', '模型文件超过 8 MB 上限');
    return false;
  }
  const block = ed.layerEditable(KIND_LAYER[kind]);
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return false;
  }
  const token = ed.session.token();
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const preview = await parseModelImport(
      { format, bytes, assetVersionId: crypto.randomUUID() },
      {
        isCurrent: () =>
          ed.session.token().expectedRevision === token.expectedRevision &&
          !ed.session.state().closed,
      },
    );
    const asset: { versionId: string; format: 'GLB' | 'GLTF' | 'OBJ'; bytes: Uint8Array } = {
      versionId: preview.assetVersionId,
      format,
      bytes: preview.originalBytes(),
    };
    preview.dispose();
    return ed.execute(
      '放置导入的模型',
      () => {
        const base = newObject(ed, kind, point, file.name.replace(/\.[^.]+$/, '').slice(0, 60));
        if (!base) return { ok: false, message: 'Initialize semantic layers first' };
        base.geometry = {
          ...base.geometry,
          type: 'MODEL',
          assetVersionId: asset.versionId,
          points: [],
        };
        const result = ed.sceneEditor.command({ kind: 'PUT_OBJECT', object: base, asset });
        if (result.ok) queueMicrotask(() => selectObject(ed, base.id));
        return outcome(result);
      },
      { prepare: true },
    );
  } catch (error) {
    ed.setStatus('rejected', `已拒绝：${messageOf(error)}`);
    return false;
  }
}

// ---- building edits -------------------------------------------------------------------------------

export function setBuildingFloors(
  ed: WorldEditor,
  id: string,
  count: number,
  floorSpacing: number,
  confirmRemoval: boolean,
): Promise<boolean> {
  return ed.execute(
    '修改楼层数',
    () => {
      if (!Number.isSafeInteger(count) || count < 1 || count > 64)
        return { ok: false, message: '楼层数需要是 1 到 64 的整数' };
      const proposal = previewBuildingFloorCount(
        ed.planning.snapshot(),
        id,
        count,
        floorSpacing,
        Array.from({ length: count * 2 }, () => crypto.randomUUID()),
        confirmRemoval,
      );
      return outcome(ed.sceneEditor.apply(proposal));
    },
    { prepare: true },
  );
}

export function applyRoadTemplate(
  ed: WorldEditor,
  id: string,
  template: keyof typeof ROAD_TEMPLATES,
): Promise<boolean> {
  return ed.execute(
    '套用道路规格',
    () => outcome(ed.sceneEditor.apply(previewRoadTemplate(ed.planning.snapshot(), id, template))),
    { prepare: true },
  );
}

// ---- hierarchy ---------------------------------------------------------------------------------------

export interface Ids {
  buildingId?: string | null;
  floorId?: string | null;
  roomId?: string | null;
  furnitureId?: string | null;
}

export function floorsOf(
  scene: ReturnType<WorldEditor['scene']>,
  buildingId: string,
): SceneObject[] {
  return (scene?.objects ?? []).filter((o) => o.parentId === buildingId && o.kind === 'FLOOR');
}

export function enterLevel(ed: WorldEditor, level: HierarchyLevel, ids: Ids = {}): void {
  const scene = ed.scene();
  const h = ed.ui.hierarchy;
  if (level === 'world') {
    ed.ui.hierarchy = {
      level: 'world',
      buildingId: null,
      floorId: null,
      roomId: null,
      furnitureId: null,
    };
    if (ed.projection) {
      ed.projection.cutaway = null;
      ed.projection.floor = null;
      ed.projection.refreshSelection();
    }
    ed.ui.selection = { kind: null, id: null };
    ed.sceneEditor.selected = null;
    ed.direct.select(null);
    ed.setStatus('ready', '已回到世界地图');
    void ed.projection?.draw();
    ed.redraw();
    return;
  }
  const buildingId = ids.buildingId ?? h.buildingId;
  const building = scene?.objects.find((o) => o.id === buildingId && o.kind === 'BUILDING');
  if (!scene || !building) return;
  const floors = floorsOf(scene, building.id);
  const floor = floors.find((f) => f.id === (ids.floorId ?? h.floorId)) ?? floors[0] ?? null;
  const room = level === 'room' || level === 'furn' ? (ids.roomId ?? h.roomId) : null;
  const furniture = level === 'furn' ? (ids.furnitureId ?? null) : null;
  const entering = h.level === 'world' || h.buildingId !== building.id;
  ed.ui.hierarchy = {
    level,
    buildingId: building.id,
    floorId: level === 'building' ? null : (floor?.id ?? null),
    roomId: room,
    furnitureId: furniture,
  };
  if (ed.projection) {
    ed.projection.cutaway = ed.ui.cutaway ? building.id : null;
    ed.projection.floor = level === 'building' ? null : (floor?.id ?? null);
  }
  const selectId =
    furniture ?? room ?? (level === 'building' ? building.id : (floor?.id ?? building.id));
  selectObject(ed, selectId);
  const names = {
    building: building.name,
    floor: floor?.name ?? '',
  };
  ed.setStatus(
    'ready',
    `室内编辑：${names.building}${level === 'floor' ? ` · ${names.floor}` : level === 'room' ? ' · 房间' : level === 'furn' ? ' · 家具' : ''}`,
  );
  if (entering) focusObject(ed, building);
  void ed.projection?.draw();
  ed.redraw();
}

export function setCutaway(ed: WorldEditor, on: boolean): void {
  ed.ui.cutaway = on;
  const b = ed.ui.hierarchy.buildingId;
  if (ed.projection) ed.projection.cutaway = on && b ? b : null;
  void ed.projection?.draw();
  ed.redraw();
  ed.notify();
}

/** The engine shows one floor at a time: a second press on the same floor shows the whole building again. */
export function soloFloor(ed: WorldEditor, floorId: string): void {
  const projection = ed.projection;
  if (!projection) return;
  projection.floor = projection.floor === floorId ? null : floorId;
  ed.ui.hiddenFloors = projection.floor ? [] : [];
  void projection.draw();
  ed.redraw();
  ed.notify();
}

export function restoreFullBuilding(ed: WorldEditor): void {
  ed.ui.cutaway = false;
  if (ed.projection) {
    ed.projection.cutaway = null;
    ed.projection.floor = null;
  }
  ed.ui.hiddenFloors = [];
  ed.setStatus('ready', '已恢复完整建筑显示');
  void ed.projection?.draw();
  ed.redraw();
  ed.notify();
}

/** Adds a subdivided interior room inside the currently active floor (strictly within floor bounds). */
export function addRoomToCurrentFloor(
  ed: WorldEditor,
  name?: string,
  targetFloorId?: string,
): Promise<boolean> {
  const sceneSnapshot = ed.scene();
  const floorId = targetFloorId ?? ed.ui.hierarchy.floorId;
  const floorObj = floorId ? sceneSnapshot?.objects.find((o) => o.id === floorId && o.kind === 'FLOOR') : undefined;
  const buildingId = floorObj?.parentId ?? ed.ui.hierarchy.buildingId;
  const block = ed.layerEditable('building');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return Promise.resolve(false);
  }
  if (!floorId || !buildingId) {
    ed.setStatus('rejected', '已拒绝：请先进入楼层再添加房间');
    return Promise.resolve(false);
  }
  return ed.execute(
    '添加房间',
    () => {
      const scene = ed.scene();
      const building = scene?.objects.find((o) => o.id === buildingId && o.kind === 'BUILDING');
      const floor = scene?.objects.find((o) => o.id === floorId && o.kind === 'FLOOR');
      const layerId = layerIdFor(ed, 'building');
      if (!building || !floor || !layerId) {
        return { ok: false, message: 'Select a building floor first' };
      }
      const floorPts = floor.geometry.points.length
        ? floor.geometry.points
        : [
            { east: -building.geometry.width / 2, north: -building.geometry.depth / 2 },
            { east: building.geometry.width / 2, north: -building.geometry.depth / 2 },
            { east: building.geometry.width / 2, north: building.geometry.depth / 2 },
            { east: -building.geometry.width / 2, north: building.geometry.depth / 2 },
          ];
      const xs = floorPts.map((p) => p.east);
      const ns = floorPts.map((p) => p.north);
      const minE = Math.min(...xs);
      const maxE = Math.max(...xs);
      const minN = Math.min(...ns);
      const maxN = Math.max(...ns);
      const spanE = maxE - minE;
      const spanN = maxN - minN;
      const existingRooms = (scene?.objects ?? []).filter(
        (o) => o.parentId === floor.id && o.kind === 'ROOM',
      );
      const slot = existingRooms.length % 4;
      const e0 = minE + (slot % 2 === 0 ? 0.15 : spanE * 0.5);
      const e1 = slot % 2 === 0 ? minE + spanE * 0.48 : maxE - 0.15;
      const n0 = minN + (slot < 2 ? 0.15 : spanN * 0.5);
      const n1 = slot < 2 ? minN + spanN * 0.48 : maxN - 0.15;
      const floorsCount = Math.max(1, floorsOf(scene, building.id).length);
      const roomHeight = Math.max(2.2, building.geometry.height / floorsCount - 0.2);
      const room = makeSceneObject(crypto.randomUUID(), layerId, 'ROOM', { east: 0, north: 0 });
      room.name = name?.trim() || `隔间 ${existingRooms.length + 1}`;
      room.parentId = floor.id;
      room.anchor = 'FIXED_WORLD';
      room.color = '#e2e8f0';
      room.transform = { east: 0, north: 0, up: 0.2, rotation: 0, scale: 1 };
      room.geometry = {
        type: 'POLYGON',
        points: [
          { east: e0, north: n0 },
          { east: e1, north: n0 },
          { east: e1, north: n1 },
          { east: e0, north: n1 },
        ],
        width: Math.max(1, e1 - e0),
        depth: Math.max(1, n1 - n0),
        height: roomHeight,
        curved: false,
      };
      const result = ed.sceneEditor.command({ kind: 'PUT_OBJECT', object: room });
      if (result.ok) {
        queueMicrotask(() => {
          enterLevel(ed, 'room', { buildingId: building.id, floorId: floor.id, roomId: room.id });
        });
      }
      return outcome(result);
    },
    { prepare: true },
  );
}

/** Adds a piece of furniture to the room currently open, at the room's centre. */
export function addFurniture(ed: WorldEditor, name: string): Promise<boolean> {
  const roomId = ed.ui.hierarchy.roomId;
  const block = ed.layerEditable('furn');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return Promise.resolve(false);
  }
  if (!roomId) {
    ed.setStatus('rejected', '已拒绝：家具只能放进房间。请先在层级里进入一个房间');
    return Promise.resolve(false);
  }
  return ed.execute(
    '添加家具',
    () => {
      const scene = ed.scene();
      const room = scene?.objects.find((o) => o.id === roomId && o.kind === 'ROOM');
      const layerId = layerIdFor(ed, 'furn');
      if (!room || !layerId)
        return { ok: false, message: 'Select a room before furniture placement' };
      const pts = room.geometry.points;
      const cx = pts.length ? pts.reduce((a, p) => a + p.east, 0) / pts.length : 0;
      const cy = pts.length ? pts.reduce((a, p) => a + p.north, 0) / pts.length : 0;
      const object = makeSceneObject(crypto.randomUUID(), layerId, 'FURNITURE', {
        east: cx,
        north: cy,
      });
      object.name = name;
      object.parentId = room.id;
      object.anchor = 'FIXED_WORLD';
      object.transform = {
        east: cx + (Math.random() - 0.5) * 2,
        north: cy + (Math.random() - 0.5) * 2,
        up: 0,
        rotation: 0,
        scale: 1,
      };
      const result = ed.sceneEditor.command({ kind: 'PUT_OBJECT', object });
      if (result.ok)
        queueMicrotask(() => {
          ed.ui.hierarchy = { ...ed.ui.hierarchy, level: 'furn', furnitureId: object.id };
          selectObject(ed, object.id);
        });
      return outcome(result);
    },
    { prepare: true },
  );
}

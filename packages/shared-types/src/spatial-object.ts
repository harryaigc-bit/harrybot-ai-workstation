// ============================================================================
// CR-07: unified spatial object model (WorldMap creative spatial editing)
//
// Pure data + pure functions, no Three.js and no I/O. Used by Main (authoritative validation on
// save) and by the Renderer (the shared editing draft). See docs/cr07/CR07_SPATIAL_OBJECT_CONTRACT.md.
//
// Frame: the WorldMap frame, x EAST, y NORTH, z UP, meters, right-handed. Rotations are degrees in
// intrinsic Z-X-Y order (yaw about up, pitch about the local east axis, roll about the local north
// axis). Transforms are RIGID (rotation + translation): resizing an object changes its `size`, never
// the world transform of its children.
// ============================================================================

export const SPATIAL_SCHEMA_VERSION = 1 as const;

export const SPATIAL_KINDS = [
  'OBSTACLE',
  'MOUNTAIN',
  'RIVER',
  'BUILDING',
  'FLOOR',
  'ROOM',
  'FURNITURE',
] as const;
export type SpatialKind = (typeof SPATIAL_KINDS)[number];

export const SPATIAL_LIMITS = {
  maxObjectsPerMap: 5000,
  maxDepth: 4,
  maxNameLength: 80,
  maxAbsPosition: 1_000_000,
  minSize: 0.01,
  maxSize: 100_000,
  maxRiverPoints: 256,
} as const;

/** Allowed parent kind per kind (null = directly under the WorldMap). */
export const SPATIAL_PARENT_RULES: Readonly<Record<SpatialKind, SpatialKind | null>> = {
  OBSTACLE: null,
  MOUNTAIN: null,
  RIVER: null,
  BUILDING: null,
  FLOOR: 'BUILDING',
  ROOM: 'FLOOR',
  FURNITURE: 'ROOM',
};

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface Rotation {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}
export interface SpatialTransform {
  readonly position: Vec3;
  readonly rotation: Rotation;
}

export const SPATIAL_PRIMITIVE_SHAPES = ['BOX', 'CYLINDER', 'CONE', 'ROOM_SHELL'] as const;
export type SpatialPrimitiveShape = (typeof SPATIAL_PRIMITIVE_SHAPES)[number];

export type SpatialRepresentation =
  | {
      readonly type: 'PRIMITIVE';
      readonly shape: SpatialPrimitiveShape;
      readonly color: string;
      readonly opacity?: number;
    }
  | {
      readonly type: 'PATH';
      readonly points: readonly { readonly x: number; readonly y: number }[];
      readonly width: number;
      readonly color: string;
    }
  | {
      /** Contract only: rendered as `fallbackShape` until a model loader is wired (CR-01 exact bytes). */
      readonly type: 'ASSET_MODEL';
      readonly assetId: string;
      readonly assetVersionId: string;
      readonly fallbackShape: SpatialPrimitiveShape;
      readonly color: string;
    };

export interface SpatialObject {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly kind: SpatialKind;
  readonly name: string;
  readonly parentId: string | null;
  /** Local to the parent (or to the WorldMap frame when parentId is null). */
  readonly transform: SpatialTransform;
  /** Meters: x east extent, y north extent, z height of the footprint box at the local origin. */
  readonly size: Vec3;
  readonly representation: SpatialRepresentation;
  readonly sortOrder: number;
  readonly schemaVersion: typeof SPATIAL_SCHEMA_VERSION;
}

/** The scene of one WorldMap as persisted: objects plus the optimistic revision. */
export interface SpatialSceneSnapshot {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly revision: number;
  readonly objects: readonly SpatialObject[];
}

export type SpatialScene = ReadonlyMap<string, SpatialObject>;

export const SPATIAL_ISSUE_CODES = [
  'SCHEMA',
  'ID_INVALID',
  'ID_DUPLICATE',
  'KIND_INVALID',
  'NAME_INVALID',
  'NUMBER_INVALID',
  'RANGE',
  'PARENT_MISSING',
  'PARENT_KIND',
  'PARENT_CYCLE',
  'DEPTH',
  'CROSS_PROJECT',
  'REPRESENTATION',
  'TOO_MANY_OBJECTS',
  'NOT_FOUND',
  'READ_ONLY',
] as const;
export type SpatialIssueCode = (typeof SPATIAL_ISSUE_CODES)[number];

export interface SpatialIssue {
  readonly code: SpatialIssueCode;
  readonly id: string | null;
  readonly message: string;
}

export type SpatialResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issue: SpatialIssue };

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

// ---- small helpers ---------------------------------------------------------------------------------

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** Rounds away binary noise so equal edits compare equal and persist stably. */
export const round6 = (n: number): number => {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};
const DEG = Math.PI / 180;
export function normalizeAngle(degrees: number): number {
  let a = degrees % 360;
  if (a > 180) a -= 360;
  else if (a <= -180) a += 360;
  return round6(a);
}
const issue = (code: SpatialIssueCode, id: string | null, message: string): SpatialIssue => ({
  code,
  id,
  message,
});
const fail = <T>(code: SpatialIssueCode, id: string | null, message: string): SpatialResult<T> => ({
  ok: false,
  issue: issue(code, id, message),
});
const ok = <T>(value: T): SpatialResult<T> => ({ ok: true, value });

// ---- rigid transform math (row-major 3x3 + translation) ----------------------------------------------

export interface Rigid {
  /** Row-major 3x3 rotation. */
  readonly r: readonly [number, number, number, number, number, number, number, number, number];
  readonly t: readonly [number, number, number];
}

export const RIGID_IDENTITY: Rigid = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** R = Rz(yaw) · Rx(pitch) · Ry(roll). */
export function rotationMatrix(rot: Rotation): Rigid['r'] {
  const cy = Math.cos(rot.yaw * DEG),
    sy = Math.sin(rot.yaw * DEG),
    cp = Math.cos(rot.pitch * DEG),
    sp = Math.sin(rot.pitch * DEG),
    cr = Math.cos(rot.roll * DEG),
    sr = Math.sin(rot.roll * DEG);
  return [
    cy * cr - sy * sp * sr,
    -sy * cp,
    cy * sr + sy * sp * cr,
    sy * cr + cy * sp * sr,
    cy * cp,
    sy * sr - cy * sp * cr,
    -cp * sr,
    sp,
    cp * cr,
  ];
}

export function rigidFromTransform(t: SpatialTransform): Rigid {
  return { r: rotationMatrix(t.rotation), t: [t.position.x, t.position.y, t.position.z] };
}

export function rigidMultiply(a: Rigid, b: Rigid): Rigid {
  const A = a.r,
    B = b.r;
  const at = (m: readonly number[], index: number): number => m[index] ?? 0;
  const r: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r.push(
        at(A, i * 3) * at(B, j) + at(A, i * 3 + 1) * at(B, 3 + j) + at(A, i * 3 + 2) * at(B, 6 + j),
      );
  const t: [number, number, number] = [
    A[0] * b.t[0] + A[1] * b.t[1] + A[2] * b.t[2] + a.t[0],
    A[3] * b.t[0] + A[4] * b.t[1] + A[5] * b.t[2] + a.t[1],
    A[6] * b.t[0] + A[7] * b.t[1] + A[8] * b.t[2] + a.t[2],
  ];
  return { r: r as unknown as Rigid['r'], t };
}

export function rigidInverse(a: Rigid): Rigid {
  const R = a.r;
  const rt: Rigid['r'] = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
  return {
    r: rt,
    t: [
      -(rt[0] * a.t[0] + rt[1] * a.t[1] + rt[2] * a.t[2]),
      -(rt[3] * a.t[0] + rt[4] * a.t[1] + rt[5] * a.t[2]),
      -(rt[6] * a.t[0] + rt[7] * a.t[1] + rt[8] * a.t[2]),
    ],
  };
}

export function rigidApply(a: Rigid, p: Vec3): Vec3 {
  const R = a.r;
  return {
    x: R[0] * p.x + R[1] * p.y + R[2] * p.z + a.t[0],
    y: R[3] * p.x + R[4] * p.y + R[5] * p.z + a.t[1],
    z: R[6] * p.x + R[7] * p.y + R[8] * p.z + a.t[2],
  };
}

/** Inverse of rotationMatrix (Z-X-Y). Gimbal lock at pitch ±90° resolves roll to 0. */
export function eulerFromRotation(m: Rigid['r']): Rotation {
  const sp = Math.max(-1, Math.min(1, m[7]));
  const pitch = Math.asin(sp);
  let yaw: number, roll: number;
  if (Math.abs(sp) < 1 - 1e-9) {
    yaw = Math.atan2(-m[1], m[4]);
    roll = Math.atan2(-m[6], m[8]);
  } else {
    roll = 0;
    yaw = Math.atan2(m[3], m[0]);
  }
  return {
    yaw: normalizeAngle(yaw / DEG),
    pitch: round6(pitch / DEG),
    roll: normalizeAngle(roll / DEG),
  };
}

export function transformFromRigid(a: Rigid): SpatialTransform {
  return {
    position: { x: round6(a.t[0]), y: round6(a.t[1]), z: round6(a.t[2]) },
    rotation: eulerFromRotation(a.r),
  };
}

// ---- defaults ------------------------------------------------------------------------------------------

export const ZERO_TRANSFORM: SpatialTransform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { yaw: 0, pitch: 0, roll: 0 },
};

export function defaultSize(kind: SpatialKind): Vec3 {
  switch (kind) {
    case 'OBSTACLE':
      return { x: 4, y: 4, z: 3 };
    case 'MOUNTAIN':
      return { x: 60, y: 60, z: 40 };
    case 'RIVER':
      return { x: 40, y: 8, z: 0.5 };
    case 'BUILDING':
      return { x: 12, y: 10, z: 9 };
    case 'FLOOR':
      return { x: 12, y: 10, z: 0.3 };
    case 'ROOM':
      return { x: 5, y: 4, z: 2.7 };
    case 'FURNITURE':
      return { x: 1.2, y: 0.6, z: 0.8 };
  }
}

export function defaultRepresentation(kind: SpatialKind): SpatialRepresentation {
  switch (kind) {
    case 'OBSTACLE':
      return { type: 'PRIMITIVE', shape: 'BOX', color: '#8b6f47' };
    case 'MOUNTAIN':
      return { type: 'PRIMITIVE', shape: 'CONE', color: '#6b7a5a' };
    case 'RIVER':
      return {
        type: 'PATH',
        points: [
          { x: -20, y: 0 },
          { x: 0, y: 4 },
          { x: 20, y: 0 },
        ],
        width: 6,
        color: '#3d7fb8',
      };
    case 'BUILDING':
      return { type: 'PRIMITIVE', shape: 'BOX', color: '#b9a98c', opacity: 0.35 };
    case 'FLOOR':
      return { type: 'PRIMITIVE', shape: 'BOX', color: '#9a8f7a' };
    case 'ROOM':
      return { type: 'PRIMITIVE', shape: 'ROOM_SHELL', color: '#d8cdb8' };
    case 'FURNITURE':
      return { type: 'PRIMITIVE', shape: 'BOX', color: '#a8553f' };
  }
}

// ---- validation -----------------------------------------------------------------------------------------

export function validateRepresentation(rep: unknown, id: string | null): SpatialIssue | null {
  if (typeof rep !== 'object' || rep === null) return issue('REPRESENTATION', id, '缺少几何表示');
  const r = rep as Record<string, unknown>;
  if (typeof r['color'] !== 'string' || !COLOR_PATTERN.test(r['color']))
    return issue('REPRESENTATION', id, '颜色必须是 #rrggbb');
  if (r['type'] === 'PRIMITIVE') {
    if (!SPATIAL_PRIMITIVE_SHAPES.includes(r['shape'] as SpatialPrimitiveShape))
      return issue('REPRESENTATION', id, '未知的基础形状');
    if (
      r['opacity'] !== undefined &&
      !(fin(r['opacity']) && r['opacity'] >= 0.05 && r['opacity'] <= 1)
    )
      return issue('REPRESENTATION', id, '透明度必须在 0.05 到 1 之间');
    return null;
  }
  if (r['type'] === 'PATH') {
    const pts = r['points'];
    if (!Array.isArray(pts) || pts.length < 2 || pts.length > SPATIAL_LIMITS.maxRiverPoints)
      return issue('REPRESENTATION', id, '路径需要 2 到 256 个点');
    for (const point of pts as unknown[]) {
      const p = point as { x?: unknown; y?: unknown } | null;
      if (!p || !fin(p.x) || !fin(p.y) || Math.abs(p.x) > 1e5 || Math.abs(p.y) > 1e5)
        return issue('REPRESENTATION', id, '路径点无效');
    }
    if (!(fin(r['width']) && r['width'] > 0 && r['width'] <= 1e4))
      return issue('REPRESENTATION', id, '路径宽度无效');
    return null;
  }
  if (r['type'] === 'ASSET_MODEL') {
    for (const k of ['assetId', 'assetVersionId']) {
      const ref = r[k];
      if (typeof ref !== 'string' || ref.trim() === '' || ref.length > 200)
        return issue('REPRESENTATION', id, '外部模型引用无效');
    }
    if (!SPATIAL_PRIMITIVE_SHAPES.includes(r['fallbackShape'] as SpatialPrimitiveShape))
      return issue('REPRESENTATION', id, '缺少后备形状');
    return null;
  }
  return issue('REPRESENTATION', id, '未知的几何表示类型');
}

/** What an untrusted object may look like before validation: every member can be missing or wrong. */
interface RawSpatialObject {
  readonly id?: unknown;
  readonly schemaVersion?: unknown;
  readonly kind?: unknown;
  readonly name?: unknown;
  readonly sortOrder?: unknown;
  readonly transform?: {
    readonly position?: Partial<Vec3> | null;
    readonly rotation?: Partial<Rotation> | null;
  } | null;
  readonly size?: Partial<Vec3> | null;
  readonly representation?: unknown;
}

/** Object-local checks (no scene context). The input is untrusted: it came from the UI, IPC or storage. */
export function validateSpatialObject(input: unknown): SpatialIssue | null {
  if (typeof input !== 'object' || input === null) return issue('SCHEMA', null, '对象无效');
  const o = input as RawSpatialObject;
  if (typeof o.id !== 'string' || !ID_PATTERN.test(o.id))
    return issue('ID_INVALID', typeof o.id === 'string' ? o.id : '', '对象 ID 无效');
  const id = o.id;
  if (o.schemaVersion !== SPATIAL_SCHEMA_VERSION) return issue('SCHEMA', id, '不支持的对象版本');
  if (typeof o.kind !== 'string' || !(SPATIAL_KINDS as readonly string[]).includes(o.kind))
    return issue('KIND_INVALID', id, '未知的对象类型');
  const kind = o.kind;
  if (
    typeof o.name !== 'string' ||
    o.name.trim().length === 0 ||
    o.name.length > SPATIAL_LIMITS.maxNameLength
  )
    return issue('NAME_INVALID', id, '名称必须是 1 到 80 个字符');
  if (!fin(o.sortOrder)) return issue('NUMBER_INVALID', id, '排序值无效');
  const position = o.transform?.position;
  const rotation = o.transform?.rotation;
  if (!position || !rotation) return issue('SCHEMA', id, '缺少变换');
  if (
    !fin(position.x) ||
    !fin(position.y) ||
    !fin(position.z) ||
    !fin(rotation.yaw) ||
    !fin(rotation.pitch) ||
    !fin(rotation.roll)
  )
    return issue('NUMBER_INVALID', id, '变换包含无效数值');
  const limit = SPATIAL_LIMITS.maxAbsPosition;
  if (Math.abs(position.x) > limit || Math.abs(position.y) > limit || Math.abs(position.z) > limit)
    return issue('RANGE', id, '位置超出范围');
  if (
    Math.abs(rotation.pitch) > 90 ||
    Math.abs(rotation.yaw) > 360 ||
    Math.abs(rotation.roll) > 360
  )
    return issue('RANGE', id, '旋转角度超出范围');
  const size = o.size;
  if (!size || !fin(size.x) || !fin(size.y) || !fin(size.z))
    return issue('NUMBER_INVALID', id, '尺寸无效');
  for (const n of [size.x, size.y, size.z])
    if (n < SPATIAL_LIMITS.minSize || n > SPATIAL_LIMITS.maxSize)
      return issue('RANGE', id, '尺寸超出范围');
  const rep = validateRepresentation(o.representation, id);
  if (rep) return rep;
  const type = (o.representation as { type: string }).type;
  if (kind === 'RIVER' && type !== 'PATH')
    return issue('REPRESENTATION', id, '河流必须使用路径表示');
  if (kind !== 'RIVER' && type === 'PATH')
    return issue('REPRESENTATION', id, '只有河流可以使用路径表示');
  return null;
}

/** Parent-kind rule for one object (parent may be absent when parentId is null). */
export function checkParentKind(
  o: SpatialObject,
  parent: SpatialObject | undefined,
): SpatialIssue | null {
  const required = SPATIAL_PARENT_RULES[o.kind];
  if (o.parentId === null) {
    return required === null
      ? null
      : issue('PARENT_KIND', o.id, `${o.kind} 必须放在 ${required} 内`);
  }
  if (!parent) return issue('PARENT_MISSING', o.id, '父对象不存在');
  if (required === null || parent.kind !== required)
    return issue('PARENT_KIND', o.id, `${o.kind} 不能放在 ${parent.kind} 内`);
  return null;
}

/** Full scene validation (used on save in Main and before save in the Renderer). */
export function validateSpatialScene(
  objects: readonly SpatialObject[],
  ctx: { readonly projectId: string; readonly worldMapId: string },
): readonly SpatialIssue[] {
  const issues: SpatialIssue[] = [];
  if (objects.length > SPATIAL_LIMITS.maxObjectsPerMap)
    return [issue('TOO_MANY_OBJECTS', null, `对象数量超过 ${SPATIAL_LIMITS.maxObjectsPerMap}`)];
  const byId = new Map<string, SpatialObject>();
  for (const o of objects) {
    const local = validateSpatialObject(o);
    if (local) {
      issues.push(local);
      continue;
    }
    if (byId.has(o.id)) {
      issues.push(issue('ID_DUPLICATE', o.id, '对象 ID 重复'));
      continue;
    }
    if (o.projectId !== ctx.projectId || o.worldMapId !== ctx.worldMapId)
      issues.push(issue('CROSS_PROJECT', o.id, '对象不属于当前项目/地图'));
    byId.set(o.id, o);
  }
  for (const o of byId.values()) {
    const parent = o.parentId === null ? undefined : byId.get(o.parentId);
    const pk = checkParentKind(o, parent);
    if (pk) issues.push(pk);
  }
  // cycles and depth (walk up with a hop budget)
  for (const o of byId.values()) {
    let hops = 0;
    let cur: SpatialObject | undefined = o;
    const seen = new Set<string>();
    while (cur && cur.parentId !== null) {
      if (seen.has(cur.id)) {
        issues.push(issue('PARENT_CYCLE', o.id, '父子关系存在循环'));
        break;
      }
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
      if (++hops > SPATIAL_LIMITS.maxDepth) {
        issues.push(issue('DEPTH', o.id, '层级过深'));
        break;
      }
    }
  }
  return issues;
}

// ---- scene helpers --------------------------------------------------------------------------------------

export function sceneFromObjects(objects: readonly SpatialObject[]): SpatialScene {
  return new Map(objects.map((o) => [o.id, o]));
}

export function childrenOf(scene: SpatialScene, id: string | null): SpatialObject[] {
  const out: SpatialObject[] = [];
  for (const o of scene.values()) if (o.parentId === id) out.push(o);
  return out.sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));
}

export function descendantsOf(scene: SpatialScene, id: string): SpatialObject[] {
  const out: SpatialObject[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop() as string;
    for (const c of childrenOf(scene, cur)) {
      out.push(c);
      stack.push(c.id);
    }
  }
  return out;
}

/** Deterministic order: parents before children, then sortOrder, then id. */
export function sceneToArray(scene: SpatialScene): SpatialObject[] {
  const out: SpatialObject[] = [];
  const walk = (parent: string | null, depth: number): void => {
    if (depth > SPATIAL_LIMITS.maxDepth + 1) return;
    for (const c of childrenOf(scene, parent)) {
      out.push(c);
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  // anything unreachable (should not happen in a valid scene) is appended deterministically
  if (out.length !== scene.size) {
    const seen = new Set(out.map((o) => o.id));
    for (const o of [...scene.values()].sort((a, b) => (a.id < b.id ? -1 : 1)))
      if (!seen.has(o.id)) out.push(o);
  }
  return out;
}

export function scenesEqual(a: readonly SpatialObject[], b: readonly SpatialObject[]): boolean {
  if (a.length !== b.length) return false;
  const bm = new Map(b.map((o) => [o.id, o]));
  for (const o of a) {
    const p = bm.get(o.id);
    if (!p || JSON.stringify(canonical(o)) !== JSON.stringify(canonical(p))) return false;
  }
  return true;
}

function canonical(o: SpatialObject): unknown {
  return {
    id: o.id,
    p: o.projectId,
    m: o.worldMapId,
    k: o.kind,
    n: o.name,
    par: o.parentId,
    t: [
      o.transform.position.x,
      o.transform.position.y,
      o.transform.position.z,
      o.transform.rotation.yaw,
      o.transform.rotation.pitch,
      o.transform.rotation.roll,
    ],
    s: [o.size.x, o.size.y, o.size.z],
    r: o.representation,
    so: o.sortOrder,
    v: o.schemaVersion,
  };
}

// ---- world transforms --------------------------------------------------------------------------------------

/** World rigid transform of an object (composition of its ancestors' local transforms). */
export function worldRigid(scene: SpatialScene, id: string): Rigid {
  const chain: SpatialObject[] = [];
  let cur = scene.get(id);
  let guard = 0;
  while (cur && guard++ <= SPATIAL_LIMITS.maxDepth + 1) {
    chain.push(cur);
    cur = cur.parentId === null ? undefined : scene.get(cur.parentId);
  }
  let acc: Rigid = RIGID_IDENTITY;
  for (const link of chain.reverse()) acc = rigidMultiply(acc, rigidFromTransform(link.transform));
  return acc;
}

export function worldPose(scene: SpatialScene, id: string): SpatialTransform | null {
  return scene.has(id) ? transformFromRigid(worldRigid(scene, id)) : null;
}

export interface FootprintPoint {
  readonly x: number;
  readonly y: number;
}

/** Plan-view footprint in world coordinates: a rectangle (4 points) or the river polyline. */
export function worldFootprint(scene: SpatialScene, id: string): FootprintPoint[] {
  const o = scene.get(id);
  if (!o) return [];
  const w = worldRigid(scene, id);
  const local: FootprintPoint[] =
    o.representation.type === 'PATH'
      ? o.representation.points.map((p) => ({ x: p.x, y: p.y }))
      : [
          { x: -o.size.x / 2, y: -o.size.y / 2 },
          { x: o.size.x / 2, y: -o.size.y / 2 },
          { x: o.size.x / 2, y: o.size.y / 2 },
          { x: -o.size.x / 2, y: o.size.y / 2 },
        ];
  return local.map((p) => {
    const q = rigidApply(w, { x: p.x, y: p.y, z: 0 });
    return { x: round6(q.x), y: round6(q.y) };
  });
}

// ---- edit operations (pure; each returns a NEW scene) -------------------------------------------------------

export interface CreateSpatialInput {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly kind: SpatialKind;
  readonly name?: string;
  readonly parentId?: string | null;
  readonly transform?: SpatialTransform;
  readonly size?: Vec3;
  readonly representation?: SpatialRepresentation;
}

const KIND_LABEL: Readonly<Record<SpatialKind, string>> = {
  OBSTACLE: '障碍物',
  MOUNTAIN: '山体',
  RIVER: '河流',
  BUILDING: '建筑',
  FLOOR: '楼层',
  ROOM: '房间',
  FURNITURE: '家具',
};
export const spatialKindLabel = (kind: SpatialKind): string => KIND_LABEL[kind];

function withObject(scene: SpatialScene, o: SpatialObject): SpatialScene {
  const next = new Map(scene);
  next.set(o.id, o);
  return next;
}

function depthOf(scene: SpatialScene, parentId: string | null): number {
  let d = 0;
  let cur = parentId === null ? undefined : scene.get(parentId);
  while (cur && d <= SPATIAL_LIMITS.maxDepth + 1) {
    d++;
    cur = cur.parentId === null ? undefined : scene.get(cur.parentId);
  }
  return d;
}

export function createSpatialObject(
  scene: SpatialScene,
  input: CreateSpatialInput,
): SpatialResult<SpatialScene> {
  if (scene.has(input.id)) return fail('ID_DUPLICATE', input.id, '对象 ID 重复');
  if (scene.size >= SPATIAL_LIMITS.maxObjectsPerMap)
    return fail('TOO_MANY_OBJECTS', null, '对象数量已达上限');
  const parentId = input.parentId ?? null;
  const siblings = childrenOf(scene, parentId);
  const size = input.size ?? defaultSize(input.kind);
  const o: SpatialObject = {
    id: input.id,
    projectId: input.projectId,
    worldMapId: input.worldMapId,
    kind: input.kind,
    name: input.name ?? `${KIND_LABEL[input.kind]} ${siblings.length + 1}`,
    parentId,
    transform: normalizeTransform(input.transform ?? ZERO_TRANSFORM),
    size: { x: round6(size.x), y: round6(size.y), z: round6(size.z) },
    representation: input.representation ?? defaultRepresentation(input.kind),
    sortOrder: siblings.length === 0 ? 0 : Math.max(...siblings.map((s) => s.sortOrder)) + 1,
    schemaVersion: SPATIAL_SCHEMA_VERSION,
  };
  const checked = checkAgainstScene(scene, o);
  if (checked) return { ok: false, issue: checked };
  return ok(withObject(scene, o));
}

function normalizeTransform(t: SpatialTransform): SpatialTransform {
  return {
    position: { x: round6(t.position.x), y: round6(t.position.y), z: round6(t.position.z) },
    rotation: {
      yaw: normalizeAngle(t.rotation.yaw),
      pitch: round6(t.rotation.pitch),
      roll: normalizeAngle(t.rotation.roll),
    },
  };
}

function checkAgainstScene(scene: SpatialScene, o: SpatialObject): SpatialIssue | null {
  const local = validateSpatialObject(o);
  if (local) return local;
  const parent = o.parentId === null ? undefined : scene.get(o.parentId);
  if (
    o.parentId !== null &&
    parent &&
    (parent.projectId !== o.projectId || parent.worldMapId !== o.worldMapId)
  )
    return issue('CROSS_PROJECT', o.id, '父对象属于其他项目/地图');
  const pk = checkParentKind(o, parent);
  if (pk) return pk;
  // cycle: the new parent must not be the object itself or one of its descendants
  let cur = parent;
  let hops = 0;
  while (cur) {
    if (cur.id === o.id) return issue('PARENT_CYCLE', o.id, '父子关系存在循环');
    if (++hops > SPATIAL_LIMITS.maxDepth + 1) return issue('DEPTH', o.id, '层级过深');
    cur = cur.parentId === null ? undefined : scene.get(cur.parentId);
  }
  if (depthOf(scene, o.parentId) + 1 > SPATIAL_LIMITS.maxDepth)
    return issue('DEPTH', o.id, '层级过深');
  return null;
}

function replace(
  scene: SpatialScene,
  id: string,
  change: (o: SpatialObject) => SpatialObject,
): SpatialResult<SpatialScene> {
  const o = scene.get(id);
  if (!o) return fail('NOT_FOUND', id, '对象不存在');
  const next = change(o);
  const checked = checkAgainstScene(scene, next);
  if (checked) return { ok: false, issue: checked };
  return ok(withObject(scene, next));
}

export function renameSpatialObject(
  scene: SpatialScene,
  id: string,
  name: string,
): SpatialResult<SpatialScene> {
  return replace(scene, id, (o) => ({ ...o, name }));
}

/** Local transform patch. Fields not mentioned (including z, pitch, roll) are preserved. */
export function setLocalTransform(
  scene: SpatialScene,
  id: string,
  patch: { readonly position?: Partial<Vec3>; readonly rotation?: Partial<Rotation> },
): SpatialResult<SpatialScene> {
  return replace(scene, id, (o) => ({
    ...o,
    transform: normalizeTransform({
      position: { ...o.transform.position, ...patch.position },
      rotation: { ...o.transform.rotation, ...patch.rotation },
    }),
  }));
}

/** Resize. For a river the path is scaled with the plan size so its shape follows the footprint. */
export function setSpatialSize(
  scene: SpatialScene,
  id: string,
  patch: Partial<Vec3>,
): SpatialResult<SpatialScene> {
  return replace(scene, id, (o) => {
    const size = {
      x: round6(patch.x ?? o.size.x),
      y: round6(patch.y ?? o.size.y),
      z: round6(patch.z ?? o.size.z),
    };
    let representation = o.representation;
    if (o.representation.type === 'PATH' && o.size.x > 0 && o.size.y > 0) {
      const sx = size.x / o.size.x,
        sy = size.y / o.size.y;
      representation = {
        ...o.representation,
        points: o.representation.points.map((p) => ({ x: round6(p.x * sx), y: round6(p.y * sy) })),
      };
    }
    return { ...o, size, representation };
  });
}

/** World-space move: components not given keep their current world value (so 2D moves keep z). */
export function moveWorld(
  scene: SpatialScene,
  id: string,
  target: { readonly x?: number; readonly y?: number; readonly z?: number },
): SpatialResult<SpatialScene> {
  const o = scene.get(id);
  if (!o) return fail('NOT_FOUND', id, '对象不存在');
  const world = worldRigid(scene, id);
  const desired: Rigid = {
    r: world.r,
    t: [target.x ?? world.t[0], target.y ?? world.t[1], target.z ?? world.t[2]],
  };
  const parentWorld = o.parentId === null ? RIGID_IDENTITY : worldRigid(scene, o.parentId);
  const local = transformFromRigid(rigidMultiply(rigidInverse(parentWorld), desired));
  return replace(scene, id, (cur) => ({
    ...cur,
    transform: normalizeTransform({ position: local.position, rotation: cur.transform.rotation }),
  }));
}

/** World-space rotation: only the given angles change in WORLD terms; the rest of the world pose is kept. */
export function rotateWorld(
  scene: SpatialScene,
  id: string,
  target: Partial<Rotation>,
): SpatialResult<SpatialScene> {
  const o = scene.get(id);
  if (!o) return fail('NOT_FOUND', id, '对象不存在');
  const world = transformFromRigid(worldRigid(scene, id));
  const desired = rigidFromTransform({
    position: world.position,
    rotation: { ...world.rotation, ...target },
  });
  const parentWorld = o.parentId === null ? RIGID_IDENTITY : worldRigid(scene, o.parentId);
  const local = transformFromRigid(rigidMultiply(rigidInverse(parentWorld), desired));
  return replace(scene, id, (cur) => ({
    ...cur,
    transform: normalizeTransform({ position: cur.transform.position, rotation: local.rotation }),
  }));
}

/** Change the parent. `keepWorld` (default) recomputes the local transform so the object does not jump. */
export function reparentSpatialObject(
  scene: SpatialScene,
  id: string,
  newParentId: string | null,
  options: { readonly keepWorld?: boolean } = {},
): SpatialResult<SpatialScene> {
  const o = scene.get(id);
  if (!o) return fail('NOT_FOUND', id, '对象不存在');
  const keepWorld = options.keepWorld ?? true;
  let transform = o.transform;
  if (keepWorld) {
    const world = worldRigid(scene, id);
    const parentWorld = newParentId === null ? RIGID_IDENTITY : worldRigid(scene, newParentId);
    transform = normalizeTransform(
      transformFromRigid(rigidMultiply(rigidInverse(parentWorld), world)),
    );
  }
  const siblings = childrenOf(scene, newParentId).filter((s) => s.id !== id);
  const sortOrder = siblings.length === 0 ? 0 : Math.max(...siblings.map((s) => s.sortOrder)) + 1;
  return replace(scene, id, (cur) => ({ ...cur, parentId: newParentId, transform, sortOrder }));
}

/** Deletes the object and its whole subtree. */
export function deleteSpatialSubtree(scene: SpatialScene, id: string): SpatialResult<SpatialScene> {
  if (!scene.has(id)) return fail('NOT_FOUND', id, '对象不存在');
  const next = new Map(scene);
  next.delete(id);
  for (const d of descendantsOf(scene, id)) next.delete(d.id);
  return ok(next);
}

/** Geometry substitution: identity, kind, parent, transform and size are preserved. */
export function replaceRepresentation(
  scene: SpatialScene,
  id: string,
  representation: SpatialRepresentation,
): SpatialResult<SpatialScene> {
  return replace(scene, id, (o) => ({ ...o, representation }));
}

/** River path editing (replaces the points; the footprint size follows the new extent). */
export function setRiverPath(
  scene: SpatialScene,
  id: string,
  points: readonly { readonly x: number; readonly y: number }[],
  width?: number,
): SpatialResult<SpatialScene> {
  const o = scene.get(id);
  if (!o) return fail('NOT_FOUND', id, '对象不存在');
  if (o.representation.type !== 'PATH') return fail('REPRESENTATION', id, '只有河流有路径');
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const ext = (a: number[]): number => (a.length ? Math.max(...a) - Math.min(...a) : 0);
  return replace(scene, id, (cur) => ({
    ...cur,
    size: {
      x: Math.max(SPATIAL_LIMITS.minSize, round6(ext(xs))),
      y: Math.max(SPATIAL_LIMITS.minSize, round6(ext(ys))),
      z: cur.size.z,
    },
    representation: {
      type: 'PATH',
      points: points.map((p) => ({ x: round6(p.x), y: round6(p.y) })),
      width: width ?? (cur.representation as { width: number }).width,
      color: (cur.representation as { color: string }).color,
    },
  }));
}

/** Valid parents for an object of `kind` in this scene (for the inspector's parent picker). */
export function allowedParents(
  scene: SpatialScene,
  kind: SpatialKind,
  excludeId?: string,
): SpatialObject[] {
  const required = SPATIAL_PARENT_RULES[kind];
  if (required === null) return [];
  const blocked = new Set<string>(
    excludeId ? [excludeId, ...descendantsOf(scene, excludeId).map((d) => d.id)] : [],
  );
  return sceneToArray(scene).filter((o) => o.kind === required && !blocked.has(o.id));
}

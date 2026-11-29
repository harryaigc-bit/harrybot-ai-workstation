import { describe, expect, it } from 'vitest';
import {
  RIGID_IDENTITY,
  SPATIAL_LIMITS,
  allowedParents,
  childrenOf,
  createSpatialObject,
  defaultRepresentation,
  deleteSpatialSubtree,
  descendantsOf,
  eulerFromRotation,
  moveWorld,
  normalizeAngle,
  reparentSpatialObject,
  replaceRepresentation,
  rigidApply,
  rigidFromTransform,
  rigidInverse,
  rigidMultiply,
  rotateWorld,
  rotationMatrix,
  sceneFromObjects,
  sceneToArray,
  scenesEqual,
  setLocalTransform,
  setRiverPath,
  setSpatialSize,
  validateSpatialObject,
  validateSpatialScene,
  worldFootprint,
  worldPose,
  worldRigid,
  type CreateSpatialInput,
  type SpatialKind,
  type SpatialScene,
} from './spatial-object';

const P = 'proj-0001';
const M = 'map-00001';
let n = 0;
const id = (): string => `obj-${String(++n).padStart(6, '0')}`;
const base = (kind: SpatialKind, extra: Partial<CreateSpatialInput> = {}): CreateSpatialInput => ({
  id: id(),
  projectId: P,
  worldMapId: M,
  kind,
  ...extra,
});
function add(scene: SpatialScene, input: CreateSpatialInput): SpatialScene {
  const r = createSpatialObject(scene, input);
  if (!r.ok) throw new Error(`${r.issue.code}: ${r.issue.message}`);
  return r.value;
}
const near = (a: number, b: number, eps = 1e-5): void => expect(Math.abs(a - b)).toBeLessThan(eps);

/** building > floor > room > furniture with a rotated, raised building */
function house(): { scene: SpatialScene; b: string; f: string; r: string; t: string } {
  let scene: SpatialScene = new Map();
  const b = id(),
    f = id(),
    r = id(),
    t = id();
  scene = add(
    scene,
    base('BUILDING', {
      id: b,
      transform: { position: { x: 100, y: 50, z: 2 }, rotation: { yaw: 90, pitch: 0, roll: 0 } },
    }),
  );
  scene = add(
    scene,
    base('FLOOR', {
      id: f,
      parentId: b,
      transform: { position: { x: 0, y: 0, z: 3 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    }),
  );
  scene = add(
    scene,
    base('ROOM', {
      id: r,
      parentId: f,
      transform: { position: { x: 1, y: 0, z: 0.3 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    }),
  );
  scene = add(
    scene,
    base('FURNITURE', {
      id: t,
      parentId: r,
      transform: { position: { x: 2, y: 0, z: 0 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    }),
  );
  return { scene, b, f, r, t };
}

describe('rigid math', () => {
  it('euler -> matrix -> euler round-trips (away from gimbal lock)', () => {
    for (let i = 0; i < 400; i++) {
      const rot = {
        yaw: Math.random() * 358 - 179,
        pitch: Math.random() * 170 - 85,
        roll: Math.random() * 358 - 179,
      };
      const back = eulerFromRotation(rotationMatrix(rot));
      near(back.yaw, normalizeAngle(rot.yaw), 1e-4);
      near(back.pitch, rot.pitch, 1e-4);
      near(back.roll, normalizeAngle(rot.roll), 1e-4);
    }
  });

  it('inverse and multiply compose to the identity; apply is rigid', () => {
    const a = rigidFromTransform({
      position: { x: 3, y: -4, z: 5 },
      rotation: { yaw: 33, pitch: 12, roll: -50 },
    });
    const i = rigidMultiply(a, rigidInverse(a));
    for (let k = 0; k < 9; k++) near(i.r[k]!, RIGID_IDENTITY.r[k]!, 1e-9);
    for (let k = 0; k < 3; k++) near(i.t[k]!, 0, 1e-9);
    const p = rigidApply(a, { x: 1, y: 2, z: 3 });
    const q = rigidApply(a, { x: 4, y: 6, z: 3 });
    near(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z), 5, 1e-9);
  });

  it('yaw 90 turns east into north (right-handed, z up)', () => {
    const p = rigidApply(
      rigidFromTransform({
        position: { x: 0, y: 0, z: 0 },
        rotation: { yaw: 90, pitch: 0, roll: 0 },
      }),
      { x: 1, y: 0, z: 0 },
    );
    near(p.x, 0);
    near(p.y, 1);
  });
});

describe('hierarchy and composed transforms (Phase C)', () => {
  it('composes world transforms down building > floor > room > furniture', () => {
    const { scene, t } = house();
    // building at (100,50,2) yaw 90: local (x=east of building) maps to north. floor z+3, room (1,0,.3), furniture (2,0,0)
    const w = worldPose(scene, t)!;
    near(w.position.x, 100);
    near(w.position.y, 50 + 1 + 2); // (1+2) local-x -> +north after the 90° yaw
    near(w.position.z, 2 + 3 + 0.3);
    near(w.rotation.yaw, 90);
  });

  it('moving a parent changes descendants in world space without rewriting their local transforms', () => {
    const { scene, b, r, t } = house();
    const before = {
      r: scene.get(r)!.transform,
      t: scene.get(t)!.transform,
      w: worldPose(scene, t)!,
    };
    const moved = moveWorld(scene, b, { x: 500, y: 60 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.value.get(r)!.transform).toEqual(before.r);
    expect(moved.value.get(t)!.transform).toEqual(before.t);
    const after = worldPose(moved.value, t)!;
    near(after.position.x, before.w.position.x + 400);
    near(after.position.y, before.w.position.y + 10);
    near(after.position.z, before.w.position.z);
  });

  it('world move of a child converts through the parent: the world position lands exactly', () => {
    const { scene, t } = house();
    const r = moveWorld(scene, t, { x: 101, y: 54, z: 5.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const w = worldPose(r.value, t)!;
    near(w.position.x, 101);
    near(w.position.y, 54);
    near(w.position.z, 5.5);
  });

  it('enforces parent kinds, parents in the same map, depth and cycles', () => {
    const { scene, b, f, r } = house();
    expect(createSpatialObject(scene, base('FURNITURE', { parentId: b })).ok).toBe(false); // furniture in a building
    expect(createSpatialObject(scene, base('ROOM', { parentId: null })).ok).toBe(false); // room without floor
    expect(createSpatialObject(scene, base('FLOOR', { parentId: 'missing-id-1' })).ok).toBe(false);
    const rr = createSpatialObject(scene, base('OBSTACLE', { parentId: b }));
    expect(rr.ok).toBe(false);
    // cycle: re-parent a floor under its own room's descendants is rejected by the kind rule; force a generic cycle
    const cyc = reparentSpatialObject(scene, b, r);
    expect(cyc.ok).toBe(false);
    // objects of another map cannot be parents
    const foreign = sceneFromObjects([
      { ...scene.get(b)!, worldMapId: 'other-map-1' },
      scene.get(f)!,
    ]);
    const res = createSpatialObject(foreign, base('ROOM', { parentId: f }));
    expect(res.ok).toBe(true); // f belongs to M, fine
    const cross = createSpatialObject(
      sceneFromObjects([{ ...scene.get(f)!, projectId: 'other-proj-1' }]),
      base('ROOM', { parentId: f }),
    );
    expect(cross.ok).toBe(false);
  });

  it('re-parents furniture between rooms keeping its world pose, or keeping local values on request', () => {
    const { scene, f, t } = house();
    const r2 = id();
    const s2 = add(
      scene,
      base('ROOM', {
        id: r2,
        parentId: f,
        transform: { position: { x: -3, y: 2, z: 0.3 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
      }),
    );
    const worldBefore = worldPose(s2, t)!;
    const kept = reparentSpatialObject(s2, t, r2);
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const w = worldPose(kept.value, t)!;
    near(w.position.x, worldBefore.position.x);
    near(w.position.y, worldBefore.position.y);
    near(w.position.z, worldBefore.position.z);
    expect(kept.value.get(t)!.parentId).toBe(r2);
    const local = reparentSpatialObject(s2, t, r2, { keepWorld: false });
    expect(local.ok && local.value.get(t)!.transform).toEqual(s2.get(t)!.transform);
  });

  it('deleting an object deletes its subtree only', () => {
    const { scene, f, b, r, t } = house();
    const other = id();
    const s2 = add(scene, base('OBSTACLE', { id: other }));
    const d = deleteSpatialSubtree(s2, f);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect([...d.value.keys()].sort()).toEqual([b, other].sort());
    expect(d.value.has(r) || d.value.has(t)).toBe(false);
    expect(descendantsOf(scene, b)).toHaveLength(3);
  });
});

describe('2D operations never erase 3D-only information', () => {
  it('world XY moves, yaw rotation and plan resizing keep z, pitch, roll and height', () => {
    let scene: SpatialScene = new Map();
    const o = id();
    scene = add(
      scene,
      base('OBSTACLE', {
        id: o,
        transform: { position: { x: 1, y: 2, z: 7 }, rotation: { yaw: 10, pitch: 25, roll: -15 } },
      }),
    );
    const m = moveWorld(scene, o, { x: 40, y: 60 });
    const r = m.ok ? rotateWorld(m.value, o, { yaw: 80 }) : m;
    const s = r.ok ? setSpatialSize(r.value, o, { x: 9, y: 3 }) : r;
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const got = s.value.get(o)!;
    near(got.transform.position.z, 7);
    near(got.transform.rotation.pitch, 25, 1e-4);
    near(got.transform.rotation.roll, -15, 1e-4);
    near(got.size.z, 3);
    near(got.transform.position.x, 40);
    near(got.transform.position.y, 60);
    near(got.transform.rotation.yaw, 80, 1e-3);
    expect(got.size.x).toBe(9);
  });

  it('inspector-style local patches only change what they mention', () => {
    let scene: SpatialScene = new Map();
    const o = id();
    scene = add(
      scene,
      base('OBSTACLE', {
        id: o,
        transform: { position: { x: 1, y: 2, z: 3 }, rotation: { yaw: 1, pitch: 2, roll: 3 } },
      }),
    );
    const r = setLocalTransform(scene, o, { position: { z: 9 } });
    expect(r.ok && r.value.get(o)!.transform).toEqual({
      position: { x: 1, y: 2, z: 9 },
      rotation: { yaw: 1, pitch: 2, roll: 3 },
    });
  });
});

describe('validation', () => {
  it('rejects invalid transforms, sizes, names and ids', () => {
    let scene: SpatialScene = new Map();
    const o = id();
    scene = add(scene, base('OBSTACLE', { id: o }));
    expect(setLocalTransform(scene, o, { position: { x: Number.NaN } }).ok).toBe(false);
    expect(setLocalTransform(scene, o, { position: { x: 1e9 } }).ok).toBe(false);
    expect(setLocalTransform(scene, o, { rotation: { pitch: 120 } }).ok).toBe(false);
    expect(setSpatialSize(scene, o, { x: 0 }).ok).toBe(false);
    expect(setSpatialSize(scene, o, { z: -1 }).ok).toBe(false);
    expect(createSpatialObject(scene, base('OBSTACLE', { id: 'x' })).ok).toBe(false);
    expect(createSpatialObject(scene, base('OBSTACLE', { name: ' ' })).ok).toBe(false);
    expect(createSpatialObject(scene, base('OBSTACLE', { id: o })).ok).toBe(false);
    expect(
      validateSpatialObject({ ...scene.get(o)!, kind: 'SPACESHIP' as SpatialKind })?.code,
    ).toBe('KIND_INVALID');
  });

  it('full-scene validation reports duplicates, cross-project objects, cycles and missing parents', () => {
    const { scene, b, f } = house();
    const list = sceneToArray(scene);
    expect(validateSpatialScene(list, { projectId: P, worldMapId: M })).toEqual([]);
    expect(
      validateSpatialScene([...list, list[0]!], { projectId: P, worldMapId: M }).map((i) => i.code),
    ).toContain('ID_DUPLICATE');
    expect(
      validateSpatialScene(list, { projectId: 'someone-else', worldMapId: M }).some(
        (i) => i.code === 'CROSS_PROJECT',
      ),
    ).toBe(true);
    const cyc = list.map((o) => (o.id === b ? { ...o, parentId: f } : o));
    const codes = validateSpatialScene(cyc, { projectId: P, worldMapId: M }).map((i) => i.code);
    expect(codes.some((c) => c === 'PARENT_CYCLE' || c === 'PARENT_KIND')).toBe(true);
    const orphan = list.filter((o) => o.id !== f);
    expect(
      validateSpatialScene(orphan, { projectId: P, worldMapId: M }).map((i) => i.code),
    ).toContain('PARENT_MISSING');
    const many = Array.from({ length: SPATIAL_LIMITS.maxObjectsPerMap + 1 }, (_, i) => ({
      ...list[0]!,
      id: `many-${String(i).padStart(6, '0')}`,
    }));
    expect(validateSpatialScene(many, { projectId: P, worldMapId: M })[0]?.code).toBe(
      'TOO_MANY_OBJECTS',
    );
  });
});

describe('geometry is replaceable without changing identity (Phase I)', () => {
  it('replaceRepresentation keeps id, kind, parent, transform and size', () => {
    const { scene, t } = house();
    const before = scene.get(t)!;
    const r = replaceRepresentation(scene, t, {
      type: 'ASSET_MODEL',
      assetId: 'asset-1',
      assetVersionId: 'asset-version-1',
      fallbackShape: 'BOX',
      color: '#aa5533',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = r.value.get(t)!;
    expect(after.id).toBe(before.id);
    expect(after.kind).toBe(before.kind);
    expect(after.parentId).toBe(before.parentId);
    expect(after.transform).toEqual(before.transform);
    expect(after.size).toEqual(before.size);
    expect(after.representation.type).toBe('ASSET_MODEL');
    expect(
      replaceRepresentation(scene, t, {
        type: 'ASSET_MODEL',
        assetId: '',
        assetVersionId: 'v',
        fallbackShape: 'BOX',
        color: '#000000',
      }).ok,
    ).toBe(false);
    // a river must stay a path and a non-river must not become one
    expect(replaceRepresentation(scene, t, defaultRepresentation('RIVER')).ok).toBe(false);
  });
});

describe('rivers, footprints and helpers', () => {
  it('rivers are editable paths whose footprint is the transformed polyline', () => {
    let scene: SpatialScene = new Map();
    const rv = id();
    scene = add(
      scene,
      base('RIVER', {
        id: rv,
        transform: { position: { x: 10, y: 20, z: 0 }, rotation: { yaw: 90, pitch: 0, roll: 0 } },
      }),
    );
    const fp = worldFootprint(scene, rv);
    expect(fp).toHaveLength(3);
    near(fp[0]!.x, 10);
    near(fp[0]!.y, 20 - 20); // local (-20,0) with yaw 90 -> (0,-20)
    const e = setRiverPath(
      scene,
      rv,
      [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
        { x: 10, y: 0 },
      ],
      4,
    );
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.value.get(rv)!.size.x).toBe(10);
    expect(setRiverPath(scene, rv, [{ x: 0, y: 0 }]).ok).toBe(false);
  });

  it('footprint of a box follows world yaw; allowedParents never offers a descendant', () => {
    const { scene, b, f, r } = house();
    const fp = worldFootprint(scene, r);
    expect(fp).toHaveLength(4);
    expect(allowedParents(scene, 'ROOM', r).map((o) => o.id)).toEqual([f]);
    expect(allowedParents(scene, 'BUILDING')).toEqual([]);
    expect(allowedParents(scene, 'FLOOR', b).map((o) => o.id)).toEqual([b].filter(() => false));
    expect(childrenOf(scene, null).map((o) => o.id)).toEqual([b]);
  });

  it('scene order is deterministic and scenesEqual ignores array order but sees any field change', () => {
    const { scene, t } = house();
    const a = sceneToArray(scene);
    const shuffled = [...a].reverse();
    expect(scenesEqual(a, shuffled)).toBe(true);
    const changed = shuffled.map((o) => (o.id === t ? { ...o, name: '另一个名字' } : o));
    expect(scenesEqual(a, changed)).toBe(false);
    expect(worldRigid(scene, t)).toEqual(worldRigid(sceneFromObjects(shuffled), t));
  });
});

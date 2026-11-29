/**
 * CR-07: connects the ONE spatial draft to the 3D viewport. Pure translation: the draft owns the truth and
 * validates every edit; the viewport only displays composed world transforms and reports intents.
 */
import {
  sceneFromObjects,
  worldPose,
  worldRigid,
  type SpatialObject,
} from '@hairuibo/shared-types';
import type {
  SpatialDisplayObject,
  SpatialHostBinding,
  SpatialHostSnapshot,
  SpatialShape,
} from '../world-map-3d/spatial-types';
import type { SpatialDraftState, SpatialDraftStore } from './spatialDraftStore';

/** Composed world transforms, hierarchy depth and display shape for every object (parents first). */
export function toDisplayObjects(objects: readonly SpatialObject[]): SpatialDisplayObject[] {
  const scene = sceneFromObjects(objects);
  const depthOf = (o: SpatialObject): number => {
    let depth = 0;
    for (let cur = o, guard = 0; cur.parentId !== null && guard < 16; guard++) {
      const parent = scene.get(cur.parentId);
      if (!parent) break;
      depth++;
      cur = parent;
    }
    return depth;
  };
  return objects.map((o) => {
    const rep = o.representation;
    const rigid = worldRigid(scene, o.id);
    const shape: SpatialShape =
      rep.type === 'PATH' ? 'PATH' : rep.type === 'ASSET_MODEL' ? rep.fallbackShape : rep.shape;
    return {
      id: o.id,
      depth: depthOf(o),
      shape,
      color: rep.color,
      opacity: rep.type === 'PRIMITIVE' ? (rep.opacity ?? 1) : 1,
      size: [o.size.x, o.size.y, o.size.z],
      ...(rep.type === 'PATH' ? { pathPoints: rep.points, pathWidth: rep.width } : {}),
      world: { r: rigid.r, t: rigid.t },
      worldYaw: worldPose(scene, o.id)?.rotation.yaw ?? 0,
    };
  });
}

export function createSpatial3dBinding(store: SpatialDraftStore): SpatialHostBinding {
  let last: { state: SpatialDraftState; snapshot: SpatialHostSnapshot } | null = null;
  const objectsCache = {
    source: null as readonly SpatialObject[] | null,
    display: [] as SpatialDisplayObject[],
  };
  const snapshotOf = (state: SpatialDraftState): SpatialHostSnapshot => {
    if (objectsCache.source !== state.objects) {
      objectsCache.source = state.objects;
      objectsCache.display = toDisplayObjects(state.objects);
    }
    return {
      objects: objectsCache.display,
      selectedId: state.selectedId,
      tool: state.tool === 'rotate' ? 'rotate' : state.tool === 'scale' ? 'scale' : 'select',
      editable: !state.readOnly && state.phase === 'READY',
    };
  };
  return {
    subscribe: store.subscribe,
    getSnapshot: () => {
      const state = store.getState();
      if (last?.state === state) return last.snapshot;
      const next = snapshotOf(state);
      const prev = last?.snapshot;
      // keep the previous reference when nothing the viewport shows changed (e.g. a notice or revision)
      const snapshot =
        prev &&
        prev.objects === next.objects &&
        prev.selectedId === next.selectedId &&
        prev.tool === next.tool &&
        prev.editable === next.editable
          ? prev
          : next;
      last = { state, snapshot };
      return snapshot;
    },
    handlers: {
      select: (id) => store.select(id),
      move: (id, world) => void store.moveWorld(id, world),
      rotate: (id, yaw) => void store.rotateWorld(id, { yaw }),
      scale: (id, size) => void store.setSize(id, size),
    },
  };
}

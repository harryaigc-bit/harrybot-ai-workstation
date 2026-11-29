/**
 * SpatialDraftStore — CR-07: the ONE editable draft of the active map's spatial objects.
 *
 * Framework-free (React reads it through subscribe/getState). The 2D editor and the 3D editor read and
 * mutate THIS state; there is no second copy. Every mutation is validated by the shared contract and
 * applied as a pure operation; nothing is persisted until `save()` is called explicitly.
 *
 * Identity safety (same rules as the P1 WorldMapStore):
 * - `bind()` starts a new epoch whenever the project/map identity changes; every asynchronous reply
 *   (load, save) carries the epoch it started in and is dropped if it is no longer current.
 * - An unsaved draft is never saved or discarded silently and never leaks: when the identity changes it
 *   is PARKED in memory under its own project+map key (module-level, so it also survives leaving the
 *   page) and restored only when that exact project+map is bound again. A notice says so.
 * - Read-only projects refuse every mutation and every save.
 * - Save uses the optimistic revision of the last load/save; a conflict keeps the draft and says so.
 */

import {
  allowedParents,
  createSpatialObject,
  defaultSize,
  deleteSpatialSubtree,
  moveWorld,
  renameSpatialObject,
  reparentSpatialObject,
  replaceRepresentation,
  rotateWorld,
  sceneFromObjects,
  sceneToArray,
  setLocalTransform,
  setRiverPath,
  setSpatialSize,
  validateSpatialScene,
  worldPose,
  type Rotation,
  type SpatialIssue,
  type SpatialKind,
  type SpatialObject,
  type SpatialRepresentation,
  type SpatialResult,
  type SpatialScene,
  type SpatialSceneSnapshot,
  type Vec3,
} from '@hairuibo/shared-types';
import type { WorldMapApi } from '../world-map/worldMapApi';

export type SpatialApi = Pick<WorldMapApi, 'loadWorldMapSpatialScene' | 'saveWorldMapSpatialScene'>;
export type SpatialTool = 'select' | 'translate' | 'rotate' | 'scale';
export type SpatialPhase = 'IDLE' | 'LOADING' | 'READY' | 'SAVING' | 'ERROR';

export interface SpatialIdentity {
  readonly projectId: string;
  readonly worldMapId: string;
}

export interface SpatialDraftState {
  readonly identity: SpatialIdentity | null;
  readonly readOnly: boolean;
  readonly phase: SpatialPhase;
  /** Objects in deterministic order (parents first). Replaced by a new array on every change. */
  readonly objects: readonly SpatialObject[];
  readonly selectedId: string | null;
  readonly tool: SpatialTool;
  /** When set, the next map click in 2D creates an object of this kind. */
  readonly createKind: SpatialKind | null;
  readonly dirty: boolean;
  /** Revision the draft is based on (the last load/save). */
  readonly revision: number;
  /** Last user-visible problem (rejected edit, failed load/save). */
  readonly error: { readonly code: string; readonly message: string } | null;
  /** True after a save was refused because the saved scene changed elsewhere. */
  readonly conflict: boolean;
  readonly notice: string | null;
  /** Unsaved drafts of OTHER maps/projects kept in memory (never shown as part of this scene). */
  readonly parkedCount: number;
}

interface ParkedDraft {
  readonly objects: readonly SpatialObject[];
  readonly baseline: readonly SpatialObject[];
  readonly revision: number;
  readonly selectedId: string | null;
}

/** In-memory only. Keyed by project + map: another identity can never read it. */
const PARKED = new Map<string, ParkedDraft>();
const keyOf = (i: SpatialIdentity): string => `${i.projectId}\u0000${i.worldMapId}`;
export function clearParkedSpatialDrafts(): void {
  PARKED.clear();
}
export function hasParkedSpatialDraft(identity: SpatialIdentity): boolean {
  return PARKED.has(keyOf(identity));
}

export function newSpatialId(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return `obj-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const EMPTY: SpatialDraftState = {
  identity: null,
  readOnly: false,
  phase: 'IDLE',
  objects: [],
  selectedId: null,
  tool: 'select',
  createKind: null,
  dirty: false,
  revision: 0,
  error: null,
  conflict: false,
  notice: null,
  parkedCount: 0,
};

function errorOf(e: unknown): { code: string; message: string } {
  const r = (typeof e === 'object' && e !== null ? e : {}) as { code?: unknown; message?: unknown };
  let code = typeof r.code === 'string' ? r.code : 'UNKNOWN';
  let message = typeof r.message === 'string' ? r.message : '操作失败';
  // IPC rejections carry their typed payload as JSON text in the message
  if (typeof r.message === 'string' && r.message.startsWith('{')) {
    try {
      const p = JSON.parse(r.message) as { code?: string; message?: string };
      if (typeof p.code === 'string') code = p.code;
      if (typeof p.message === 'string') message = p.message;
    } catch {
      /* not JSON */
    }
  }
  return { code, message };
}

const REVISION_CONFLICT = 'HAIRUIBO_WORLDMAP_E_1621';
const READ_ONLY = 'HAIRUIBO_WORLDMAP_E_1607';

type Listener = () => void;

export class SpatialDraftStore {
  private state: SpatialDraftState = EMPTY;
  private scene: SpatialScene = new Map();
  private baseline: readonly SpatialObject[] = [];
  private baselineById = new Map<string, SpatialObject>();
  private epoch = 0;
  private readonly listeners = new Set<Listener>();
  private disposed = false;

  constructor(
    private readonly api: SpatialApi,
    private readonly newId: () => string = newSpatialId,
  ) {}

  // ---- subscription (useSyncExternalStore) -----------------------------------------------------
  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getState = (): SpatialDraftState => this.state;
  /** The current scene as a map (for composed-transform queries by editors). */
  getScene(): SpatialScene {
    return this.scene;
  }

  private emit(patch: Partial<SpatialDraftState>): void {
    this.state = { ...this.state, ...patch, parkedCount: PARKED.size };
    for (const l of [...this.listeners]) l();
  }
  private setScene(next: SpatialScene, patch: Partial<SpatialDraftState> = {}): void {
    this.scene = next;
    const objects = sceneToArray(next);
    this.emit({ objects, dirty: !this.sameAsBaseline(next), error: null, ...patch });
  }
  private sameAsBaseline(scene: SpatialScene): boolean {
    if (scene.size !== this.baselineById.size) return false;
    for (const o of scene.values()) {
      const b = this.baselineById.get(o.id);
      if (!b) return false;
      if (b !== o && JSON.stringify(b) !== JSON.stringify(o)) return false;
    }
    return true;
  }
  private setBaseline(objects: readonly SpatialObject[]): void {
    this.baseline = objects;
    this.baselineById = new Map(objects.map((o) => [o.id, o]));
  }

  // ---- identity ---------------------------------------------------------------------------------
  /**
   * Bind the draft to a project/map (or null). The same identity keeps the draft; another identity parks
   * an unsaved draft and loads the new one (restoring a parked draft of that exact identity).
   */
  bind(identity: SpatialIdentity | null, readOnly = false): void {
    // A dispose (page unmount, or React's StrictMode probe) is reversible: binding again re-arms the store.
    const wasDisposed = this.disposed;
    if (wasDisposed) {
      this.disposed = false;
      if (identity) PARKED.delete(keyOf(identity)); // we are live again: a parked copy would be stale
    }
    const cur = this.state.identity;
    const same =
      (cur === null && identity === null) ||
      (cur !== null && identity !== null && keyOf(cur) === keyOf(identity));
    if (same) {
      if (this.state.readOnly !== readOnly) this.emit({ readOnly });
      // the dispose invalidated an in-flight load: start it again
      if (wasDisposed && identity !== null && this.state.phase === 'LOADING') {
        this.epoch++;
        void this.load(this.epoch, identity);
      }
      return;
    }
    let notice: string | null = null;
    if (cur !== null && this.state.dirty) {
      PARKED.set(keyOf(cur), {
        objects: this.state.objects,
        baseline: this.baseline,
        revision: this.state.revision,
        selectedId: this.state.selectedId,
      });
      notice = '上一张地图中未保存的空间改动已暂存，返回该地图时可恢复';
    }
    this.epoch++;
    this.scene = new Map();
    this.setBaseline([]);
    if (identity === null) {
      this.emit({ ...EMPTY, notice, readOnly });
      return;
    }
    const parked = PARKED.get(keyOf(identity));
    if (parked && !readOnly) {
      PARKED.delete(keyOf(identity));
      this.setBaseline(parked.baseline);
      this.scene = sceneFromObjects(parked.objects);
      this.emit({
        ...EMPTY,
        identity,
        readOnly,
        phase: 'READY',
        objects: sceneToArray(this.scene),
        selectedId:
          parked.selectedId && this.scene.has(parked.selectedId) ? parked.selectedId : null,
        revision: parked.revision,
        dirty: !this.sameAsBaseline(this.scene),
        notice: '已恢复这张地图上未保存的空间改动',
      });
      return;
    }
    if (parked && readOnly) PARKED.delete(keyOf(identity));
    this.emit({
      ...EMPTY,
      identity,
      readOnly,
      phase: 'LOADING',
      notice: parked && readOnly ? '项目为只读：未保存的空间改动已放弃' : notice,
    });
    void this.load(this.epoch, identity);
  }

  private async load(epoch: number, identity: SpatialIdentity): Promise<void> {
    try {
      const snapshot = await this.api.loadWorldMapSpatialScene({
        projectId: identity.projectId,
        worldMapId: identity.worldMapId,
      });
      if (this.stale(epoch)) return;
      this.applySnapshot(snapshot, identity);
    } catch (e) {
      if (this.stale(epoch)) return;
      this.emit({ phase: 'ERROR', error: errorOf(e) });
    }
  }

  private stale(epoch: number): boolean {
    return this.disposed || epoch !== this.epoch;
  }

  private applySnapshot(snapshot: SpatialSceneSnapshot, identity: SpatialIdentity): void {
    // a reply for another identity can never populate this one (defence in depth next to the epoch)
    if (snapshot.projectId !== identity.projectId || snapshot.worldMapId !== identity.worldMapId) {
      this.emit({
        phase: 'ERROR',
        error: { code: 'IDENTITY_MISMATCH', message: '空间场景与当前地图不匹配' },
      });
      return;
    }
    this.setBaseline(snapshot.objects);
    this.scene = sceneFromObjects(snapshot.objects);
    this.emit({
      phase: 'READY',
      objects: sceneToArray(this.scene),
      selectedId:
        this.state.selectedId && this.scene.has(this.state.selectedId)
          ? this.state.selectedId
          : null,
      revision: snapshot.revision,
      dirty: false,
      error: null,
      conflict: false,
    });
  }

  /** Replace the draft with the saved scene (explicit user action after a conflict or to start over). */
  async reloadFromServer(): Promise<void> {
    const id = this.state.identity;
    if (!id || this.disposed) return;
    this.epoch++;
    this.emit({ phase: 'LOADING', error: null, conflict: false });
    await this.load(this.epoch, id);
  }

  // ---- UI state ---------------------------------------------------------------------------------
  select(id: string | null): void {
    if (id !== null && !this.scene.has(id)) return;
    if (id !== this.state.selectedId) this.emit({ selectedId: id });
  }
  setTool(tool: SpatialTool): void {
    this.emit({ tool });
  }
  setCreateKind(kind: SpatialKind | null): void {
    this.emit({ createKind: kind });
  }
  clearNotice(): void {
    if (this.state.notice !== null) this.emit({ notice: null });
  }

  // ---- mutations --------------------------------------------------------------------------------
  private canEdit(): SpatialIssue | null {
    if (this.state.identity === null || this.state.phase !== 'READY')
      return { code: 'NOT_FOUND', id: null, message: '空间场景尚未就绪' };
    if (this.state.readOnly)
      return { code: 'READ_ONLY', id: null, message: '当前项目为只读，无法修改空间对象' };
    return null;
  }

  private apply(
    fn: (scene: SpatialScene) => SpatialResult<SpatialScene>,
    after?: (next: SpatialScene) => Partial<SpatialDraftState>,
  ): SpatialResult<SpatialScene> {
    const blocked = this.canEdit();
    if (blocked) {
      this.emit({ error: { code: blocked.code, message: blocked.message } });
      return { ok: false, issue: blocked };
    }
    const r = fn(this.scene);
    if (!r.ok) {
      this.emit({ error: { code: r.issue.code, message: r.issue.message } });
      return r;
    }
    this.setScene(r.value, after?.(r.value) ?? {});
    return r;
  }

  /**
   * Create an object. `at` is a WORLD position (map frame); for a child object the local transform is
   * derived so the object really lands there. Returns the new id.
   */
  create(
    kind: SpatialKind,
    options: {
      parentId?: string | null;
      at?: { x: number; y: number; z?: number };
      name?: string;
    } = {},
  ): SpatialResult<string> {
    const identity = this.state.identity;
    const id = this.newId();
    if (identity === null)
      return { ok: false, issue: { code: 'NOT_FOUND', id: null, message: '空间场景尚未就绪' } };
    const parentId = options.parentId ?? null;
    const parent = parentId === null ? undefined : this.scene.get(parentId);
    const siblings = [...this.scene.values()].filter((o) => o.parentId === parentId);
    // sensible local defaults per kind: floors stack, rooms sit on the slab, furniture on the room floor
    let local = { x: 0, y: 0, z: 0 };
    if (kind === 'FLOOR') local = { x: 0, y: 0, z: siblings.length * (parent ? 3.2 : 0) };
    if (kind === 'ROOM') local = { x: 0, y: 0, z: 0.3 };
    const r = this.apply(
      (scene) => {
        const created = createSpatialObject(scene, {
          id,
          projectId: identity.projectId,
          worldMapId: identity.worldMapId,
          kind,
          parentId,
          ...(options.name !== undefined ? { name: options.name } : {}),
          transform: { position: local, rotation: { yaw: 0, pitch: 0, roll: 0 } },
        });
        if (!created.ok || options.at === undefined) return created;
        return moveWorld(created.value, id, {
          x: options.at.x,
          y: options.at.y,
          ...(options.at.z !== undefined ? { z: options.at.z } : {}),
        });
      },
      () => ({ selectedId: id }),
    );
    return r.ok ? { ok: true, value: id } : r;
  }

  moveWorld(
    id: string,
    target: { x?: number; y?: number; z?: number },
  ): SpatialResult<SpatialScene> {
    return this.apply((s) => moveWorld(s, id, target));
  }
  rotateWorld(id: string, target: Partial<Rotation>): SpatialResult<SpatialScene> {
    return this.apply((s) => rotateWorld(s, id, target));
  }
  setLocal(
    id: string,
    patch: { position?: Partial<Vec3>; rotation?: Partial<Rotation> },
  ): SpatialResult<SpatialScene> {
    return this.apply((s) => setLocalTransform(s, id, patch));
  }
  setSize(id: string, patch: Partial<Vec3>): SpatialResult<SpatialScene> {
    return this.apply((s) => setSpatialSize(s, id, patch));
  }
  rename(id: string, name: string): SpatialResult<SpatialScene> {
    return this.apply((s) => renameSpatialObject(s, id, name));
  }
  reparent(id: string, parentId: string | null, keepWorld = true): SpatialResult<SpatialScene> {
    return this.apply((s) => reparentSpatialObject(s, id, parentId, { keepWorld }));
  }
  replaceRepresentation(
    id: string,
    representation: SpatialRepresentation,
  ): SpatialResult<SpatialScene> {
    return this.apply((s) => replaceRepresentation(s, id, representation));
  }
  setRiverPath(
    id: string,
    points: readonly { x: number; y: number }[],
    width?: number,
  ): SpatialResult<SpatialScene> {
    return this.apply((s) => setRiverPath(s, id, points, width));
  }
  /** Deletes the object and its subtree. */
  remove(id: string): SpatialResult<SpatialScene> {
    return this.apply(
      (s) => deleteSpatialSubtree(s, id),
      (next) => ({
        selectedId:
          this.state.selectedId && next.has(this.state.selectedId) ? this.state.selectedId : null,
      }),
    );
  }

  /** World pose of an object (composed through its ancestors). */
  poseOf(id: string): ReturnType<typeof worldPose> {
    return worldPose(this.scene, id);
  }
  parentsFor(kind: SpatialKind, excludeId?: string): SpatialObject[] {
    return allowedParents(this.scene, kind, excludeId);
  }
  defaultSizeOf(kind: SpatialKind): Vec3 {
    return defaultSize(kind);
  }

  // ---- save / discard -----------------------------------------------------------------------------
  /** Throw the unsaved changes away (the saved scene on the server is not touched). */
  discard(): void {
    if (this.state.identity === null) return;
    const blocked = this.state.phase === 'SAVING';
    if (blocked) return;
    this.scene = sceneFromObjects(this.baseline);
    this.emit({
      objects: sceneToArray(this.scene),
      dirty: false,
      error: null,
      conflict: false,
      selectedId:
        this.state.selectedId && this.scene.has(this.state.selectedId)
          ? this.state.selectedId
          : null,
    });
  }

  /** Explicit Save: validated here and again by Main; persists the whole scene. */
  async save(): Promise<boolean> {
    const identity = this.state.identity;
    if (identity === null || this.disposed) return false;
    if (this.state.readOnly) {
      this.emit({ error: { code: 'READ_ONLY', message: '当前项目为只读，无法保存空间对象' } });
      return false;
    }
    if (this.state.phase !== 'READY') return false;
    const issues = validateSpatialScene(this.state.objects, identity);
    const firstIssue = issues[0];
    if (firstIssue) {
      this.emit({ error: { code: firstIssue.code, message: firstIssue.message } });
      return false;
    }
    const epoch = this.epoch;
    this.emit({ phase: 'SAVING', error: null });
    try {
      const saved = await this.api.saveWorldMapSpatialScene({
        projectId: identity.projectId,
        worldMapId: identity.worldMapId,
        expectedRevision: this.state.revision,
        objects: this.state.objects,
      });
      if (this.stale(epoch)) return false;
      // keep the user's selection; the saved scene is the new baseline
      this.applySnapshot(saved, identity);
      this.emit({ notice: '已保存空间对象' });
      return true;
    } catch (e) {
      if (this.stale(epoch)) return false;
      const err = errorOf(e);
      this.emit({
        phase: 'READY',
        error: err,
        conflict: err.code === REVISION_CONFLICT,
      });
      if (err.code === READ_ONLY) this.emit({ readOnly: true });
      return false;
    }
  }

  // ---- teardown -----------------------------------------------------------------------------------
  /** Page unmount: an unsaved draft is parked (never lost silently), in-flight replies are dropped. */
  dispose(): void {
    if (this.disposed) return;
    const cur = this.state.identity;
    if (cur !== null && this.state.dirty && !this.state.readOnly) {
      PARKED.set(keyOf(cur), {
        objects: this.state.objects,
        baseline: this.baseline,
        revision: this.state.revision,
        selectedId: this.state.selectedId,
      });
    }
    this.disposed = true;
    this.epoch++; // in-flight replies are dropped
  }
}

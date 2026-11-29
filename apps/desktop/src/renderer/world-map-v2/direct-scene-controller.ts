import type {
  SceneObject,
  ScenePoint,
  TerrainEditReceipt,
  TerrainSessionToken,
  TerrainSnapshot,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { emptyScene, resolveObject } from '@hairuibo/world-map-core';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
import * as geometry from './direct-geometry';
import { directSceneProposal, type DirectConstructionOptions } from './direct-scene-proposal';
import * as draftTools from './direct-scene-draft';
import * as previewTools from './direct-preview-state';
import type {
  DirectCreationKind,
  DirectPointerInput,
  DirectProperties,
  DirectResult,
  DirectSceneState,
} from './direct-scene-types';
export type { DirectPointerInput, DirectProperties, DirectSceneState } from './direct-scene-types';
export class DirectSceneController {
  selected: string | null = null;
  activeLayer: string | null = null;
  gridSize = 0;
  readOnly = false;
  private mode: DirectSceneState['mode'] = 'IDLE';
  private draft: SceneObject | null = null;
  private token: TerrainSessionToken | null = null;
  private pointer: number | null = null;
  private selectedVertex: number | null = null;
  private cursor: ScenePoint | null = null;
  private origin: ScenePoint | null = null;
  private original: SceneObject | null = null;
  private options: DirectConstructionOptions = {};
  private base: TerrainSnapshot | null = null;
  private error: string | null = null;
  constructor(
    readonly session: WorldMapDocumentSession,
    private readonly changed: (receipt: TerrainEditReceipt) => void,
  ) {}
  private fail(message: string): DirectResult {
    this.error = message;
    return { ok: false, error: { code: 'INVALID_COMMAND', message } };
  }
  private current(): boolean {
    if (previewTools.directGestureCurrent(this.session, this.token, this.readOnly)) return true;
    this.cancel();
    this.error = 'Gesture cancelled: document is closed, read-only or stale';
    return false;
  }
  private scene(): WorldMapScene {
    return this.base?.scene ?? this.session.scene() ?? emptyScene();
  }
  private editable(object: SceneObject): boolean {
    return !this.readOnly && geometry.directLayerEditable(this.scene(), object);
  }
  select(id: string | null): boolean {
    this.cancel();
    const object = this.session.snapshot().scene?.objects.find((candidate) => candidate.id === id);
    this.selected = object && this.editable(object) ? object.id : null;
    return this.selected !== null;
  }
  start(kind: DirectCreationKind, options: DirectConstructionOptions = {}): boolean {
    this.cancel();
    if (!this.current()) return false;
    this.base = this.session.snapshot();
    const created = draftTools.directSceneDraft(
      this.scene(),
      kind,
      this.activeLayer,
      options.parentId ?? this.selected,
      options.floors ?? 1,
    );
    if (!created.ok) {
      this.fail(created.error.message);
      this.base = null;
      return false;
    }
    this.draft = created.value;
    this.options = { ...options };
    this.mode = 'CREATE';
    this.token = this.session.state().token;
    return true;
  }
  private local(point: ScenePoint, object: SceneObject): ScenePoint {
    const scene = this.scene();
    return geometry.directLocalPoint(
      geometry.directGridPoint(point, this.gridSize),
      resolveObject(scene, object, this.session.terrain).transform,
    );
  }
  private addPoint(point: ScenePoint): DirectResult {
    if (!this.draft || !geometry.directPointValid(point)) return this.fail('Invalid world point');
    if (this.draft.geometry.points.length >= 1024) return this.fail('Vertex budget is 1024');
    const snapped = geometry.directGridPoint(point, this.gridSize);
    draftTools.directAppendPoint(
      this.scene(),
      this.draft,
      this.session.terrain,
      snapped,
      this.origin === null,
    );
    this.origin ??= snapped;
    return { ok: true, value: null };
  }
  beginVertexDrag(pointerId: number, index: number, point: ScenePoint): boolean {
    if (!this.beginExisting(pointerId, point, 'VERTEX')) return false;
    if (!Number.isSafeInteger(index) || !this.draft?.geometry.points[index]) {
      this.cancel();
      this.fail('Select an existing vertex');
      return false;
    }
    this.selectedVertex = index;
    return true;
  }
  beginMove(pointerId: number, point: ScenePoint): boolean {
    return this.beginExisting(pointerId, point, 'MOVE');
  }
  private beginExisting(pointerId: number, point: ScenePoint, mode: 'MOVE' | 'VERTEX'): boolean {
    this.cancel();
    this.base = this.session.snapshot();
    const object = this.scene().objects.find((candidate) => candidate.id === this.selected);
    if (!this.current() || !object || !this.editable(object) || !geometry.directPointValid(point)) {
      this.fail('Select an editable object');
      return false;
    }
    this.draft = structuredClone(object);
    this.original = structuredClone(object);
    this.mode = mode;
    this.token = this.session.state().token;
    this.pointer = pointerId;
    this.origin = geometry.directGridPoint(point, this.gridSize);
    return true;
  }
  handlePointer(input: DirectPointerInput): DirectResult {
    if (input.type === 'CANCEL') {
      this.cancel();
      return { ok: true, value: null };
    }
    if (!this.current()) return this.fail(this.error ?? 'Stale gesture');
    if (!geometry.directPointValid(input.point)) return this.fail('Invalid world point');
    if (this.mode === 'CREATE' && this.draft) {
      if (input.type === 'DOWN' && input.vertexIndex === undefined)
        return this.addPoint(input.point);
      const next = previewTools.directCreationVertex(
        this.draft,
        input,
        this.selectedVertex,
        this.pointer,
        (p) => this.local(p, this.draft as SceneObject),
      );
      this.selectedVertex = next.vertex;
      this.pointer = next.pointer;
      this.cursor =
        this.pointer === null && input.type === 'MOVE'
          ? geometry.directGridPoint(input.point, this.gridSize)
          : null;
      return { ok: true, value: null };
    }
    if (input.type === 'DOWN') {
      if (input.objectId) this.select(input.objectId);
      const began =
        input.vertexIndex !== undefined
          ? this.beginVertexDrag(input.pointerId, input.vertexIndex, input.point)
          : this.beginMove(input.pointerId, input.point);
      return began ? { ok: true, value: null } : this.fail(this.error ?? 'No editable target');
    }
    if (this.pointer !== input.pointerId || !this.draft) return { ok: true, value: null };
    if (this.mode === 'VERTEX' && this.selectedVertex !== null) {
      const local = this.local(input.point, this.draft);
      this.draft.geometry.points = this.draft.geometry.points.map((point, index) =>
        index === this.selectedVertex ? local : point,
      );
    } else if (this.mode === 'MOVE' && this.original && this.origin) {
      const local = geometry.directMovePoint(
        this.scene(),
        this.original,
        this.session.terrain,
        geometry.directGridPoint(input.point, this.gridSize),
        this.origin,
      );
      this.draft.transform = { ...this.draft.transform, ...local };
    }
    return input.type === 'UP' ? this.finish() : { ok: true, value: null };
  }
  insertVertex(index: number, world: ScenePoint): DirectResult {
    if (!this.beginExisting(-1, world, 'VERTEX') || !this.draft)
      return this.fail('Select an editable path or polygon');
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index > this.draft.geometry.points.length ||
      this.draft.geometry.points.length >= 1024
    ) {
      this.cancel();
      return this.fail('Invalid insertion index or vertex budget');
    }
    const points = [...this.draft.geometry.points];
    points.splice(index, 0, this.local(world, this.draft));
    this.draft.geometry.points = points;
    return this.finish();
  }
  removeVertex(index: number): DirectResult {
    if (!this.beginExisting(-1, { east: 0, north: 0 }, 'VERTEX') || !this.draft)
      return this.fail('Select an editable path or polygon');
    if (!Number.isSafeInteger(index) || !this.draft.geometry.points[index]) {
      this.cancel();
      return this.fail('Invalid removal index');
    }
    this.draft.geometry.points = this.draft.geometry.points.filter(
      (_, candidate) => candidate !== index,
    );
    return this.finish();
  }
  updateProperties(properties: DirectProperties): DirectResult {
    const creating = this.mode === 'CREATE';
    if (
      !this.current() ||
      (!creating && !this.beginExisting(-1, { east: 0, north: 0 }, 'MOVE')) ||
      !this.draft
    )
      return this.fail('Select an editable object');
    draftTools.directUpdateProperties(this.draft, properties);
    return creating ? { ok: true, value: null } : this.finish();
  }
  construct(mode: 'NONE' | 'GRADE' | 'CARVE', depth: number): DirectResult {
    if (!this.beginExisting(-1, { east: 0, north: 0 }, 'MOVE') || !this.draft)
      return this.fail('Select a road or water object');
    const configured = draftTools.directConstructionAnchor(
      this.scene(),
      this.draft,
      this.session.terrain,
      mode,
    );
    if (!configured.ok) return this.fail(configured.error.message);
    this.options = { construction: mode, depth };
    return this.finish();
  }
  finish(): DirectResult {
    if (!this.current() || !this.draft || !this.token || !this.editable(this.draft))
      return this.fail(this.error ?? 'No editable gesture');
    const creating = this.mode === 'CREATE',
      object = this.draft,
      token = this.token;
    if (creating && !this.origin) return this.fail('Place geometry first');
    const proposal = directSceneProposal(
      this.base ?? this.session.snapshot(),
      object,
      this.options,
      creating,
    );
    if (!proposal.ok) {
      this.error = proposal.error.message;
      return proposal;
    }
    if (
      !creating &&
      (this.options.construction ?? 'NONE') === 'NONE' &&
      JSON.stringify(object) === JSON.stringify(this.original)
    ) {
      this.cancel();
      return { ok: true, value: null };
    }
    const result = this.session.restore(token, proposal.value);
    if (result.ok) {
      this.selected = object.id;
      this.cancel();
      this.changed(result.value);
    } else this.error = result.error.message;
    return result;
  }
  cancel(): void {
    this.mode = 'IDLE';
    this.draft = null;
    this.token = null;
    this.pointer = null;
    this.selectedVertex = null;
    this.cursor = null;
    this.origin = null;
    this.original = null;
    this.options = {};
    this.base = null;
    this.error = null;
  }
  state(): DirectSceneState {
    this.current();
    return previewTools.directPreviewState({
      scene: this.scene(),
      reader: this.session.terrain,
      draft: this.draft,
      selected: this.selected,
      mode: this.mode,
      vertex: this.selectedVertex,
      cursor: this.cursor,
      error: this.error,
    });
  }
}

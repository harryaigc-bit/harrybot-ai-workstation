import type { ScenePoint, TerrainSessionToken, TerrainV2Result } from '@hairuibo/shared-types';
import { polygonValid, emptyScene } from '@hairuibo/world-map-core';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
import type { DirectPointerInput } from './direct-scene-controller';
import { directPointValid } from './direct-geometry';
import { directSelectionPreview, type DirectSelectionPreview } from './direct-selection-preview';

export interface DirectSelectionState extends DirectSelectionPreview {
  mode: 'IDLE' | 'RECT' | 'POLYGON' | 'VERTEX';
  points: readonly ScenePoint[];
  handles: readonly ScenePoint[];
  cursor: ScenePoint | null;
  selection: readonly ScenePoint[] | null;
  error: string | null;
}

/** Export selection is view-independent world geometry, separate from persistent scene content. */
export class DirectSelectionController {
  gridSize = 0;
  private mode: DirectSelectionState['mode'] = 'IDLE';
  private points: ScenePoint[] = [];
  private accepted: ScenePoint[] | null = null;
  private cursor: ScenePoint | null = null;
  private pointer: number | null = null;
  private vertex: number | null = null;
  private token: TerrainSessionToken | null = null;
  private error: string | null = null;
  private previewRevision = -1;
  private preview: DirectSelectionPreview = {
    includedObjectIds: [],
    retainedBuildingIds: [],
    footprints: [],
  };
  constructor(readonly session: WorldMapDocumentSession) {}
  start(mode: 'RECT' | 'POLYGON'): boolean {
    this.cancel();
    if (this.session.state().closed) return false;
    this.mode = mode;
    this.token = this.session.state().token;
    return true;
  }
  private snap(point: ScenePoint): ScenePoint {
    const size = Number.isFinite(this.gridSize) && this.gridSize > 0 ? this.gridSize : 0;
    return size
      ? { east: Math.round(point.east / size) * size, north: Math.round(point.north / size) * size }
      : { ...point };
  }
  private current(): boolean {
    const state = this.session.state();
    if (
      state.closed ||
      (this.token &&
        (state.token.sessionEpoch !== this.token.sessionEpoch ||
          state.token.expectedRevision !== this.token.expectedRevision))
    ) {
      this.cancel();
      this.error = 'Selection gesture cancelled: document is closed or stale';
      return false;
    }
    return true;
  }
  private rectangle(point: ScenePoint): void {
    const first = this.points[0];
    if (first)
      this.points = [
        first,
        { east: point.east, north: first.north },
        point,
        { east: first.east, north: point.north },
      ];
  }
  handlePointer(input: DirectPointerInput): TerrainV2Result<readonly ScenePoint[] | null> {
    if (input.type === 'CANCEL') {
      this.cancel();
      return { ok: true, value: null };
    }
    if (!this.current()) return this.failed(this.error ?? 'Stale selection');
    if (!directPointValid(input.point)) return this.failed('Invalid world point');
    const point = this.snap(input.point);
    if (input.type === 'DOWN') {
      if (this.mode === 'RECT') {
        this.points = [point];
        this.pointer = input.pointerId;
      } else if (this.mode === 'POLYGON') {
        if (this.points.length >= 128) return this.failed('Export selection vertex budget is 128');
        const last = this.points.at(-1);
        if (!last || last.east !== point.east || last.north !== point.north)
          this.points.push(point);
      } else if (input.vertexIndex !== undefined)
        this.beginVertexDrag(input.pointerId, input.vertexIndex);
      return { ok: true, value: null };
    }
    this.cursor = point;
    if (this.pointer === input.pointerId) {
      if (this.mode === 'RECT') this.rectangle(point);
      else if (this.mode === 'VERTEX' && this.vertex !== null)
        this.points = this.points.map((previous, index) =>
          index === this.vertex ? point : previous,
        );
      if (input.type === 'UP') return this.finish();
    }
    return { ok: true, value: null };
  }
  beginVertexDrag(pointerId: number, index: number): boolean {
    if (!this.current() || !Number.isSafeInteger(index) || !this.accepted?.[index]) return false;
    this.points = this.accepted.map((point) => ({ ...point }));
    this.mode = 'VERTEX';
    this.pointer = pointerId;
    this.vertex = index;
    this.token = this.session.state().token;
    return true;
  }
  insertVertex(index: number, point: ScenePoint): TerrainV2Result<readonly ScenePoint[] | null> {
    if (
      !this.accepted ||
      !directPointValid(point) ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index > this.accepted.length ||
      this.accepted.length >= 128
    )
      return this.failed('Invalid selection vertex insertion');
    this.points = this.accepted.map((previous) => ({ ...previous }));
    this.points.splice(index, 0, this.snap(point));
    this.mode = 'VERTEX';
    this.token = this.session.state().token;
    return this.finish();
  }
  removeVertex(index: number): TerrainV2Result<readonly ScenePoint[] | null> {
    if (!this.accepted || !Number.isSafeInteger(index) || !this.accepted[index])
      return this.failed('Invalid selection vertex removal');
    this.points = this.accepted
      .filter((_, candidate) => candidate !== index)
      .map((point) => ({ ...point }));
    this.mode = 'VERTEX';
    this.token = this.session.state().token;
    return this.finish();
  }
  private failed(message: string): TerrainV2Result<readonly ScenePoint[] | null> {
    this.error = message;
    return { ok: false, error: { code: 'INVALID_COMMAND', message } };
  }
  finish(): TerrainV2Result<readonly ScenePoint[] | null> {
    if (!this.current()) return this.failed(this.error ?? 'Stale selection');
    if (this.mode === 'IDLE' || this.points.length > 128 || !polygonValid(this.points))
      return this.failed('Selection needs a non-intersecting polygon with at least three vertices');
    this.accepted = this.points.map((point) => ({ ...point }));
    this.preview = directSelectionPreview(
      { scene: this.session.scene() ?? emptyScene() },
      this.session.terrain,
      this.accepted,
    );
    this.previewRevision = this.session.state().token.expectedRevision;
    this.cancel();
    return { ok: true, value: this.selection() };
  }
  selection(): readonly ScenePoint[] | null {
    return this.accepted?.map((point) => ({ ...point })) ?? null;
  }
  clear(): void {
    this.cancel();
    this.accepted = null;
    this.preview = { includedObjectIds: [], retainedBuildingIds: [], footprints: [] };
  }
  cancel(): void {
    this.mode = 'IDLE';
    this.points = [];
    this.cursor = null;
    this.pointer = null;
    this.vertex = null;
    this.token = null;
    this.error = null;
  }
  state(): DirectSelectionState {
    this.current();
    const state = this.session.state();
    if (this.accepted && !state.closed && state.token.expectedRevision !== this.previewRevision) {
      this.preview = directSelectionPreview(
        { scene: this.session.scene() ?? emptyScene() },
        this.session.terrain,
        this.accepted,
      );
      this.previewRevision = state.token.expectedRevision;
    }
    const points =
      this.mode === 'IDLE' ? (this.selection() ?? []) : this.points.map((point) => ({ ...point }));
    return {
      ...structuredClone(this.preview),
      mode: this.mode,
      points,
      handles: points.map((point) => ({ ...point })),
      cursor: this.cursor ? { ...this.cursor } : null,
      selection: this.selection(),
      error: this.error,
    };
  }
}

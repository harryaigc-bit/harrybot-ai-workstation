/**
 * WorldEditor: the one object that owns an open WorldMap V2 map.
 *
 * It composes the frozen engine (UnifiedWorldSession, the paged document, the unified viewport, the 2D and
 * 3D views, the scene editor and the direct controllers) and exposes plain state plus commands to React.
 * Rules it keeps for every command: one serialized queue, one undoable history, no automatic Save, no
 * camera-triggered terrain growth, nothing applied from a stale revision.
 */
import { Vector3 } from 'three';
import { MOUSE } from 'three';
import { emptyScene, resolveObject, sampleHeight } from '@hairuibo/world-map-core';
import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type {
  SceneLayer,
  SceneObject,
  TerrainEditReceipt,
  TerrainIndexBounds,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { Terrain2DView, Terrain3DView } from '../../world-map-v2/terrain-views';
import { UnifiedViewport } from '../../world-map-v2/unified-viewport';
import { unifiedWorldCoverage } from '../../world-map-v2/unified-workbench-coverage';
import { workerExecutor } from '../../world-map-v2/projection-coordinator';
import { UnifiedPlanningPort } from '../../world-map-v2/unified-planning-port';
import { SceneEditor } from '../../world-map-v2/scene-editor';
import { SceneProjection } from '../../world-map-v2/scene-projection';
import { prepareSceneReader } from '../../world-map-v2/async-scene-reader';
import { DirectSceneController } from '../../world-map-v2/direct-scene-controller';
import { DirectSelectionController } from '../../world-map-v2/direct-selection-controller';
import { createUnifiedWorkbenchOperations } from '../../world-map-v2/unified-workbench-api';
import { unifiedPointerHit } from '../../world-map-v2/unified-pointers';
import { displayOrigin } from '../../world-map-v2/contour-settings';
import type { UnifiedWorldSession } from '../../world-map-v2/unified-world-session';
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import { directWorldPoints } from '../../world-map-v2/direct-geometry';
import type { WorldMapHost } from './host';
import { explain } from './explain';
import {
  KIND_LAYER,
  LAYER_CATEGORY,
  LAYER_KEYS,
  LAYER_NAME,
  type AtmospherePreset,
  type BrushKind,
  type Cursor,
  type DockTab,
  type EditorState,
  type HierarchyState,
  type LayerKey,
  type LayerView,
  type MapInfo,
  type ObjectMode,
  type ObjectView,
  type PanelId,
  type PrecisionPoint,
  type SelectedObject,
  type Shade2D,
  type SlopeLine,
  type StatusKind,
  type ToolId,
  type ViewMode,
} from './types';
import { OverlayPainter } from './overlay';
import { GestureHandler } from './gestures';
import { redoOp, saveOp, undoOp } from './ops-history';
import { finishDraftOp, finishRectDrag, hoverDraft, setRectDrag } from './ops-draw';
import {
  deleteObject,
  enterLevel,
  moveObjectDelta,
  selectObject,
  setObjectRotation,
} from './ops-scene';

export interface EditorDom {
  readonly two: HTMLCanvasElement;
  readonly three: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  readonly stage: HTMLElement;
}

export interface CreateEditorOptions {
  readonly host: WorldMapHost;
  readonly info: MapInfo;
  readonly projectId: string;
  readonly readOnly: boolean;
  readonly session: UnifiedWorldSession;
  readonly document: AsyncPagedTerrain;
}

interface UiState {
  view: ViewMode;
  shade: Shade2D;
  atmosphere: AtmospherePreset;
  showLabels: boolean;
  grid: boolean;
  interval: number;
  verticalExaggeration: number;
  tilt: number;
  dockOpen: boolean;
  dockTab: DockTab;
  panel: PanelId | null;
  tool: ToolId;
  brush: EditorState['brush'];
  water: EditorState['water'];
  road: EditorState['road'];
  build: EditorState['build'];
  object: EditorState['object'];
  expand: EditorState['expand'];
  precision: EditorState['precision'];
  movePreview: EditorState['movePreview'];
  status: EditorState['status'];
  sync: EditorState['sync'];
  cursor: Cursor | null;
  lastCursor: Cursor | null;
  selection: EditorState['selection'];
  hierarchy: HierarchyState;
  cutaway: boolean;
  hiddenFloors: string[];
  activeLayer: LayerKey | null;
  historicalDraft: boolean;
  saveError: string | null;
  saveConflict: boolean;
  saving: boolean;
  edgePrompt: boolean;
  phase: EditorState['phase'];
  failure: string | null;
  regionDraft: boolean;
  /** The area / path / footprint outline is closed and waiting to be applied. */
  draftDone: boolean;
  /** Region tool draws a rectangle (drag) instead of a polygon (clicks). */
  regionRect: boolean;
  rectDrag: { start: MapPoint; current: MapPoint } | null;
}

const WORLD_HIER: HierarchyState = {
  level: 'world',
  buildingId: null,
  floorId: null,
  roomId: null,
  furnitureId: null,
};

export class WorldEditor {
  readonly host: WorldMapHost;
  readonly info: MapInfo;
  readonly projectId: string;
  readonly readOnly: boolean;
  readonly session: UnifiedWorldSession;
  readonly document: AsyncPagedTerrain;
  readonly planning: UnifiedPlanningPort;
  readonly sceneEditor: SceneEditor;
  readonly direct: DirectSceneController;
  readonly exportSelection: DirectSelectionController;
  readonly ops: ReturnType<typeof createUnifiedWorkbenchOperations>;
  readonly events = new AbortController();
  readonly ui: UiState;
  threeAvailable = true;

  two: Terrain2DView | null = null;
  three: Terrain3DView | null = null;
  projection: SceneProjection | null = null;
  viewport: UnifiedViewport | null = null;
  dom: EditorDom | null = null;
  overlay: OverlayPainter | null = null;

  private readonly listeners = new Set<() => void>();
  private snapshotCache: EditorState | null = null;
  private notifyQueued = false;
  private disposed = false;
  private queue: Promise<unknown> = Promise.resolve();
  private activity = 0;
  private sceneLoading = 0;
  private scenePending: Promise<void> = Promise.resolve();
  private coverageStatus = { requestedCoverageCount: 0, displayBudgetLimited: false };
  private transport: ReturnType<typeof workerExecutor> | null = null;
  private frame = 0;
  private coverageFrame = 0;
  private resizeFrame = 0;
  private sceneCache: {
    revision: number;
    epoch: string;
    scene: WorldMapScene | undefined;
    layers: LayerView[];
    objects: ObjectView[];
  } | null = null;
  private hoverBusy = false;
  private hoverAt = 0;
  private resizeObserver: ResizeObserver | null = null;
  private pointer: PointerGesture | null = null;
  private dpr = 1;
  private cssWidth = 800;
  private cssHeight = 500;
  /** Set by the host page: called after each successful Save (card facts and thumbnail). */
  onSaved: ((revision: number) => void) | null = null;
  /** The revision the shell-opened blank map started at; null for every other map. */
  private untouchedRevision: number | null = null;

  private constructor(options: CreateEditorOptions) {
    this.host = options.host;
    this.info = { ...options.info };
    this.projectId = options.projectId;
    this.readOnly = options.readOnly;
    this.session = options.session;
    this.document = options.document;
    this.ui = {
      view: '3d',
      shade: 'shaded',
      atmosphere: 'day',
      showLabels: true,
      grid: true,
      interval: 50,
      verticalExaggeration: 1,
      tilt: 40,
      dockOpen: true,
      dockTab: 'layers',
      panel: null,
      tool: 'select',
      brush: { kind: 'RAISE', radius: 260, strength: 40, target: 120 },
      water: { mode: 'layer', width: 70, elevation: 60, depth: 8, elevationUser: false },
      road: { mode: 'follow', width: 10, curve: 2 },
      build: { presetId: 'courtyard_main', height: 4.8, floors: 1, rotation: 0 },
      object: { mode: 'place', assetId: 'tree', density: 40, follow: true },
      expand: { dirs: ['e'], extent: 600, strategy: 'natural' },
      precision: { points: [], selected: -1, slope: null },
      movePreview: null,
      status: { kind: 'ready', text: '就绪' },
      sync: 'synced',
      cursor: null,
      lastCursor: null,
      selection: { kind: null, id: null },
      hierarchy: { ...WORLD_HIER },
      cutaway: true,
      hiddenFloors: [],
      activeLayer: null,
      historicalDraft: false,
      saveError: null,
      saveConflict: false,
      saving: false,
      edgePrompt: false,
      phase: 'READY',
      failure: null,
      regionDraft: false,
      draftDone: false,
      regionRect: false,
      rectDrag: null,
    };
    this.planning = new UnifiedPlanningPort(
      this.session,
      (receipt) => this.changed(receipt),
      (message) => this.setStatus('rejected', explain(message, '已拒绝')),
    );
    this.sceneEditor = new SceneEditor(this.planning, () => {});
    this.direct = new DirectSceneController(this.planning, (receipt) => this.changed(receipt));
    this.exportSelection = new DirectSelectionController(this.planning);
    this.direct.readOnly = this.readOnly;
    this.ops = createUnifiedWorkbenchOperations(
      this.session,
      this.document,
      (receipt) => this.changed(receipt),
      <T>(operation: () => Promise<T>) => this.run(operation),
      this.host,
    );
  }

  static create(options: CreateEditorOptions): WorldEditor {
    return new WorldEditor(options);
  }

  // ---- observable state ------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * A blank map the shell opened by itself and nothing has touched since: the draft is still at its
   * starting revision with no undo or redo history, and it was never saved (the engine flags a new,
   * never-saved document as dirty by itself, so that flag says nothing about edits here). Leaving it loses nothing, so it must not ask about saving.
   */
  isUntouchedAutoMap(): boolean {
    if (this.untouchedRevision === null) return false;
    const s = this.getState();
    return (
      s.savedRevision < 1 &&
      !s.retryPending &&
      s.undoDepth === 0 &&
      s.redoDepth === 0 &&
      s.revision === this.untouchedRevision
    );
  }

  /** Called once by the creator right after `create` for a shell-opened blank map. */
  markAutoOpened(): void {
    this.untouchedRevision = this.getState().revision;
  }

  getState = (): EditorState => {
    this.snapshotCache ??= this.buildState();
    return this.snapshotCache;
  };

  /** Coalesces any number of changes in one task into a single React update. */
  notify(): void {
    this.snapshotCache = null;
    if (this.notifyQueued || this.disposed) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const listener of [...this.listeners]) listener();
    });
  }

  setStatus(kind: StatusKind, text: string): void {
    this.ui.status = { kind, text };
    this.notify();
  }

  private buildState(): EditorState {
    const s = this.session.state();
    const d = this.document.describe();
    const c = d.coordinates;
    const scene = this.sceneSummary();
    const viewport = this.viewport?.state();
    const w = (d.bounds.maxX - d.bounds.minX) * c.spacingEast;
    const h = (d.bounds.maxY - d.bounds.minY) * c.spacingNorth;
    const sceneValue = scene.scene;
    const region = this.exportSelection.selection();
    return {
      phase: this.ui.phase,
      failure: this.ui.failure,
      info: { ...this.info },
      readOnly: this.readOnly,
      threeAvailable: this.threeAvailable,
      view: this.ui.view,
      shade: this.ui.shade,
      atmosphere: this.ui.atmosphere,
      showLabels: this.ui.showLabels,
      grid: this.ui.grid,
      interval: this.ui.interval,
      verticalExaggeration: this.ui.verticalExaggeration,
      tilt: this.ui.tilt,
      dockOpen: this.ui.dockOpen,
      dockTab: this.ui.dockTab,
      panel: this.ui.panel,
      tool: this.ui.tool,
      brush: { ...this.ui.brush },
      water: { ...this.ui.water },
      road: { ...this.ui.road },
      build: { ...this.ui.build },
      object: { ...this.ui.object },
      expand: { ...this.ui.expand, dirs: [...this.ui.expand.dirs] },
      precision: {
        points: this.ui.precision.points.map((p) => ({ ...p })),
        selected: this.ui.precision.selected,
        slope: this.ui.precision.slope
          ? {
              a: this.ui.precision.slope.a ? { ...this.ui.precision.slope.a } : null,
              b: this.ui.precision.slope.b ? { ...this.ui.precision.slope.b } : null,
              percent: this.ui.precision.slope.percent,
            }
          : null,
      },
      draft: this.draftView(),
      movePreview: this.ui.movePreview ? { ...this.ui.movePreview } : null,
      region: region
        ? (() => {
            const xs = region.map((p) => p.east),
              ys = region.map((p) => p.north);
            return {
              points: region.length,
              widthMeters: Math.max(...xs) - Math.min(...xs),
              heightMeters: Math.max(...ys) - Math.min(...ys),
            };
          })()
        : null,
      cursor: this.ui.cursor,
      status: { ...this.ui.status },
      sync: this.ui.sync,
      coverage: {
        loading: Boolean(viewport?.loading) || this.activity > 0 || this.sceneLoading > 0 || s.busy,
        current:
          Boolean(viewport?.current) &&
          this.activity === 0 &&
          this.sceneLoading === 0 &&
          !s.busy &&
          !this.coverageStatus.displayBudgetLimited,
        displayBudgetLimited: this.coverageStatus.displayBudgetLimited,
        twoRevision: viewport?.two?.draftRevision ?? null,
        threeRevision: viewport?.three?.draftRevision ?? null,
        error: viewport?.error ?? null,
      },
      world: {
        bounds: { ...d.bounds },
        widthMeters: w,
        heightMeters: h,
        spacing: c.spacingEast,
        cells: { x: d.bounds.maxX - d.bounds.minX, y: d.bounds.maxY - d.bounds.minY },
        unit: {
          unit: sceneValue?.displayUnit ?? 'METER',
          abstractUnitsPerMeter: sceneValue?.abstractUnitsPerMeter ?? 1,
        },
      },
      revision: s.token.expectedRevision,
      savedRevision: s.savedRevision,
      dirty: s.dirty,
      saving: this.ui.saving,
      saveError: this.ui.saveError,
      saveConflict: this.ui.saveConflict,
      retryPending: s.retryPending,
      recoveryWarning: s.recoveryWarning,
      historicalDraft: this.ui.historicalDraft,
      busy: s.busy || this.activity > 0,
      undoDepth: s.undoDepth,
      redoDepth: s.redoDepth,
      layers: scene.layers,
      activeLayer: this.ui.activeLayer,
      layersInitialized: sceneValue !== undefined,
      objects: scene.objects,
      selection: { ...this.ui.selection },
      hierarchy: { ...this.ui.hierarchy },
      cutaway: this.ui.cutaway,
      hiddenFloors: [...this.ui.hiddenFloors],
      lastCursor: this.ui.lastCursor,
      edgePrompt: this.ui.edgePrompt,
      generation: { offline: true, live: 'NOT_CONFIGURED' },
    };
  }

  private draftView(): EditorState['draft'] {
    const s = this.direct.state();
    if (s.mode !== 'IDLE' && s.previewObject !== null) {
      return {
        kind: s.previewObject.kind,
        points: s.points.length,
        done: this.ui.draftDone,
        length: s.pathLength,
        error: s.error,
      };
    }
    if (this.areaDraft.length) {
      return {
        kind: this.ui.tool === 'draw-path' ? 'PATH_ARRANGEMENT' : 'AREA_ARRANGEMENT',
        points: this.areaDraft.length,
        done: this.ui.draftDone,
        length: 0,
        error: null,
      };
    }
    return null;
  }

  /** Layers and objects of the current scene, recomputed only when the draft revision changes. */
  private sceneSummary(): NonNullable<typeof this.sceneCache> {
    const token = this.session.token();
    if (
      this.sceneCache &&
      this.sceneCache.revision === token.expectedRevision &&
      this.sceneCache.epoch === token.sessionEpoch
    )
      return this.sceneCache;
    const scene = this.session.scene();
    const byKey = new Map<LayerKey, SceneLayer>();
    for (const l of scene?.layers ?? []) {
      const key = LAYER_KEYS.find((k) => LAYER_CATEGORY[k] === l.category);
      if (key) byKey.set(key, l);
    }
    const counts = new Map<LayerKey, number>();
    const objects: ObjectView[] = (scene?.objects ?? []).map((o) => {
      const key = KIND_LAYER[o.kind];
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { id: o.id, name: o.name, kind: o.kind, layer: key, parentId: o.parentId };
    });
    const layers: LayerView[] = LAYER_KEYS.map((key) => {
      const l = byKey.get(key);
      return {
        key,
        id: l?.id ?? null,
        name: LAYER_NAME[key],
        visible: l?.visible ?? true,
        locked: l?.locked ?? false,
        count: key === 'terrain' ? 0 : (counts.get(key) ?? 0),
      };
    });
    this.sceneCache = {
      revision: token.expectedRevision,
      epoch: token.sessionEpoch,
      scene,
      layers,
      objects,
    };
    return this.sceneCache;
  }

  /** Detached full scene (use sparingly: it clones the whole scene). */
  scene(): WorldMapScene | undefined {
    return this.sceneSummary().scene;
  }

  getSelectedObject(): SelectedObject | null {
    const id = this.ui.selection.kind === 'object' ? this.ui.selection.id : null;
    const scene = this.scene();
    const object = scene?.objects.find((o) => o.id === id);
    if (!scene || !object) return null;
    const layer = scene.layers.find((l) => l.id === object.layerId);
    const r = resolveObject(scene, object, this.session.terrain);
    const resolved = r.status === 'VALID' ? r.transform : null;
    const pts = object.geometry.points;
    let length: number | null = null;
    if ((object.geometry.type === 'PATH' || object.geometry.type === 'POLYGON') && pts.length > 1) {
      length = 0;
      for (let i = 1; i < pts.length; i++)
        length += Math.hypot(
          (pts[i]?.east ?? 0) - (pts[i - 1]?.east ?? 0),
          (pts[i]?.north ?? 0) - (pts[i - 1]?.north ?? 0),
        );
      length *= resolved?.scale ?? 1;
    }
    let area: number | null = null;
    if (object.geometry.type === 'POLYGON' && pts.length > 2) {
      let a = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i],
          q = pts[(i + 1) % pts.length];
        if (p && q) a += p.east * q.north - q.east * p.north;
      }
      area = (Math.abs(a) / 2) * (resolved?.scale ?? 1) ** 2;
    }
    const children = scene.objects.filter((o) => o.parentId === object.id);
    return {
      object,
      layerLocked: layer?.locked ?? false,
      layerHidden: layer ? !layer.visible : false,
      world: resolved
        ? {
            east: resolved.east,
            north: resolved.north,
            up: resolved.up,
            rotation: resolved.rotation,
            scale: resolved.scale,
          }
        : { ...object.transform },
      lengthMeters: length,
      areaSquareMeters: area,
      floorCount:
        object.kind === 'BUILDING' ? children.filter((o) => o.kind === 'FLOOR').length : null,
      childCount: children.length,
    };
  }

  // ---- serialized execution --------------------------------------------------------------------

  /** Waits for in-flight derived work, then runs one operation; failures never break the queue. */
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      if (this.disposed) throw new Error('UNIFIED_WORKBENCH_DISPOSED');
      this.activity++;
      this.notify();
      try {
        await this.idle();
        await this.planning.wait();
        return await operation();
      } finally {
        this.activity--;
        this.notify();
      }
    });
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async idle(): Promise<void> {
    await this.viewport?.waitForIdle();
    await this.scenePending;
  }

  /** Captures the detached planning snapshot the synchronous scene planners need. */
  prepare(): Promise<void> {
    return this.run(async () => {
      await this.planning.prepare();
    });
  }

  /** Runs `fn` after the planning snapshot is ready and reports a rejected result as a status line. */
  async execute(
    label: string,
    fn: () =>
      Promise<{ ok: boolean; message?: string } | void> | { ok: boolean; message?: string } | void,
    options: { prepare?: boolean } = {},
  ): Promise<boolean> {
    if (this.readOnly) {
      this.setStatus('rejected', '已拒绝：这张地图是只读的，所有编辑都不可用');
      return false;
    }
    this.ui.status = { kind: 'applying', text: `${label}…` };
    this.ui.sync = 'applying';
    this.notify();
    try {
      const outcome = await this.run(async () => {
        if (options.prepare) await this.planning.prepare();
        const result = await fn();
        if (options.prepare) await this.planning.wait();
        return result;
      });
      if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
        this.ui.sync = 'synced';
        this.setStatus('rejected', `已拒绝：${explain(outcome.message, label)}`);
        return false;
      }
      this.setStatus('completed', `${label}已完成`);
      return true;
    } catch (error) {
      this.ui.sync = 'synced';
      this.setStatus('rejected', `已拒绝：${explain(error, label)}`);
      return false;
    }
  }

  // ---- derived views and coverage ----------------------------------------------------------------

  /** Called by the host page once the canvases exist. */
  attach(dom: EditorDom): void {
    if (this.dom) return;
    this.dom = dom;
    this.measure(dom.stage);
    this.sizeCanvases();
    const two = new Terrain2DView(dom.two, this.session.terrain);
    two.mode = this.ui.shade === 'contour' ? 'contour' : 'hillshade';
    this.two = two;
    let three: Terrain3DView | null = null;
    try {
      three = new Terrain3DView(
        dom.three,
        this.session.terrain,
        () => this.disable3D('WebGL 上下文丢失'),
        () => {
          this.viewport?.invalidate();
          this.configureOrbit();
        },
      );
      this.three = three;
      three.setAtmosphere(this.ui.atmosphere);
      three.setGridVisible(this.ui.grid);
    } catch {
      try {
        three?.dispose();
      } catch {
        // Keep the 2D editor available if cleanup of a partial renderer also fails.
      }
      three = null;
      this.three = null;
      this.threeAvailable = false;
      this.ui.view = '2d';
      this.setStatus('ready', '当前环境无法启动三维显示，已切换到二维视图；地图仍可编辑。');
    }
    this.transport = workerExecutor(
      new Worker(new URL('../../world-map-v2/terrain.worker.ts', import.meta.url), {
        type: 'module',
      }),
    );
    const port = {
      terrain: {
        describe: () => this.session.terrain.describe(),
        readSample: (x: number, y: number) => this.sceneReader.readSample(x, y),
      },
      state: () => this.session.state(),
      scene: () => this.session.scene(),
      snapshot: () => this.planning.snapshot(),
      restore: this.planning.restore.bind(this.planning),
    };
    this.projection = new SceneProjection(port, two, three);
    this.viewport = new UnifiedViewport(
      this.document,
      this.transport.execute,
      (tiles, tag) => {
        two.draw(tiles);
        const updated = this.three?.update(tiles) ?? false;
        this.applyExaggeration();
        this.sceneLoading++;
        this.scenePending = this.scenePending
          .then(async () => {
            if (this.disposed) return;
            this.sceneReader = await prepareSceneReader(
              this.document,
              this.session.scene() ?? emptyScene(),
              this.session.token(),
              this.events.signal,
            );
            if (this.isDisposed() || tag.draftRevision !== this.session.token().expectedRevision)
              return;
            await this.projection?.draw();
            this.applyExaggeration();
            this.viewport?.markApplied('two', tag);
            if (updated) this.viewport?.markApplied('three', tag);
            this.ui.sync = 'synced';
            this.scheduleOverlay();
          })
          .catch((error: unknown) => {
            this.ui.sync = 'failed';
            this.setStatus('rejected', `显示更新失败：${explain(error)}`);
            this.viewport?.contextLost();
          })
          .finally(() => {
            this.sceneLoading--;
            this.notify();
          });
        this.notify();
      },
      () => this.session.token(),
      Boolean(three),
    );
    this.overlay = new OverlayPainter(this, dom.overlay);
    this.fitWorld();
    this.applyContours();
    three?.orbit.controls.addEventListener('change', this.onOrbitChange);
    this.configureOrbit();
    dom.stage.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    dom.stage.addEventListener('pointermove', this.onPointerMove, { capture: true });
    dom.stage.addEventListener('pointerup', this.onPointerUp, { capture: true });
    dom.stage.addEventListener('pointercancel', this.onPointerCancel, { capture: true });
    dom.stage.addEventListener('pointerleave', this.onPointerLeave, { capture: true });
    dom.stage.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    dom.stage.addEventListener('dblclick', this.onDoubleClick, { capture: true });
    dom.stage.addEventListener('contextmenu', (e) => e.preventDefault(), { capture: true });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(dom.stage);
    window.addEventListener('blur', this.cancelGestures, { signal: this.events.signal });
    window.addEventListener('keydown', this.onKeyDown, { signal: this.events.signal });
    window.addEventListener('resize', this.onWindowResize, { signal: this.events.signal });
    document.addEventListener('visibilitychange', this.onVisibility, {
      signal: this.events.signal,
    });
    this.updateCoverage();
    this.notify();
    this.scheduleResize();
  }

  private sceneReader: {
    readSample: (x: number, y: number) => ReturnType<AsyncPagedTerrain['readSample']>;
  } = {
    readSample: (x, y) => this.document.readSample(x, y),
  };

  private disable3D(reason: string): void {
    if (this.disposed || !this.threeAvailable) return;
    const three = this.three;
    this.cancelGestures();
    this.planning.cancel();
    this.three = null;
    this.threeAvailable = false;
    this.projection?.setThreeView(null);
    this.ui.view = '2d';
    this.ui.sync = 'applying';
    this.viewport?.setThreeAvailable(false);
    three?.orbit.controls.removeEventListener('change', this.onOrbitChange);
    try {
      three?.dispose();
    } catch {
      // The 2D canvas and document remain authoritative if GPU teardown fails.
    }
    void this.projection?.draw().catch(() => undefined);
    this.updateCoverage();
    this.redraw();
    if (this.viewport?.state().current) this.ui.sync = 'synced';
    this.setStatus('ready', `${reason}，已切换到二维视图；地图仍可编辑。`);
    this.configureOrbit();
    this.notify();
  }

  private stageRect(stage: HTMLElement): { width: number; height: number } {
    const box = stage.getBoundingClientRect();
    const width = box.width > 0 ? box.width : stage.clientWidth;
    const height = box.height > 0 ? box.height : stage.clientHeight;
    return { width, height };
  }

  private measure(stage: HTMLElement): boolean {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = this.stageRect(stage);
    if (rect.width >= 16 && rect.height >= 16) {
      this.cssWidth = rect.width;
      this.cssHeight = rect.height;
      return true;
    }
    return false;
  }

  private sizeCanvases(): void {
    const dom = this.dom;
    if (!dom) return;
    const w = Math.max(1, Math.round(this.cssWidth * this.dpr)),
      h = Math.max(1, Math.round(this.cssHeight * this.dpr));
    for (const canvas of [dom.two, dom.three, dom.overlay]) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    }
  }

  private scheduleResize(): void {
    if (this.resizeFrame || this.disposed) return;
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      this.resize();
    });
  }

  private onWindowResize = (): void => {
    this.resize();
  };

  resize(force = false): void {
    const dom = this.dom;
    if (!dom || this.disposed) return;
    const rect = this.stageRect(dom.stage);
    if (rect.width < 16 || rect.height < 16) return;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.max(1, Math.round(rect.width * nextDpr));
    const targetH = Math.max(1, Math.round(rect.height * nextDpr));
    if (
      !force &&
      this.dpr === nextDpr &&
      this.cssWidth === rect.width &&
      this.cssHeight === rect.height &&
      dom.three.width === targetW &&
      dom.three.height === targetH &&
      dom.two.width === targetW &&
      dom.two.height === targetH &&
      dom.overlay.width === targetW &&
      dom.overlay.height === targetH
    ) {
      return;
    }
    this.dpr = nextDpr;
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
    this.sizeCanvases();
    const three = this.three;
    if (three) {
      three.renderer.setPixelRatio(1);
      three.renderer.setSize(dom.three.width, dom.three.height, false);
      three.camera.aspect = dom.three.width / dom.three.height;
      three.camera.updateProjectionMatrix();
    }
    this.redraw();
    this.requestCoverage();
  }

  /** A full, synchronous repaint of both derived displays from what is currently loaded. */
  redraw(): void {
    const two = this.two,
      viewport = this.viewport;
    if (!two || !viewport) return;
    two.draw(viewport.tiles);
    this.projection?.draw2D(this.session.scene() ?? emptyScene());
    this.three?.render();
    this.scheduleOverlay();
  }

  private applyExaggeration(): void {
    const three = this.three;
    if (!three) return;
    three.scene.scale.y = this.ui.verticalExaggeration;
    three.markShadowsDirty();
    three.render();
  }

  private applyContours(): void {
    const viewport = this.viewport;
    if (!viewport) return;
    const range = this.document.elevationRange();
    const interval = this.ui.interval;
    const minimum = Math.floor(range.min / interval) * interval - interval;
    const maximum = Math.ceil(range.max / interval) * interval + interval;
    try {
      viewport.setContours({
        interval,
        minimum,
        maximum: maximum - minimum > interval * 256 ? minimum + interval * 256 : maximum,
      });
    } catch (error) {
      this.setStatus('invalid', `等高线设置无效：${explain(error)}`);
    }
  }

  /** Re-derives both views from the document after a display failure (the map data was never affected). */
  retryRender(): void {
    this.ui.sync = 'applying';
    this.ui.failure = null;
    this.viewport?.invalidate();
    this.sceneCache = null;
    this.updateCoverage();
    this.redraw();
    this.notify();
  }

  updateCoverage(): void {
    const two = this.two,
      three = this.three,
      viewport = this.viewport;
    if (!two || !viewport || this.disposed) return;
    const { ids, ...status } = unifiedWorldCoverage(this.document, two, three);
    this.coverageStatus = status;
    viewport.setCoverage(ids);
    this.notify();
  }

  requestCoverage(): void {
    if (this.coverageFrame || this.disposed) return;
    this.coverageFrame = requestAnimationFrame(() => {
      this.coverageFrame = 0;
      void this.run(async () => {
        this.updateCoverage();
      }).catch(() => undefined);
    });
    this.redraw();
  }

  /** The receipt of a committed document change: both views follow, nothing is saved. */
  changed(receipt: TerrainEditReceipt): void {
    this.planning.release();
    const two = this.two;
    if (two) {
      const bounds = this.document.describe().bounds,
        shown = two.bounds();
      if (
        shown.minX >= bounds.maxX ||
        shown.maxX <= bounds.minX ||
        shown.minY >= bounds.maxY ||
        shown.maxY <= bounds.minY
      )
        two.setBounds({ ...bounds });
      this.three?.synchronizeOrigin();
    }
    this.sceneCache = null;
    this.viewport?.invalidate(receipt.dirty);
    this.applyContours();
    this.updateCoverage();
    this.pruneSelection();
    this.notify();
  }

  private pruneSelection(): void {
    const sel = this.ui.selection;
    if (sel.kind !== 'object' || sel.id === null) return;
    const exists = this.session.scene()?.objects.some((o) => o.id === sel.id);
    if (!exists) {
      this.ui.selection = { kind: null, id: null };
      this.sceneEditor.selected = null;
      this.direct.selected = null;
      if (this.projection) this.projection.selected = null;
    }
    const h = this.ui.hierarchy;
    if (h.buildingId && !this.session.scene()?.objects.some((o) => o.id === h.buildingId))
      this.ui.hierarchy = { ...WORLD_HIER };
  }

  // ---- view and camera ---------------------------------------------------------------------------

  setView(view: ViewMode): void {
    if (view === '3d' && (!this.threeAvailable || !this.three)) return;
    if (this.ui.view === view) return;
    this.ui.view = view;
    this.resize();
    this.configureOrbit();
    this.cancelGestures();
    this.requestCoverage();
    this.notify();
  }

  setShade(shade: Shade2D): void {
    this.ui.shade = shade;
    if (this.two) this.two.mode = shade === 'contour' ? 'contour' : 'hillshade';
    this.redraw();
    this.notify();
  }

  setGrid(on: boolean): void {
    this.ui.grid = on;
    this.three?.setGridVisible(on);
    this.scheduleOverlay();
    this.notify();
  }

  setAtmosphere(preset: AtmospherePreset): void {
    this.ui.atmosphere = preset;
    this.three?.setAtmosphere(preset);
    this.scheduleOverlay();
    this.notify();
  }

  setShowLabels(on: boolean): void {
    this.ui.showLabels = on;
    this.scheduleOverlay();
    this.notify();
  }

  setBuildingPreset(presetId: string, preset?: { floors: number; height: number }): void {
    this.ui.build = {
      ...this.ui.build,
      presetId,
      ...(preset ? { floors: preset.floors, height: preset.height } : {}),
    };
    this.scheduleOverlay();
    this.notify();
  }

  setMovePreview(preview: { id: string; east: number; north: number } | null): void {
    this.ui.movePreview = preview;
    this.scheduleOverlay();
    this.notify();
  }

  setCameraPreset(preset: 'aerial' | 'street' | 'top'): void {
    if (!this.threeAvailable || !this.three) return;
    if (this.ui.view !== '3d') this.setView('3d');
    const three = this.three;
    if (preset === 'top') {
      this.setTilt(86);
      return;
    }
    if (preset === 'street') {
      const target = three.orbit.controls.target;
      const offset = three.camera.position.clone().sub(target);
      if (offset.length() > 36) {
        offset.setLength(30);
        three.camera.position.copy(target).add(offset);
        three.orbit.controls.update();
      }
      this.setTilt(14);
      return;
    }
    this.setTilt(42);
  }

  setInterval(value: number): void {
    this.ui.interval = value;
    this.applyContours();
    this.viewport?.invalidate();
    this.notify();
  }

  setVerticalExaggeration(value: number): void {
    this.ui.verticalExaggeration = Math.min(4, Math.max(1, value));
    this.applyExaggeration();
    this.scheduleOverlay();
    this.notify();
  }

  setDockOpen(open: boolean): void {
    this.ui.dockOpen = open;
    this.notify();
  }

  setDockTab(tab: DockTab): void {
    this.ui.dockTab = tab;
    this.ui.dockOpen = true;
    this.notify();
  }

  /** The whole world (within the display budget), centred; otherwise a window at its centre. */
  fitWorld(): void {
    const two = this.two;
    if (!two) return;
    const b = this.document.describe().bounds;
    const tiles = (v: number): number => Math.ceil(v / 256) + 1;
    if (tiles(b.maxX - b.minX) * tiles(b.maxY - b.minY) <= 16) {
      two.setBounds(this.paddedBounds(b));
    } else {
      const cx = (b.minX + b.maxX) / 2,
        cy = (b.minY + b.maxY) / 2;
      two.setBounds({ minX: cx - 384, maxX: cx + 384, minY: cy - 384, maxY: cy + 384 });
    }
  }

  /** Bounds that fit the world into the stage with its aspect ratio kept. */
  private paddedBounds(b: TerrainIndexBounds): TerrainIndexBounds {
    const aspect = this.cssWidth / this.cssHeight;
    const w = b.maxX - b.minX,
      h = b.maxY - b.minY;
    const cx = (b.minX + b.maxX) / 2,
      cy = (b.minY + b.maxY) / 2;
    let sw = w * 1.08,
      sh = h * 1.08;
    if (sw / sh < aspect) sw = sh * aspect;
    else sh = sw / aspect;
    return { minX: cx - sw / 2, maxX: cx + sw / 2, minY: cy - sh / 2, maxY: cy + sh / 2 };
  }

  setBounds2D(bounds: TerrainIndexBounds): void {
    const two = this.two;
    if (!two) return;
    two.setBounds(bounds);
    this.three?.focus({
      east: this.indexToEast((bounds.minX + bounds.maxX) / 2),
      north: this.indexToNorth((bounds.minY + bounds.maxY) / 2),
    });
    this.requestCoverage();
  }

  indexToEast(x: number): number {
    const c = this.document.describe().coordinates;
    return c.originEast + x * c.spacingEast;
  }
  indexToNorth(y: number): number {
    const c = this.document.describe().coordinates;
    return c.originNorth + y * c.spacingNorth;
  }

  resetCamera(): void {
    this.fitWorld();
    this.three?.resetCamera();
    this.ui.tilt = this.currentPitch();
    this.requestCoverage();
    this.notify();
  }

  zoomBy(factor: number): void {
    if (this.ui.view === '2d') {
      const two = this.two;
      if (!two) return;
      const b = two.bounds();
      const cx = (b.minX + b.maxX) / 2,
        cy = (b.minY + b.maxY) / 2;
      const w = Math.min(8192, Math.max(16, (b.maxX - b.minX) / factor));
      const h = w * ((b.maxY - b.minY) / (b.maxX - b.minX));
      two.setBounds({ minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 });
    } else {
      const three = this.three;
      if (!three) return;
      const target = three.orbit.controls.target;
      const offset = three.camera.position.clone().sub(target);
      const distance = Math.min(40000, Math.max(2.5, offset.length() / factor));
      offset.setLength(distance);
      three.camera.position.copy(target).add(offset);
      three.orbit.controls.update();
      three.render();
    }
    this.requestCoverage();
    this.notify();
  }

  canZoom(direction: 'in' | 'out'): boolean {
    if (this.ui.view === '2d') {
      const b = this.two?.bounds();
      if (!b) return false;
      const w = b.maxX - b.minX;
      return direction === 'in' ? w > 16 : w < 8192;
    }
    const three = this.three;
    if (!three) return false;
    const d = three.camera.position.distanceTo(three.orbit.controls.target);
    return direction === 'in' ? d > 2.5 : d < 40000;
  }

  private currentPitch(): number {
    const three = this.three;
    if (!three) return this.ui.tilt;
    const offset = three.camera.position.clone().sub(three.orbit.controls.target);
    const length = offset.length() || 1;
    return Math.round((Math.asin(Math.min(1, Math.max(-1, offset.y / length))) * 180) / Math.PI);
  }

  setTilt(pitchDegrees: number): void {
    const three = this.three;
    if (!three) return;
    const pitch = Math.min(88, Math.max(3, pitchDegrees));
    const target = three.orbit.controls.target;
    const offset = three.camera.position.clone().sub(target);
    const distance = offset.length();
    const azimuth = Math.atan2(offset.x, offset.z);
    const phi = ((90 - pitch) * Math.PI) / 180;
    offset.set(
      distance * Math.sin(phi) * Math.sin(azimuth),
      distance * Math.cos(phi),
      distance * Math.sin(phi) * Math.cos(azimuth),
    );
    three.camera.position.copy(target).add(offset);
    three.orbit.controls.update();
    this.ui.tilt = pitch;
    three.render();
    this.requestCoverage();
    this.notify();
  }

  private yaw = 0;

  /** Compass bearing of the 3D camera, in whole degrees. */
  yawDegrees(): number {
    return this.yaw;
  }

  private onOrbitChange = (): void => {
    const pitch = this.currentPitch();
    const three = this.three;
    if (three) {
      const o = three.camera.position.clone().sub(three.orbit.controls.target);
      const yaw = Math.round((Math.atan2(o.x, o.z) * 180) / Math.PI);
      if (yaw !== this.yaw) {
        this.yaw = yaw;
        this.notify();
      }
    }
    if (pitch !== this.ui.tilt) {
      this.ui.tilt = pitch;
      this.notify();
    }
    this.requestCoverage();
    this.scheduleOverlay();
  };

  /** Camera navigation never edits terrain; left-drag pans freely across the map and right-drag rotates. */
  configureOrbit(): void {
    const three = this.three;
    if (!three) return;
    const controls = three.orbit.controls;
    const editing = this.isEditTool(this.ui.tool);
    controls.enabled = this.ui.view === '3d' && !three.lost;
    controls.mouseButtons = {
      LEFT: editing ? null : MOUSE.PAN,
      MIDDLE: editing ? MOUSE.PAN : MOUSE.ROTATE,
      RIGHT: MOUSE.ROTATE,
    };
  }

  panCameraBy(forward: number, right: number): void {
    const three = this.three;
    if (!three || this.ui.view !== '3d') return;
    const target = three.orbit.controls.target;
    const look = target.clone().sub(three.camera.position);
    look.y = 0;
    if (look.lengthSq() < 1e-6) look.set(0, 0, -1);
    else look.normalize();
    const rightVec = new Vector3(-look.z, 0, look.x);
    const delta = new Vector3().addScaledVector(look, forward).addScaledVector(rightVec, right);
    three.camera.position.add(delta);
    target.add(delta);
    three.orbit.controls.update();
    three.render();
    this.requestCoverage();
    this.scheduleOverlay();
  }

  rotateCameraYaw(degrees: number): void {
    const three = this.three;
    if (!three || this.ui.view !== '3d') return;
    const target = three.orbit.controls.target;
    const offset = three.camera.position.clone().sub(target);
    const rad = (degrees * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const nx = offset.x * cos - offset.z * sin;
    const nz = offset.x * sin + offset.z * cos;
    offset.x = nx;
    offset.z = nz;
    three.camera.position.copy(target).add(offset);
    three.orbit.controls.update();
    this.yaw = Math.round((Math.atan2(offset.x, offset.z) * 180) / Math.PI);
    three.render();
    this.requestCoverage();
    this.scheduleOverlay();
    this.notify();
  }

  isEditTool(tool: ToolId): boolean {
    return tool !== 'select' && tool !== 'pan';
  }

  /** Moves the camera (both views) to the selected object or the export region. */
  focusSelection(): void {
    const scene = this.scene();
    let point: MapPoint | null = null;
    let extent = 120;
    const id = this.ui.selection.kind === 'object' ? this.ui.selection.id : null;
    const object = scene?.objects.find((o) => o.id === id);
    if (scene && object) {
      const pts = directWorldPoints(scene, object, this.session.terrain);
      if (pts.length) {
        const xs = pts.map((p) => p.east),
          ys = pts.map((p) => p.north);
        point = {
          east: (Math.min(...xs) + Math.max(...xs)) / 2,
          north: (Math.min(...ys) + Math.max(...ys)) / 2,
        };
        extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 60);
      }
    }
    const region = this.exportSelection.selection();
    if (!point && region?.length) {
      const xs = region.map((p) => p.east),
        ys = region.map((p) => p.north);
      point = {
        east: (Math.min(...xs) + Math.max(...xs)) / 2,
        north: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 60);
    }
    if (!point) return;
    this.focusWorld(point, extent);
  }

  focusWorld(point: MapPoint, extent: number): void {
    const two = this.two,
      three = this.three;
    if (!two) return;
    const c = this.document.describe().coordinates;
    const span = Math.max(16, (extent * 2.4) / c.spacingEast);
    const aspect = this.cssWidth / this.cssHeight;
    const cx = (point.east - c.originEast) / c.spacingEast,
      cy = (point.north - c.originNorth) / c.spacingNorth;
    const w = Math.max(span * Math.min(1, aspect), span / Math.max(1, 1 / aspect));
    const sw = Math.min(8192, Math.max(16, w * Math.max(1, aspect))),
      sh = sw / aspect;
    two.setBounds({ minX: cx - sw / 2, maxX: cx + sw / 2, minY: cy - sh / 2, maxY: cy + sh / 2 });
    if (three) {
      const height = sampleHeight(this.session.terrain, point.east, point.north);
      const ve = this.ui.verticalExaggeration;
      const origin = displayOrigin(this.session.terrain);
      const target = new Vector3(
        point.east - c.originEast - origin.east,
        (height.status === 'VALID' ? height.elevation : 0) * ve,
        -(point.north - c.originNorth - origin.north),
      );
      const offset = three.camera.position.clone().sub(three.orbit.controls.target);
      offset.setLength(Math.max(7, extent * 1.65));
      three.orbit.controls.target.copy(target);
      three.camera.position.copy(target).add(offset);
      three.orbit.controls.update();
    }
    this.requestCoverage();
    this.notify();
  }

  // ---- tools and panels ------------------------------------------------------------------------

  setTool(tool: ToolId): void {
    if (this.hasOpenDraft() && tool !== this.ui.tool) {
      this.cancelDrafts();
      this.setStatus('ready', '已丢弃未完成的草稿');
    }
    this.ui.tool = tool;
    this.configureOrbit();
    this.scheduleOverlay();
    this.notify();
  }

  hasOpenDraft(): boolean {
    const direct = this.direct.state();
    return (
      direct.mode === 'CREATE' ||
      this.ui.precision.points.length > 0 ||
      this.ui.precision.slope !== null ||
      this.areaDraft.length > 0
    );
  }

  /** A model file chosen in the library; the next click on the map places it. */
  pendingModel: { file: File; kind: 'OBSTACLE' | 'BUILDING' } | null = null;

  /** Points of the area / path arrangement being drawn (not yet generated). */
  areaDraft: MapPoint[] = [];

  cancelDrafts(): void {
    this.direct.cancel();
    this.exportSelection.cancel();
    this.ui.precision = { points: [], selected: -1, slope: null };
    this.areaDraft = [];
    this.scheduleOverlay();
    this.notify();
  }

  readonly cancelGestures = (): void => {
    this.pointer = null;
    this.brushStroke = null;
    this.ui.movePreview = null;
    this.planning.cancel();
    this.scheduleOverlay();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.cancelGestures();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.dom || event.isComposing) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable)
      return;
    if (document.querySelector('.wm-modal-open')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === 'z' && !event.shiftKey) {
      event.preventDefault();
      void this.undo();
    } else if (mod && (key === 'y' || (event.shiftKey && key === 'z'))) {
      event.preventDefault();
      void this.redo();
    } else if (mod && key === 's') {
      event.preventDefault();
      void this.save();
    } else if (event.key === 'Escape') {
      if (this.hasOpenDraft() || this.pointer !== null) {
        this.cancelDrafts();
        this.cancelGestures();
        this.setStatus('ready', '已取消草稿');
      } else if (this.exportSelection.selection() && this.ui.tool === 'region') {
        this.exportSelection.clear();
        this.notify();
      }
    } else if (event.key === 'Enter') {
      void this.finishDraft();
    } else if (event.key === '[') {
      this.ui.brush.radius = Math.max(40, this.ui.brush.radius - 40);
      this.scheduleOverlay();
      this.notify();
    } else if (event.key === ']') {
      this.ui.brush.radius = Math.min(1200, this.ui.brush.radius + 40);
      this.scheduleOverlay();
      this.notify();
    } else if (!mod && key === 'f') {
      event.preventDefault();
      if (this.ui.selection.kind === 'object' && this.ui.selection.id) this.focusSelection();
      else this.resetCamera();
    } else if (!mod && key === 'g') {
      event.preventDefault();
      this.setTool(this.ui.tool === 'move' ? 'select' : 'move');
    } else if (!mod && key === 'r') {
      const id = this.ui.selection.kind === 'object' ? this.ui.selection.id : null;
      const obj = id ? this.scene()?.objects.find((o) => o.id === id) : undefined;
      if (obj) {
        event.preventDefault();
        const delta = event.shiftKey ? -15 : 15;
        void setObjectRotation(this, obj.id, obj.transform.rotation + delta);
      }
    } else if (!mod && (event.key === 'Delete' || event.key === 'Backspace')) {
      const id = this.ui.selection.kind === 'object' ? this.ui.selection.id : null;
      if (id && !this.hasOpenDraft()) {
        event.preventDefault();
        void deleteObject(this, id);
      }
    } else if (!mod && event.key === '1') {
      this.setCameraPreset('aerial');
    } else if (!mod && event.key === '2') {
      this.setCameraPreset('street');
    } else if (!mod && event.key === '3') {
      this.setCameraPreset('top');
    } else if (
      !mod &&
      this.ui.view === '3d' &&
      (key === 'w' || key === 'a' || key === 's' || key === 'd')
    ) {
      event.preventDefault();
      const dist = this.three
        ? this.three.camera.position.distanceTo(this.three.orbit.controls.target)
        : 120;
      const step = Math.max(2, dist * 0.08) * (event.shiftKey ? 2.5 : 1);
      if (key === 'w') this.panCameraBy(step, 0);
      else if (key === 's') this.panCameraBy(-step, 0);
      else if (key === 'd') this.panCameraBy(0, step);
      else this.panCameraBy(0, -step);
    } else if (!mod && this.ui.view === '3d' && (key === 'q' || key === 'e')) {
      event.preventDefault();
      this.rotateCameraYaw(key === 'q' ? 15 : -15);
    } else if (!mod && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      const id = this.ui.selection.kind === 'object' ? this.ui.selection.id : null;
      if (id && this.ui.tool === 'move') {
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        const dx = key === 'arrowright' ? step : key === 'arrowleft' ? -step : 0;
        const dn = key === 'arrowup' ? step : key === 'arrowdown' ? -step : 0;
        void moveObjectDelta(this, id, dx, dn);
      }
    }
  };

  // The domain operations live in sibling modules.
  readonly undo = (): Promise<boolean> => undoOp(this);
  readonly redo = (): Promise<boolean> => redoOp(this);
  readonly save = (): Promise<boolean> => saveOp(this);
  readonly finishDraft = (): Promise<void> => finishDraftOp(this);
  brushStroke: BrushStroke | null = null;
  readonly setRectDrag = (start: MapPoint | null, current: MapPoint): void =>
    setRectDrag(this, start, current);
  readonly finishRectDrag = (start: MapPoint | null, end: MapPoint | null): Promise<void> =>
    finishRectDrag(this, start, end);
  readonly noteHoverForDraft = (point: MapPoint | null): void => hoverDraft(this, point);
  /** Called once an export region has been accepted (the page opens the export dialog from here). */
  onRegionDone: (() => void) | null = null;

  // ---- pointer routing -----------------------------------------------------------------------

  /** Authoritative terrain hit under the pointer, honouring the display-only vertical exaggeration. */
  async pointerHit3D(event: PointerEvent): Promise<MapPoint | null> {
    const three = this.three;
    if (!three || three.lost || !this.threeAvailable || !this.two) return null;
    const ve = this.ui.verticalExaggeration;
    if (ve === 1) {
      return unifiedPointerHit(this.document, this.two, three, 'three', event, this.events.signal);
    }
    // Undo the exaggeration on the ray, then let the exact paged ray test run.
    const rect = three.canvas.getBoundingClientRect();
    const { Raycaster, Vector2 } = await import('three');
    const raycaster = new Raycaster();
    raycaster.setFromCamera(
      new Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      ),
      three.camera,
    );
    raycaster.ray.origin.y /= ve;
    raycaster.ray.direction.y /= ve;
    raycaster.ray.direction.normalize();
    const origin = displayOrigin(this.document);
    raycaster.ray.origin.x += origin.east;
    raycaster.ray.origin.z -= origin.north;
    const { pagedRayHit } = await import('../../world-map-v2/paged-ray');
    return pagedRayHit(this.document, raycaster.ray, this.events.signal);
  }

  private overStage(event: Event): boolean {
    const dom = this.dom;
    if (!dom) return false;
    const target = event.target as Element | null;
    return (
      target === dom.two || (this.threeAvailable && target === dom.three) || target === dom.overlay
    );
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (this.disposed || !this.overStage(event)) return;
    // Keyboard focus must not stay on a panel button: Enter / Space would press it again.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
    this.gestures.onDown(event);
  };
  private onPointerMove = (event: PointerEvent): void => {
    if (this.disposed) return;
    this.gestures.onMove(event);
  };
  private onPointerUp = (event: PointerEvent): void => {
    if (this.disposed) return;
    this.gestures.onUp(event);
  };
  private onPointerCancel = (): void => {
    this.cancelGestures();
  };
  private onPointerLeave = (): void => {
    this.ui.cursor = null;
    this.scheduleOverlay();
    this.notify();
  };
  private onWheel = (event: WheelEvent): void => {
    if (this.disposed || !this.overStage(event)) return;
    if (this.ui.view === '3d') return; // OrbitControls dollies; coverage follows its change event
    event.preventDefault();
    event.stopPropagation();
    const two = this.two;
    if (!two) return;
    const b = two.bounds();
    const factor = Math.exp(Math.max(-1, Math.min(1, event.deltaY / 400)));
    const at = two.point(event.clientX, event.clientY);
    const c = this.document.describe().coordinates;
    const fx = (at.east - c.originEast) / c.spacingEast,
      fy = (at.north - c.originNorth) / c.spacingNorth;
    const w = Math.min(8192, Math.max(16, (b.maxX - b.minX) * factor));
    const h = w * ((b.maxY - b.minY) / (b.maxX - b.minX));
    const k = w / (b.maxX - b.minX);
    two.setBounds({
      minX: fx - (fx - b.minX) * k,
      maxX: fx + (b.maxX - fx) * k,
      minY: fy - (fy - b.minY) * k,
      maxY: fy + (b.maxY - fy) * k,
    });
    void h;
    this.requestCoverage();
    this.notify();
  };
  private onDoubleClick = (event: MouseEvent): void => {
    if (!this.overStage(event)) return;
    if (this.hasOpenDraft()) {
      event.preventDefault();
      event.stopPropagation();
      void this.finishDraft();
      return;
    }
    if (this.ui.view === '3d' && this.threeAvailable && this.three) {
      const hitId = this.projection?.pick3D(event.clientX, event.clientY) ?? null;
      if (hitId) {
        const obj = this.scene()?.objects.find((o) => o.id === hitId);
        if (obj?.kind === 'BUILDING' && this.ui.hierarchy.level === 'world') {
          enterLevel(this, 'building', { buildingId: hitId });
          return;
        }
        selectObject(this, hitId, { focus: true });
        return;
      }
      const dist = this.three.camera.position.distanceTo(this.three.orbit.controls.target);
      void this.pointerHit3D(event as unknown as PointerEvent).then((point) => {
        if (point && !this.disposed) {
          this.focusWorld(point, Math.min(70, Math.max(22, dist * 0.45)));
        }
      });
    }
  };

  // Gesture state machine lives in its own module to keep this class readable.
  private readonly gestures: GestureHandler = new GestureHandler(this);

  // ---- overlay --------------------------------------------------------------------------------

  scheduleOverlay(): void {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.overlay?.paint();
    });
  }

  currentSize(): { width: number; height: number; dpr: number } {
    return { width: this.cssWidth, height: this.cssHeight, dpr: this.dpr };
  }

  // ---- teardown ------------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ui.phase = 'CLOSED';
    this.cancelGestures();
    this.events.abort();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.coverageFrame);
    cancelAnimationFrame(this.resizeFrame);
    this.resizeObserver?.disconnect();
    const dom = this.dom;
    if (dom) {
      dom.stage.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
      dom.stage.removeEventListener('pointermove', this.onPointerMove, { capture: true });
      dom.stage.removeEventListener('pointerup', this.onPointerUp, { capture: true });
      dom.stage.removeEventListener('pointercancel', this.onPointerCancel, { capture: true });
      dom.stage.removeEventListener('pointerleave', this.onPointerLeave, { capture: true });
      dom.stage.removeEventListener('wheel', this.onWheel, { capture: true });
      dom.stage.removeEventListener('dblclick', this.onDoubleClick, { capture: true });
    }
    this.three?.orbit.controls.removeEventListener('change', this.onOrbitChange);
    this.direct.cancel();
    this.exportSelection.clear();
    this.projection?.dispose();
    this.viewport?.dispose();
    this.transport?.dispose();
    this.three?.dispose();
    this.session.dispose();
    this.listeners.clear();
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  // ---- shared helpers for the operation modules ----------------------------------------------

  async sampleAt(east: number, north: number): Promise<number | null> {
    const h = await this.ops.api.sample(east, north);
    return h.status === 'VALID' ? h.elevation : null;
  }

  /** Cursor readout without awaiting page loads: loaded samples answer, others show nothing. */
  updateCursor(point: MapPoint | null): void {
    if (!point) {
      this.ui.cursor = null;
    } else {
      const h = sampleHeight(this.document, point.east, point.north);
      const cursor: Cursor = {
        east: point.east,
        north: point.north,
        elevation: h.status === 'VALID' ? h.elevation : null,
      };
      this.ui.cursor = cursor;
      this.ui.lastCursor = cursor;
    }
    this.scheduleOverlay();
    this.notify();
  }

  /** Elevation from already-loaded pages only (null when the page is not resident). */
  sampleLoaded(east: number, north: number): number | null {
    const h = sampleHeight(this.document, east, north);
    return h.status === 'VALID' ? h.elevation : null;
  }

  hoverAllowed(): boolean {
    const now = performance.now();
    if (this.hoverBusy || now - this.hoverAt < 60) return false;
    this.hoverAt = now;
    return true;
  }

  setHoverBusy(value: boolean): void {
    this.hoverBusy = value;
  }

  layerKeyOf(object: SceneObject): LayerKey {
    return KIND_LAYER[object.kind];
  }

  /** The object ids the user can currently edit; null means layers are not initialized yet. */
  layerEditable(key: LayerKey): { ok: boolean; reason: string } {
    if (this.readOnly) return { ok: false, reason: '这张地图是只读的，所有编辑都不可用' };
    const l = this.sceneSummary().layers.find((x) => x.key === key);
    if (l?.locked)
      return {
        ok: false,
        reason: `图层「${LAYER_NAME[key]}」已锁定，所以不能编辑。可在右侧“图层”面板中解锁`,
      };
    if (l && !l.visible)
      return {
        ok: false,
        reason: `图层「${LAYER_NAME[key]}」已隐藏，所以不能编辑。可在右侧“图层”面板中显示`,
      };
    return { ok: true, reason: '' };
  }

  setPanel(panel: PanelId | null): void {
    this.ui.panel = panel;
    this.notify();
  }

  /** Updates one group of tool settings (water / road / build / object / expand). */
  patch<K extends 'water' | 'road' | 'build' | 'object' | 'expand'>(
    key: K,
    patch: Partial<UiState[K]>,
  ): void {
    this.ui[key] = { ...this.ui[key], ...patch };
    this.scheduleOverlay();
    this.notify();
  }

  setBrushPoint(patch: Partial<EditorState['brush']>): void {
    this.ui.brush = { ...this.ui.brush, ...patch };
    this.scheduleOverlay();
    this.notify();
  }

  setObjectMode(mode: ObjectMode): void {
    this.ui.object = { ...this.ui.object, mode };
    this.notify();
  }

  setPrecision(patch: {
    points?: PrecisionPoint[];
    selected?: number;
    slope?: SlopeLine | null;
  }): void {
    this.ui.precision = {
      points: patch.points ?? this.ui.precision.points,
      selected: patch.selected ?? this.ui.precision.selected,
      slope: patch.slope === undefined ? this.ui.precision.slope : patch.slope,
    };
    this.scheduleOverlay();
    this.notify();
  }
}

export interface BrushStroke {
  pointerId: number;
  token: ReturnType<UnifiedWorldSession['token']>;
  points: MapPoint[];
  settings: { kind: BrushKind; radius: number; strength: number; height: number };
}

export interface PointerGesture {
  id: number;
  mode: 'pan' | 'brush' | 'click' | 'rect' | 'move' | 'maybe-pan' | 'none';
  x0: number;
  y0: number;
  moved: boolean;
  bounds?: TerrainIndexBounds;
  start?: MapPoint;
  current?: MapPoint;
  moveId?: string;
  moveBase?: { east: number; north: number };
  moveOrigin?: MapPoint;
}

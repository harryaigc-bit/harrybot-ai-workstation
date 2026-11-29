import { decodeIpcError } from '@hairuibo/ipc-contracts';
import { createWorldMapRenderer } from '../world-map-3d/renderer';
import {
  TerrainBindingController,
  type TerrainBindingSelection,
  type TerrainBindingState,
} from '../world-map-3d/terrain-binding';
import type { SpatialHostBinding, SpatialHostSnapshot } from '../world-map-3d/spatial-types';
import type { TerrainPlacementDisplayInput } from '../world-map-3d/terrain-placement-display-adapter';
import type { RendererState, WorldMapRenderer } from '../world-map-3d/types';
import type { WorldMap3DHostApi } from './hostApi';
import {
  CURRENT_LIVE_LABEL,
  INITIAL_SNAPSHOT,
  buildVersionOptions,
  classifyError,
  deriveDisplayOrigin,
  type HostSnapshot,
  MAX_RECREATIONS,
  type PreviewGateReason,
  type RendererFailure,
  type SessionChangeReason,
  type VersionOption,
} from './previewModel';

export const SESSION_POLL_MS = 5000;
export const RENDERER_POLL_MS = 250;
/**
 * A verified session is "fresh" for this long. Preview input (pointer, wheel, keyboard) older than
 * that is held back from the camera controls until a new check confirmed the identity; interaction
 * triggered checks are spaced at least this far apart.
 */
export const INTERACTION_MIN_INTERVAL_MS = 1000;
/** Consecutive unreadable session checks after which the preview fails closed. */
export const UNVERIFIED_FAIL_CLOSED_AFTER = 3;
/** The context must be back within this time or "重新创建" is offered (never automatic). */
export const CONTEXT_RESTORE_TIMEOUT_MS = 8000;
/** Host-side code: the sealed controller is not changed to produce this message. */
export const MODEL_SOURCE_UNSUPPORTED = 'MODEL_SOURCE_UNSUPPORTED';

export interface PreviewHostOptions {
  readonly api: WorldMap3DHostApi;
  /** Connected element that will own exactly one canvas. */
  readonly element: HTMLElement;
  /** Test seam; defaults to the sealed `createWorldMapRenderer`. */
  readonly createRenderer?: () => WorldMapRenderer;
  readonly sessionPollMs?: number;
  readonly rendererPollMs?: number;
  /** Clock seam for tests. */
  readonly now?: () => number;
  readonly contextRestoreTimeoutMs?: number;
  /**
   * The host observed an authoritative session mismatch (project closed or another session/project is
   * open). It never adopts another project itself: the parent decides (WorldMapPage re-syncs through its
   * own store). Called once per transition into the gate.
   */
  readonly onSessionChange?: (reason: SessionChangeReason) => void;
  /**
   * CR-07: the ONE editable spatial draft shown in the viewport. The host only displays it and forwards the
   * user's direct manipulation; it never reads or writes the draft's persistence.
   */
  readonly spatial?: SpatialHostBinding;
}

interface Token {
  current(): boolean;
}

const NO_BLOCKERS: readonly string[] = [];

type Bounds = { readonly size: readonly number[]; readonly center: readonly number[] };

function boundsChanged(a: Bounds | null, b: Bounds | null): boolean {
  if (!a || !b) return a !== b;
  const radius = Math.max(Math.hypot(...b.size) / 2, 1e-6);
  const moved = Math.hypot(...b.center.map((v, i) => v - (a.center[i] ?? 0)));
  const resized = b.size.some((v, i) => {
    const prev = a.size[i] ?? 0;
    return Math.abs(v - prev) > Math.max(Math.abs(prev), 1e-6) * 0.01;
  });
  return moved > radius * 0.25 || resized;
}

function shallowEqual(a: HostSnapshot, b: HostSnapshot): boolean {
  return (Object.keys(a) as (keyof HostSnapshot)[]).every((key) => Object.is(a[key], b[key]));
}

/**
 * Framework-free owner of one host element: exactly one Renderer and one
 * TerrainBindingController at a time. React only creates it in an effect and disposes it in
 * the cleanup. It reads through the four approved Main APIs and never writes business data.
 *
 * Cleanup ordering (dispose and recreate): 1. invalidate the operation token, 2. dispose the
 * controller, 3. destroy the renderer.
 */
export class PreviewHost {
  private renderer: WorldMapRenderer | null = null;
  private controller: TerrainBindingController | null = null;
  private snap: HostSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private disposed = false;
  private op = 0;
  private instance = 0;
  private identity: { projectId: string; worldMapId: string } | null = null;
  private terrainId: string | null = null;
  private options_: readonly VersionOption[] = [];
  /** Source types of every version, from the authoritative descriptor (MODEL-only detection). */
  private sourceTypes = new Map<string, readonly string[]>();
  private currentVersionId: string | null = null;
  /** The last session check could not be answered: shown explicitly, never treated as valid. */
  private unverified = false;
  private origin: TerrainPlacementDisplayInput['displayOrigin'] = {
    east: 0,
    north: 0,
    elevation: 0,
  };
  private selectedVersionId: string | null = null;
  private sessionId: string | null = null;
  private displayedLabel: string | null = null;
  private failure: RendererFailure | null = null;
  private errorCode: string | null = null;
  private status: HostSnapshot['status'] = 'starting';
  private gate: PreviewGateReason | null = null;
  private lastFocusKey: string | null = null;
  private lastBounds: Bounds | null = null;
  /** The single in-flight session check; every trigger (timer, focus, input) shares it. */
  private checkInFlight: Promise<void> | null = null;
  private verifiedAt: number | null = null;
  private lastInteractionCheckAt: number | null = null;
  private unreadableCount = 0;
  private contextLostSince: number | null = null;
  private contextTimedOut = false;
  private recreations = 0;
  private readonly now: () => number;
  private refreshToken: number | undefined;
  private refreshSeen = false;
  private spatialUnsubscribe: (() => void) | null = null;
  private spatialApplied: {
    snapshot: SpatialHostSnapshot;
    editable: boolean;
    east: number;
    north: number;
    elevation: number;
  } | null = null;
  private spatialFramed = false;
  private readonly sessionTimer: ReturnType<typeof setInterval>;
  private readonly rendererTimer: ReturnType<typeof setInterval>;

  constructor(private readonly options: PreviewHostOptions) {
    this.now = options.now ?? Date.now;
    this.createInstance();
    this.sessionTimer = setInterval(
      () => void this.checkSession(),
      options.sessionPollMs ?? SESSION_POLL_MS,
    );
    this.rendererTimer = setInterval(
      () => this.pollRenderer(),
      options.rendererPollMs ?? RENDERER_POLL_MS,
    );
    window.addEventListener('focus', this.onFocus);
    document.addEventListener('visibilitychange', this.onVisibility);
    // Capture phase on the element that CONTAINS the canvas: it runs before the camera controls (which
    // listen on the canvas itself) and can keep stale-session input away from them.
    options.element.addEventListener('pointerdown', this.onInput, true);
    options.element.addEventListener('wheel', this.onInput, { capture: true, passive: false });
    options.element.addEventListener('keydown', this.onInput, true);
    // Passive proactive verification: a pointer moving over the canvas refreshes a stale verification
    // before the gesture that follows, so the guard above rarely has to hold anything back.
    options.element.addEventListener('pointerenter', this.onHover, {
      capture: true,
      passive: true,
    });
    options.element.addEventListener('pointermove', this.onHover, { capture: true, passive: true });
    this.bindSpatial();
    this.publish();
  }

  // ---- subscription (useSyncExternalStore) ---------------------------------------------

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getSnapshot = (): HostSnapshot => this.snap;

  // ---- public commands -----------------------------------------------------------------

  /** Parent-owned identity. A change invalidates the old display immediately. */
  setIdentity(projectId: string, worldMapId: string): void {
    if (this.disposed) return;
    const same = this.identity?.projectId === projectId && this.identity.worldMapId === worldMapId;
    if (same) return;
    this.begin();
    this.identity = { projectId, worldMapId };
    this.terrainId = null;
    this.options_ = [];
    this.selectedVersionId = null;
    this.sessionId = null;
    this.displayedLabel = null;
    this.errorCode = null;
    this.gate = null;
    this.lastFocusKey = null;
    this.lastBounds = null;
    this.verifiedAt = null;
    this.unreadableCount = 0;
    this.contextLostSince = null;
    this.contextTimedOut = false;
    this.controller?.clear();
    this.status = 'loading';
    this.publish();
    void this.reload(true);
  }

  /** First call records the baseline; later changes request a fresh authoritative read. */
  setRefreshToken(token: number | undefined): void {
    if (this.disposed) return;
    if (!this.refreshSeen) {
      this.refreshSeen = true;
      this.refreshToken = token;
      return;
    }
    if (Object.is(token, this.refreshToken)) return;
    this.refreshToken = token;
    this.refresh();
  }

  /** Full authoritative reload; keeps the renderer and the old picture (marked stale). */
  refresh(): void {
    if (this.disposed || !this.identity || this.failure) return;
    void this.reload(true);
  }

  /** Same as refresh but never trusts the previous session identity. */
  retry(): void {
    if (this.disposed || !this.identity) return;
    if (this.failure) return;
    this.sessionId = null;
    void this.reload(true);
  }

  selectVersion(versionId: string | null): void {
    if (this.disposed) return;
    if (versionId !== null && !this.options_.some((v) => v.id === versionId)) return;
    if (versionId === this.selectedVersionId && this.status !== 'failed') return;
    this.selectedVersionId = versionId;
    if (this.terrainId === null || this.status === 'gate' || this.failure) {
      // Nothing loaded yet (or unavailable): the stored choice is applied by the next reload.
      this.publish();
      return;
    }
    const token = this.begin();
    this.errorCode = null;
    this.status = 'loading';
    this.publish();
    void this.runSelect(token, false);
  }

  focus(): void {
    this.guarded(() => this.renderer?.focusTerrain());
  }

  /** Frame one spatial object (or all of them with null). Camera only; the draft is untouched. */
  focusSpatial(id: string | null): void {
    this.guarded(() => this.renderer?.focusSpatialObject(id));
  }

  resetCamera(): void {
    this.guarded(() => this.renderer?.resetCamera());
  }

  /** Camera commands are input too: they run only against a freshly verified session. */
  private guarded(action: () => void): void {
    if (this.disposed || !this.renderer || this.failure) return;
    const run = (): void => {
      try {
        action();
      } catch {
        /* nothing displayed / renderer no longer usable: the poll reports failures */
      }
    };
    if (!this.snap.hasTerrain || this.isFresh()) {
      run();
      return;
    }
    void this.checkSession().then(() => {
      if (!this.disposed && !this.failure && this.isFresh()) run();
    });
  }

  /** Explicit user action only; never called automatically. */
  recreate(): void {
    if (this.disposed) return;
    // approved budget: at most MAX_RECREATIONS manual recreations per mount
    if (this.recreations >= MAX_RECREATIONS) return;
    this.recreations++;
    this.begin(); // 1. invalidate every in-flight continuation
    this.teardownInstance(); // 2. dispose controller, 3. destroy renderer
    this.failure = null;
    this.errorCode = null;
    this.displayedLabel = null;
    this.lastFocusKey = null;
    this.lastBounds = null;
    this.verifiedAt = null;
    this.contextLostSince = null;
    this.contextTimedOut = false;
    this.createInstance();
    this.bindSpatial(); // after the constructor-time listeners: the session guard keeps running first
    this.status = this.identity ? 'loading' : 'starting';
    this.publish();
    if (this.identity && !this.hasFailure()) void this.reload(true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.begin(); // 1. invalidate
    this.disposed = true;
    clearInterval(this.sessionTimer);
    clearInterval(this.rendererTimer);
    window.removeEventListener('focus', this.onFocus);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.options.element.removeEventListener('pointerdown', this.onInput, true);
    this.options.element.removeEventListener('wheel', this.onInput, true);
    this.options.element.removeEventListener('keydown', this.onInput, true);
    this.options.element.removeEventListener('pointerenter', this.onHover, true);
    this.options.element.removeEventListener('pointermove', this.onHover, true);
    this.spatialUnsubscribe?.();
    this.spatialUnsubscribe = null;
    this.teardownInstance(); // 2. controller, 3. renderer
    this.listeners.clear();
  }

  // ---- CR-07 spatial objects -----------------------------------------------------------

  /**
   * (Re)attach the spatial editor to the current renderer. Called after the session guard's listeners exist
   * (constructor) and after every recreation, so the guard is always registered first and input it held
   * back (`defaultPrevented`) never reaches the editor.
   */
  private bindSpatial(): void {
    const binding = this.options.spatial;
    if (!binding || !this.renderer || this.failure) return;
    this.spatialApplied = null;
    this.spatialFramed = false;
    try {
      this.renderer.attachSpatialInput(this.options.element);
    } catch {
      return; // an unusable renderer is reported by the poll
    }
    if (!this.spatialUnsubscribe)
      this.spatialUnsubscribe = binding.subscribe(() => this.applySpatial());
    this.applySpatial();
  }

  private applySpatial(): void {
    const binding = this.options.spatial;
    const renderer = this.renderer;
    if (this.disposed || !binding || !renderer || this.failure) return;
    const snapshot = binding.getSnapshot();
    // Not editable while the session is unconfirmed or gated: edits stay a local draft but the viewport
    // does not accept new gestures against a project it can no longer vouch for.
    const editable = snapshot.editable && this.status !== 'gate' && !this.unverified;
    const o = this.origin;
    const prev = this.spatialApplied;
    const needsFraming =
      !this.spatialFramed && this.status === 'no-terrain' && snapshot.objects.length > 0;
    if (
      prev &&
      !needsFraming &&
      prev.snapshot === snapshot &&
      prev.editable === editable &&
      prev.east === o.east &&
      prev.north === o.north &&
      prev.elevation === o.elevation
    )
      return;
    try {
      if (
        !prev ||
        prev.snapshot.objects !== snapshot.objects ||
        prev.east !== o.east ||
        prev.north !== o.north ||
        prev.elevation !== o.elevation
      )
        renderer.setSpatialObjects(snapshot.objects, o);
      renderer.setSpatialSelection(snapshot.selectedId);
      renderer.setSpatialEditing({ tool: snapshot.tool, editable, handlers: binding.handlers });
      this.spatialApplied = {
        snapshot,
        editable,
        east: o.east,
        north: o.north,
        elevation: o.elevation,
      };
      // Without a terrain nothing else frames the view: show the objects once.
      if (needsFraming) {
        this.spatialFramed = true;
        renderer.focusSpatialObject(null);
      }
    } catch {
      /* renderer no longer usable: the poll reports the failure */
    }
  }

  // ---- instance ownership --------------------------------------------------------------

  private createInstance(): void {
    this.instance++;
    try {
      const renderer = this.options.createRenderer?.() ?? createWorldMapRenderer();
      this.renderer = renderer;
      renderer.mount(this.options.element);
      this.controller = new TerrainBindingController(this.options.api, renderer);
      if (renderer.getState() === 'error') {
        const message = renderer.getDiagnostics().error ?? '';
        this.failure = /connected/i.test(message) ? 'RENDERER_FAILED' : 'WEBGL_UNAVAILABLE';
      }
    } catch {
      this.failure = 'RENDERER_FAILED';
    }
  }

  private teardownInstance(): void {
    try {
      this.controller?.dispose();
    } finally {
      this.controller = null;
      try {
        this.renderer?.destroy();
      } finally {
        this.renderer = null;
      }
    }
  }

  /** Read through a method: the flag can change across an await, which narrowing cannot see. */
  private isDisposed(): boolean {
    return this.disposed;
  }

  private hasFailure(): boolean {
    return this.failure !== null;
  }

  private sameIdentity(id: { projectId: string; worldMapId: string }): boolean {
    return this.identity === id;
  }

  private begin(): Token {
    const op = ++this.op;
    return { current: () => !this.disposed && this.op === op };
  }

  // ---- loading -------------------------------------------------------------------------

  private async reload(autoRetry: boolean): Promise<void> {
    const id = this.identity;
    const controller = this.controller;
    if (!id || !controller || this.failure) return;
    const token = this.begin();
    this.errorCode = null;
    this.gate = null;
    this.status = 'loading';
    this.publish();
    try {
      let context: Awaited<ReturnType<WorldMap3DHostApi['getCurrentProjectContext']>>;
      try {
        context = await this.options.api.getCurrentProjectContext();
      } catch {
        if (token.current()) this.unreadableWhileLoading();
        return;
      }
      if (!token.current()) return;
      if (!context) return this.toGate('NO_PROJECT');
      if (context.projectId !== id.projectId) return this.toGate('SESSION_INVALID');
      this.sessionId = context.sessionId;
      this.unverified = false;
      this.unreadableCount = 0;
      this.verifiedAt = this.now();
      const view = await this.options.api.loadWorldMapRendererView({
        projectId: id.projectId,
        worldMapId: id.worldMapId,
      });
      if (!token.current()) return;
      if (view.worldMap.id !== id.worldMapId || view.worldMap.projectId !== id.projectId)
        return this.fail('MAP_TERRAIN_MISMATCH');
      if (view.terrain === null) {
        controller.clear();
        this.terrainId = null;
        this.options_ = [];
        this.selectedVersionId = null;
        this.displayedLabel = null;
        this.origin = { east: 0, north: 0, elevation: 0 };
        this.status = 'no-terrain';
        this.publish();
        return;
      }
      this.terrainId = view.terrain.terrainId;
      this.options_ = buildVersionOptions(view.terrain);
      this.currentVersionId = view.terrain.currentVersion?.terrainVersionId ?? null;
      this.sourceTypes = new Map(
        view.terrain.versions.map((v) => [v.terrainVersionId, v.sources.map((p) => p.sourceType)]),
      );
      this.origin = deriveDisplayOrigin(view.terrain.placement);
      if (
        this.selectedVersionId !== null &&
        !this.options_.some((v) => v.id === this.selectedVersionId)
      )
        this.selectedVersionId = null;
      await this.runSelect(token, autoRetry);
    } catch (error) {
      if (!token.current()) return;
      this.fail(decodeIpcError(error).code);
    }
  }

  private async runSelect(token: Token, autoRetry: boolean): Promise<void> {
    const id = this.identity;
    const controller = this.controller;
    if (!id || !controller || this.terrainId === null || this.failure) return;
    const selection: TerrainBindingSelection = {
      projectId: id.projectId,
      worldMapId: id.worldMapId,
      terrainId: this.terrainId,
      viewMode: this.selectedVersionId === null ? 'CURRENT_LIVE' : 'HISTORICAL_VERSION',
      ...(this.selectedVersionId === null ? {} : { terrainVersionId: this.selectedVersionId }),
      displayOrigin: this.origin,
    };
    // A terrain whose pinned sources are all MODEL files cannot be previewed by the sealed
    // height-map pipeline. Say so instead of letting it look like a missing AssetVersion.
    const requested = this.selectedVersionId ?? this.currentVersionId;
    const types = requested === null ? undefined : this.sourceTypes.get(requested);
    if (types && types.length > 0 && types.every((t) => t === 'MODEL')) {
      this.fail(MODEL_SOURCE_UNSUPPORTED);
      return;
    }
    let result: TerrainBindingState;
    try {
      result = await controller.select(selection);
    } catch (error) {
      if (token.current()) this.fail(decodeIpcError(error).code);
      return;
    }
    if (!token.current() || result.state === 'cancelled') return;
    if (result.state === 'ready' && result.displayed) {
      this.displayedLabel =
        result.requested?.viewMode === 'CURRENT_LIVE'
          ? CURRENT_LIVE_LABEL
          : (this.options_.find((v) => v.id === result.displayed?.terrainVersionId)?.label ?? null);
      this.errorCode = null;
      this.status = 'ready';
      this.maybeFocus();
      this.publish();
      return;
    }
    const code = result.error?.code ?? 'TERRAIN_RENDER_FAILED';
    if (code === 'CURRENT_VERSION_CHANGED' && autoRetry) {
      // The live version moved while loading: one fresh authoritative attempt, then report.
      await this.reload(false);
      return;
    }
    this.fail(code);
  }

  /** The context could not be read while (re)loading: same policy as an unreadable periodic check. */
  private unreadableWhileLoading(): void {
    this.verifiedAt = null;
    this.unreadableCount++;
    if (this.unreadableCount >= UNVERIFIED_FAIL_CLOSED_AFTER && this.status !== 'gate') {
      this.toGate('UNVERIFIABLE');
      return;
    }
    this.unverified = true;
    this.errorCode = 'SESSION_UNREADABLE';
    this.status = 'failed';
    this.publish();
  }

  private fail(code: string): void {
    if (classifyError(code) === 'SESSION') {
      this.toGate('SESSION_INVALID');
      return;
    }
    this.errorCode = code;
    this.status = 'failed';
    this.publish();
  }

  private toGate(reason: PreviewGateReason): void {
    const wasGate = this.status === 'gate';
    this.begin();
    this.controller?.clear();
    this.verifiedAt = null;
    this.contextLostSince = null;
    this.contextTimedOut = false;
    this.terrainId = null;
    this.options_ = [];
    this.selectedVersionId = null;
    this.sessionId = null;
    this.unverified = false;
    this.displayedLabel = null;
    this.lastFocusKey = null;
    this.lastBounds = null;
    this.errorCode = null;
    this.gate = reason;
    this.status = 'gate';
    this.publish();
    // A confirmed mismatch is reported to the parent once per transition; an unreadable session is not
    // a confirmed change, so nothing is told (the parent would only fail to read it as well).
    if (!wasGate && reason !== 'UNVERIFIABLE') this.options.onSessionChange?.(reason);
  }

  private maybeFocus(): void {
    if (!this.renderer || !this.identity || this.terrainId === null) return;
    const key = `${this.identity.projectId}:${this.identity.worldMapId}:${this.terrainId}`;
    const bounds = this.renderer.getTerrainStatus().bounds;
    if (!bounds) return;
    if (key !== this.lastFocusKey || boundsChanged(this.lastBounds, bounds)) {
      try {
        this.renderer.focusTerrain();
      } catch {
        return;
      }
      this.lastFocusKey = key;
      this.lastBounds = { size: [...bounds.size], center: [...bounds.center] };
    }
  }

  // ---- session and renderer monitoring -------------------------------------------------

  private readonly onFocus = (): void => void this.checkSession();
  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible') void this.checkSession();
  };

  private isFresh(): boolean {
    return (
      this.verifiedAt !== null &&
      !this.unverified &&
      this.now() - this.verifiedAt < INTERACTION_MIN_INTERVAL_MS
    );
  }

  /**
   * Capture-phase guard on the canvas host. With a displayed terrain and no recently verified session
   * the input never reaches the orbit/pan/zoom controls; a check is requested (throttled, coalesced).
   * An asynchronous check is never treated as successful before it resolves.
   */
  private readonly onInput = (event: Event): void => {
    if (this.disposed || this.failure !== null || this.status === 'gate') return;
    if (!this.snap.hasTerrain || this.isFresh()) return;
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
    if (this.checkInFlight) return;
    const t = this.now();
    if (
      this.lastInteractionCheckAt !== null &&
      t - this.lastInteractionCheckAt < INTERACTION_MIN_INTERVAL_MS
    )
      return;
    this.lastInteractionCheckAt = t;
    void this.checkSession();
  };

  /**
   * Never consumes, replays or alters an event; it only requests the same throttled, coalesced check
   * the guard would. The guard stays authoritative: an unverified session still blocks input.
   */
  private readonly onHover = (): void => {
    if (this.disposed || this.failure !== null || this.status === 'gate') return;
    if (!this.snap.hasTerrain || this.isFresh() || this.checkInFlight) return;
    const t = this.now();
    if (
      this.lastInteractionCheckAt !== null &&
      t - this.lastInteractionCheckAt < INTERACTION_MIN_INTERVAL_MS
    )
      return;
    this.lastInteractionCheckAt = t;
    void this.checkSession();
  };

  /** One session check at a time; every caller shares the in-flight promise. */
  private checkSession(): Promise<void> {
    if (this.disposed || !this.identity) return Promise.resolve();
    if (this.checkInFlight) return this.checkInFlight;
    const run: Promise<void> = this.doCheckSession().finally(() => {
      if (this.checkInFlight === run) this.checkInFlight = null;
    });
    this.checkInFlight = run;
    return run;
  }

  private async doCheckSession(): Promise<void> {
    const id = this.identity;
    if (!id) return;
    try {
      const context = await this.options.api.getCurrentProjectContext();
      if (this.isDisposed() || !this.sameIdentity(id)) return;
      this.unreadableCount = 0;
      this.setUnverified(false);
      if (this.status === 'gate') {
        // Same project returned: resume. A different project is never adopted.
        if (context && context.projectId === id.projectId) void this.reload(true);
        return;
      }
      if (!context) this.toGate('NO_PROJECT');
      else if (context.projectId !== id.projectId) this.toGate('SESSION_INVALID');
      else if (this.sessionId !== null && context.sessionId !== this.sessionId)
        this.toGate('SESSION_INVALID');
      else this.verifiedAt = this.now();
    } catch {
      // Unknown answer: never "valid". The picture stays but input is held back, new protected reads
      // are impossible (the sealed controller's first step is the same read), and after
      // UNVERIFIED_FAIL_CLOSED_AFTER consecutive failures the preview fails closed.
      if (this.isDisposed() || !this.sameIdentity(id)) return;
      this.verifiedAt = null;
      this.unreadableCount++;
      if (this.status !== 'gate' && this.unreadableCount >= UNVERIFIED_FAIL_CLOSED_AFTER) {
        this.toGate('UNVERIFIABLE');
        return;
      }
      this.setUnverified(true);
    }
  }

  private setUnverified(value: boolean): void {
    if (this.unverified === value) return;
    this.unverified = value;
    this.publish();
  }

  private pollRenderer(): void {
    if (this.disposed || !this.renderer) return;
    const state: RendererState = this.renderer.getState();
    if (state === 'context-lost') {
      const t = this.now();
      this.contextLostSince ??= t;
      if (
        !this.contextTimedOut &&
        t - this.contextLostSince >=
          (this.options.contextRestoreTimeoutMs ?? CONTEXT_RESTORE_TIMEOUT_MS)
      )
        this.contextTimedOut = true;
    } else {
      this.contextLostSince = null;
      this.contextTimedOut = false;
    }
    if (
      this.failure === null &&
      (state === 'error' || state === 'unmounted' || state === 'destroyed')
    ) {
      this.failure = 'RENDERER_FAILED';
      this.begin();
      this.controller?.clear();
      this.displayedLabel = null;
    }
    this.publish();
  }

  // ---- snapshot ------------------------------------------------------------------------

  private publish(): void {
    const displayed = this.controller?.snapshot();
    const hasTerrain = (displayed?.displayed ?? null) !== null && !this.hasFailure();
    const selected = this.options_.find((v) => v.id === this.selectedVersionId);
    this.applySpatial();
    const next: HostSnapshot = {
      status: this.status,
      gate: this.gate,
      rendererState: this.renderer?.getState() ?? 'none',
      rendererFailure: this.failure,
      versions:
        this.options_.length === this.snap.versions.length &&
        this.options_.every((v, i) => v === this.snap.versions[i])
          ? this.snap.versions
          : this.options_,
      selectedVersionId: this.selectedVersionId,
      displayedLabel: hasTerrain ? this.displayedLabel : null,
      // Stale = the picture is the last success while the latest request failed.
      stale: hasTerrain && this.status === 'failed',
      hasTerrain,
      errorCode: this.errorCode,
      requestedBlockers: this.status === 'failed' && selected ? selected.blockers : NO_BLOCKERS,
      sessionUnverified: this.unverified && this.status !== 'gate',
      contextTimedOut: this.contextTimedOut,
      recreationsLeft: MAX_RECREATIONS - this.recreations,
      rendererInstance: this.instance,
    };
    if (shallowEqual(this.snap, next)) return;
    this.snap = next;
    for (const listener of [...this.listeners]) listener();
  }
}

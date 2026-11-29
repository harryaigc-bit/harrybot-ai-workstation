/**
 * World Map UI store (M08-B16)
 *
 * All UI logic lives here, free of React, so it can be tested under plain Node with
 * a fake API. The store holds ONLY view state: the active project/map, selections,
 * search text, the route being drawn, an in-memory drag preview, import-dialog steps
 * and the last error. Every change to business data goes through the typed
 * window.hairuiboAPI (IPC); the store then RE-READS the truth. Nothing is persisted
 * in the Renderer (no localStorage, no direct DB, no path handling).
 *
 * Preview vs. commit: dragging a place or drawing a route updates `preview` /
 * `draft` in MEMORY ONLY. Only commitPlaceMove() / finishDraftRoute() call IPC, and
 * each commit is one undoable step in the main-process edit session.
 */

import type {
  GlobalSceneTemplate,
  MapEditRequest,
  MapEditSessionState,
  MapImportDecision,
  MapImportPlan,
  MapImportWorkLinkResolution,
  MapImportResult,
  MapOverwriteConfirmation,
  Place,
  PlaceSearchResult,
  RouteSummaryWithEta,
  SpatialPosition,
  TransportMode,
  TransportSpeedTable,
  WorldMap,
  WorldMapExportFile,
  WorldMapLimits,
  WorldMapRouteDetail,
  WorldMapTerrainRegionView,
  CopyGlobalToPlaceResult,
  CopyPlaceToGlobalResult,
} from '@hairuibo/shared-types';
import type { RecentProjectEntryResponse } from '@hairuibo/ipc-contracts';
import type { WorldMapApi } from './worldMapApi';
import { describeIpcError, formatBytes, roundPosition, type UiError } from './viewModel';

export type UiPhase = 'LOADING' | 'NO_PROJECT' | 'READY';
export type EditorMode = 'VIEW' | 'ADD_PLACE' | 'DRAW_ROUTE' | 'ADD_WAYPOINT';

export type ImportFlow =
  | { readonly step: 'IDLE' }
  | { readonly step: 'PLAN'; readonly plan: MapImportPlan }
  | {
      readonly step: 'CONFIRM_OVERWRITE';
      readonly plan: MapImportPlan;
      readonly confirmation: MapOverwriteConfirmation;
      /** CR-04 B14: the explicit work link choice made in the plan dialog (sent with the OVERWRITE). */
      readonly workLink?: MapImportWorkLinkResolution;
    }
  | { readonly step: 'DONE'; readonly result: MapImportResult };

/** CR-08 L3: where the backup of an overwritten map stands. Only SAVED means a file exists. */
export type BackupStatus = 'UNSAVED' | 'SAVING' | 'SAVED' | 'CANCELLED' | 'FAILED';

/**
 * CR-08 L3: the package of the map content an import just replaced, kept in memory until it is saved as a
 * file or explicitly discarded. It survives closing the result dialog, selecting another map, leaving the
 * World Map page (see `retainedBackups`) and switching to another project and back; only quitting the
 * application ends it (the panel says so).
 */
export interface PendingBackup {
  readonly mapName: string;
  /** The package JSON text, exactly what is written to the file. */
  readonly packageJson: string;
  readonly spatialObjects: number;
  readonly terrainVersions: number;
  readonly status: BackupStatus;
  /** The saved file's NAME, only when status is SAVED. */
  readonly fileName: string | null;
  /** Why the last save did not happen (cancelled, or the error), null otherwise. */
  readonly message: string | null;
}

export interface Selection {
  readonly kind: 'NONE' | 'PLACE' | 'ROUTE';
  readonly id: string | null;
}

/** In-memory drag preview of a place. Never persisted until committed. */
export interface PlacePreview {
  readonly placeId: string;
  readonly position: SpatialPosition;
}

/** What the UI needs from a user-picked file (a browser File satisfies this). */
export interface PickedFile {
  readonly name: string;
  readonly size: number;
  text(): Promise<string>;
}

/** A Global copy waiting for the user's explicit confirmation (nothing has been copied yet). */
export type PendingCopy =
  | { readonly kind: 'TO_GLOBAL'; readonly placeId: string; readonly placeName: string }
  | {
      readonly kind: 'FROM_GLOBAL';
      readonly templateId: string;
      readonly templateName: string;
      readonly target:
        | {
            readonly kind: 'NEW_PLACE';
            readonly name?: string;
            readonly position?: SpatialPosition;
          }
        | { readonly kind: 'EXISTING_PLACE'; readonly placeId: string };
    };

export interface WorldMapUiState {
  readonly phase: UiPhase;
  readonly projectId: string | null;
  readonly readOnly: boolean;
  readonly recentProjects: readonly RecentProjectEntryResponse[];
  readonly maps: readonly WorldMap[];
  /** true only after the map list of the CURRENT project was read successfully (an unread list is not "no maps"). */
  readonly mapsLoaded: boolean;
  readonly activeMapId: string | null;
  readonly places: readonly Place[];
  readonly routes: readonly RouteSummaryWithEta[];
  readonly terrainRegions: readonly WorldMapTerrainRegionView[];
  readonly transport: TransportSpeedTable | null;
  /** Resource limits enforced by the main process (null until loaded). */
  readonly limits: WorldMapLimits | null;
  readonly selection: Selection;
  readonly routeDetail: WorldMapRouteDetail | null;
  readonly search: { readonly query: string; readonly result: PlaceSearchResult | null };
  readonly edit: MapEditSessionState | null;
  readonly mode: EditorMode;
  readonly draft: readonly SpatialPosition[];
  readonly preview: PlacePreview | null;
  readonly importFlow: ImportFlow;
  /** CR-08 L3: the unsaved (or just saved) backup of an overwritten map. */
  readonly pendingBackup: PendingBackup | null;
  readonly templates: readonly GlobalSceneTemplate[] | null;
  readonly pendingCopy: PendingCopy | null;
  readonly lastCopy: CopyPlaceToGlobalResult | CopyGlobalToPlaceResult | null;
  readonly notice: string | null;
  readonly error: UiError | null;
  readonly busy: boolean;
}

export const INITIAL_UI_STATE: WorldMapUiState = {
  phase: 'LOADING',
  projectId: null,
  readOnly: false,
  recentProjects: [],
  maps: [],
  mapsLoaded: false,
  activeMapId: null,
  places: [],
  routes: [],
  terrainRegions: [],
  transport: null,
  limits: null,
  selection: { kind: 'NONE', id: null },
  routeDetail: null,
  search: { query: '', result: null },
  edit: null,
  mode: 'VIEW',
  draft: [],
  preview: null,
  importFlow: { step: 'IDLE' },
  pendingBackup: null,
  templates: null,
  pendingCopy: null,
  lastCopy: null,
  notice: null,
  error: null,
  busy: false,
};

/** Map-scoped data of one open map. Cleared when the active map goes away or the project changes. */
const EMPTY_MAP_DATA: Partial<WorldMapUiState> = {
  places: [],
  routes: [],
  terrainRegions: [],
  selection: { kind: 'NONE', id: null },
  routeDetail: null,
  search: { query: '', result: null },
  edit: null,
  mode: 'VIEW',
  draft: [],
  preview: null,
  importFlow: { step: 'IDLE' },
  pendingCopy: null,
  lastCopy: null,
};

/** Everything that belongs to ONE project. Cleared whenever the project identity changes or is lost. */
const EMPTY_PROJECT_SCOPE: Partial<WorldMapUiState> = {
  ...EMPTY_MAP_DATA,
  pendingBackup: null,
  readOnly: false,
  maps: [],
  mapsLoaded: false,
  activeMapId: null,
  transport: null,
  limits: null,
  notice: null,
};

/**
 * CR-08 L3: unresolved backups outlive the page. A store lives only while the World Map page is mounted, so
 * the backup an overwrite just produced is also held here, keyed by the PROJECT it belongs to. A new store
 * restores it for the same project only; it is removed when the backup is saved (SAVED) or explicitly
 * discarded. Memory only: nothing is persisted, so quitting the application still ends it.
 */
const retainedBackups = new Map<string, PendingBackup>();

/** Test hook: forget every retained backup (module state would otherwise leak between tests). */
export function clearRetainedBackups(): void {
  retainedBackups.clear();
}

type Listener = () => void;

export class WorldMapStore {
  private state: WorldMapUiState = INITIAL_UI_STATE;
  private readonly listeners = new Set<Listener>();
  private readonly api: WorldMapApi;
  /**
   * Bumped every time the project scope is invalidated (project identity change or loss).
   * Every asynchronous operation captures it before its first await and drops its result when it
   * changed, so a late reply of a former project can never repopulate the store.
   */
  private scopeEpoch = 0;
  /** Generation of the latest init(): an older init never applies its result after a newer one began. */
  private initToken = 0;

  constructor(api: WorldMapApi) {
    this.api = api;
  }

  // ---- external-store protocol (React useSyncExternalStore) -----------------------

  getState = (): WorldMapUiState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private patch(partial: Partial<WorldMapUiState>): void {
    this.state = { ...this.state, ...partial };
    for (const l of this.listeners) l();
  }

  // ---- plumbing ----------------------------------------------------------------------

  /** Run an async operation with busy/error handling. Returns undefined on failure. */
  private async run<T>(operation: () => Promise<T>): Promise<T | undefined> {
    const epoch = this.scopeEpoch;
    this.patch({ busy: true, error: null });
    try {
      const value = await operation();
      this.patch({ busy: false });
      return value;
    } catch (error) {
      // an error of a former project must not be shown as an error of the current one
      this.patch({
        busy: false,
        ...(epoch === this.scopeEpoch ? { error: describeIpcError(error) } : {}),
      });
      return undefined;
    }
  }

  private stale(epoch: number): boolean {
    return epoch !== this.scopeEpoch;
  }

  /** Invalidate every in-flight operation and clear everything that belongs to the old project. */
  private resetProjectScope(extra: Partial<WorldMapUiState> = {}): void {
    this.scopeEpoch++;
    this.patch({ ...EMPTY_PROJECT_SCOPE, ...extra });
  }

  private requireScope(): { projectId: string; worldMapId: string } | null {
    const { projectId, activeMapId } = this.state;
    if (projectId === null || activeMapId === null) return null;
    return { projectId, worldMapId: activeMapId };
  }

  /**
   * The World Map page is going away: release the open map's edit session and stop
   * notifying listeners. Safe to call more than once.
   */
  dispose = async (): Promise<void> => {
    this.listeners.clear();
    const { projectId, activeMapId } = this.state;
    if (projectId !== null && activeMapId !== null) {
      await this.releaseMapSession(projectId, activeMapId);
    }
  };

  dismissError = (): void => this.patch({ error: null });
  dismissNotice = (): void => this.patch({ notice: null });

  // ---- project + maps ------------------------------------------------------------------

  /**
   * Detect the open project; load its maps.
   *
   * Isolation rules (P1): the project identity comes from the main process only. A different or
   * lost project clears ALL previous project/map-scoped state first; an unreadable context or map
   * list is never read as "the project has no maps"; results of an older call or of a former project
   * are dropped; the same project with the same active map keeps its local drafts.
   */
  init = async (): Promise<void> => {
    const token = ++this.initToken;
    const live = (): boolean => token === this.initToken;
    this.patch({ phase: 'LOADING', error: null });
    let context: Awaited<ReturnType<WorldMapApi['getCurrentProjectContext']>>;
    try {
      context = await this.api.getCurrentProjectContext();
    } catch (error) {
      if (!live()) return;
      // Neither the open project nor its maps are known: fail closed, show nothing of the old state.
      this.resetProjectScope({
        projectId: null,
        phase: 'NO_PROJECT',
        error: describeIpcError(error),
      });
      return;
    }
    if (!live()) return;
    if (context === null) {
      this.resetProjectScope({ projectId: null });
      try {
        const recent = await this.api.listRecentProjects({ limit: 20 });
        if (!live()) return;
        this.patch({ phase: 'NO_PROJECT', recentProjects: recent.projects });
      } catch (error) {
        if (!live()) return;
        this.patch({ phase: 'NO_PROJECT', error: describeIpcError(error) });
      }
      return;
    }
    if (this.state.projectId !== context.projectId) {
      this.resetProjectScope({ projectId: context.projectId });
    }
    this.patch({ projectId: context.projectId, readOnly: context.readOnly });
    this.restoreRetainedBackup(context.projectId);
    const epoch = this.scopeEpoch;
    try {
      await this.loadMaps(epoch);
      await this.loadTransport(epoch);
      await this.loadLimits(epoch);
      if (!live() || this.stale(epoch)) return;
      this.patch({ phase: 'READY' });
    } catch (error) {
      if (!live() || this.stale(epoch)) return;
      // The project is confirmed; its map list may not be (mapsLoaded stays false for a new project).
      this.patch({ phase: 'READY', error: describeIpcError(error) });
    }
  };

  /** Open a project from the recent list, then initialise. */
  openRecentProject = async (entry: RecentProjectEntryResponse): Promise<void> => {
    const opened = await this.run(() =>
      this.api.openProject({ projectId: entry.projectId, projectRoot: entry.projectPath }),
    );
    if (opened !== undefined) await this.init();
  };

  private async loadMaps(epoch: number = this.scopeEpoch): Promise<void> {
    const { projectId } = this.state;
    if (projectId === null) return;
    const list = await this.api.listWorldMaps({ projectId });
    if (this.stale(epoch)) return;
    const stillActive = list.records.some((m) => m.id === this.state.activeMapId);
    this.patch({
      maps: list.records,
      mapsLoaded: true,
      activeMapId: stillActive ? this.state.activeMapId : null,
      // the active map is gone: nothing of its data may stay on screen
      ...(stillActive ? {} : EMPTY_MAP_DATA),
    });
    if (!stillActive && list.records.length > 0) {
      await this.selectMapInternal((list.records[0] as WorldMap).id, epoch);
    } else if (stillActive) {
      await this.refreshMapData({}, epoch);
    }
  }

  private async loadTransport(epoch: number = this.scopeEpoch): Promise<void> {
    const { projectId } = this.state;
    if (projectId === null) return;
    const transport = await this.api.getWorldMapTransportTable({ projectId });
    if (!this.stale(epoch)) this.patch({ transport });
  }

  private async loadLimits(epoch: number = this.scopeEpoch): Promise<void> {
    const { projectId } = this.state;
    if (projectId === null) return;
    const limits = await this.api.getWorldMapLimits({ projectId });
    if (!this.stale(epoch)) this.patch({ limits });
  }

  /**
   * Release the main-process edit session (undo history) of a map the user is leaving.
   * Best effort: edits are already persisted, and the main process drops every session
   * when the Project session ends anyway.
   */
  private async releaseMapSession(projectId: string, worldMapId: string): Promise<void> {
    try {
      await this.api.resetWorldMapEditSession({ projectId, worldMapId });
    } catch (error) {
      // Not fatal (the session is bounded and dropped with the Project session) — but never silent.
      this.patch({
        notice: `Could not release the previous map's undo history (${describeIpcError(error).code}); it is dropped when the project closes.`,
      });
    }
  }

  private async selectMapInternal(
    worldMapId: string,
    epoch: number = this.scopeEpoch,
  ): Promise<void> {
    const { projectId, activeMapId: previous } = this.state;
    if (projectId !== null && previous !== null && previous !== worldMapId) {
      await this.releaseMapSession(projectId, previous);
      if (this.stale(epoch)) return;
    }
    this.patch({
      activeMapId: worldMapId,
      selection: { kind: 'NONE', id: null },
      routeDetail: null,
      mode: 'VIEW',
      draft: [],
      preview: null,
      importFlow: { step: 'IDLE' },
      search: { query: '', result: null },
    });
    await this.refreshMapData({}, epoch);
    const scope = this.requireScope();
    if (scope === null || this.stale(epoch)) return;
    const edit = await this.api.getWorldMapEditState(scope);
    if (!this.stale(epoch) && this.state.activeMapId === scope.worldMapId) this.patch({ edit });
  }

  selectMap = async (worldMapId: string): Promise<void> => {
    const epoch = this.scopeEpoch;
    await this.run(() => this.selectMapInternal(worldMapId, epoch));
  };

  createMap = async (name: string): Promise<void> => {
    const { projectId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    const created = await this.run(() =>
      this.api.createWorldMap({
        projectId,
        name,
        extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
      }),
    );
    if (created !== undefined && !this.stale(epoch)) {
      await this.run(async () => {
        await this.loadMaps(epoch);
        await this.selectMapInternal(created.id, epoch);
      });
      if (!this.stale(epoch)) this.patch({ notice: `Created map "${created.name}"` });
    }
  };

  /** Re-read places, routes and terrain regions of the active map (truth lives in the main process). */
  private async refreshMapData(
    options: { readonly terrain?: boolean } = {},
    epoch: number = this.scopeEpoch,
  ): Promise<void> {
    const scope = this.requireScope();
    if (scope === null) return;
    // a reply is only applied while it still belongs to the project AND the map it was asked for
    const current = (): boolean =>
      !this.stale(epoch) &&
      this.state.projectId === scope.projectId &&
      this.state.activeMapId === scope.worldMapId;
    // Terrain regions are read-only in this UI: re-read them only when something may have
    // changed them (map load, import, an explicit refresh, a terrain/settings edit).
    const withTerrain = options.terrain ?? true;
    const [places, routes, regions] = await Promise.all([
      this.api.listWorldMapPlaces(scope),
      this.api.listWorldMapRoutes(scope),
      withTerrain ? this.api.listWorldMapTerrainRegions(scope) : Promise.resolve(null),
    ]);
    if (!current()) return;
    const selection = this.state.selection;
    const placeGone =
      selection.kind === 'PLACE' && !places.records.some((p) => p.id === selection.id);
    const routeGone =
      selection.kind === 'ROUTE' && !routes.records.some((r) => r.route.id === selection.id);
    this.patch({
      places: places.records,
      routes: routes.records,
      terrainRegions: regions === null ? this.state.terrainRegions : regions.records,
      selection: placeGone || routeGone ? { kind: 'NONE', id: null } : selection,
      routeDetail: routeGone ? null : this.state.routeDetail,
    });
    if (this.state.selection.kind === 'ROUTE' && this.state.selection.id !== null) {
      const routeId = this.state.selection.id;
      const routeDetail = await this.api.getWorldMapRoute({ projectId: scope.projectId, routeId });
      if (current()) this.patch({ routeDetail });
    }
  }

  refresh = async (): Promise<void> => {
    const epoch = this.scopeEpoch;
    await this.run(() => this.refreshMapData({}, epoch));
  };

  // ---- selection / mode / search ---------------------------------------------------------

  selectPlace = (placeId: string | null): void => {
    this.patch({
      selection: placeId === null ? { kind: 'NONE', id: null } : { kind: 'PLACE', id: placeId },
      routeDetail: null,
    });
  };

  selectRoute = async (routeId: string | null): Promise<void> => {
    const { projectId } = this.state;
    if (routeId === null || projectId === null) {
      this.patch({ selection: { kind: 'NONE', id: null }, routeDetail: null });
      return;
    }
    const epoch = this.scopeEpoch;
    this.patch({ selection: { kind: 'ROUTE', id: routeId } });
    const detail = await this.run(() => this.api.getWorldMapRoute({ projectId, routeId }));
    if (detail !== undefined && !this.stale(epoch)) this.patch({ routeDetail: detail });
  };

  setMode = (mode: EditorMode): void => {
    this.patch({ mode, draft: mode === 'DRAW_ROUTE' ? this.state.draft : [], preview: null });
  };

  search = async (query: string): Promise<void> => {
    const { projectId, activeMapId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    this.patch({ search: { query, result: this.state.search.result } });
    if (query.trim().length === 0) {
      this.patch({ search: { query, result: null } });
      return;
    }
    const result = await this.run(() =>
      this.api.searchWorldMapPlaces({
        projectId,
        ...(activeMapId !== null ? { worldMapId: activeMapId } : {}),
        query,
        limit: 25,
      }),
    );
    if (result !== undefined && !this.stale(epoch)) this.patch({ search: { query, result } });
  };

  // ---- edits (each commit = one undoable step) ---------------------------------------------

  /** Commit an edit through the main-process edit session, then re-read the truth. */
  applyEdit = async (edit: MapEditRequest): Promise<boolean> => {
    const scope = this.requireScope();
    if (scope === null) return false;
    const epoch = this.scopeEpoch;
    const applied = await this.run(() => this.api.applyWorldMapEdit({ ...scope, edit }));
    if (applied === undefined) {
      // A failed commit recorded nothing; show the real session status (FAILED).
      const state = await this.safeEditState(scope);
      if (state !== null && !this.stale(epoch)) this.patch({ edit: state });
      return false;
    }
    if (this.stale(epoch)) return false;
    this.patch({ edit: applied.state });
    const created = applied.result.entityKind === 'ROUTE' && applied.result.kind === 'ROUTE_CREATE';
    if (created && applied.result.entityId !== null) {
      this.patch({ selection: { kind: 'ROUTE', id: applied.result.entityId } });
    }
    const touchesTerrain =
      edit.kind === 'TERRAIN_PASSABILITY_SET' || edit.kind === 'MAP_SETTINGS_UPDATE';
    await this.run(() => this.refreshMapData({ terrain: touchesTerrain }, epoch));
    return true;
  };

  private async safeEditState(scope: {
    projectId: string;
    worldMapId: string;
  }): Promise<MapEditSessionState | null> {
    try {
      return await this.api.getWorldMapEditState(scope);
    } catch {
      return null;
    }
  }

  undo = async (): Promise<void> => {
    const scope = this.requireScope();
    if (scope === null) return;
    const epoch = this.scopeEpoch;
    const step = await this.run(() => this.api.undoWorldMapEdit(scope));
    if (step === undefined || this.stale(epoch)) return;
    this.patch({ edit: step.state, preview: null });
    await this.run(() => this.refreshMapData({}, epoch));
  };

  redo = async (): Promise<void> => {
    const scope = this.requireScope();
    if (scope === null) return;
    const epoch = this.scopeEpoch;
    const step = await this.run(() => this.api.redoWorldMapEdit(scope));
    if (step === undefined || this.stale(epoch)) return;
    this.patch({ edit: step.state, preview: null });
    await this.run(() => this.refreshMapData({}, epoch));
  };

  // ---- map clicks, drafts, drag previews -----------------------------------------------------

  /** A click on the map surface, in WORLD coordinates. Behaviour depends on the mode. */
  mapClick = async (worldPosition: SpatialPosition): Promise<void> => {
    const position = roundPosition(worldPosition);
    switch (this.state.mode) {
      case 'ADD_PLACE': {
        const n = this.state.places.length + 1;
        await this.applyEdit({ kind: 'PLACE_CREATE', place: { name: `New place ${n}`, position } });
        break;
      }
      case 'DRAW_ROUTE':
        this.patch({ draft: [...this.state.draft, position] });
        break;
      case 'ADD_WAYPOINT': {
        const sel = this.state.selection;
        if (sel.kind === 'ROUTE' && sel.id !== null) {
          await this.applyEdit({ kind: 'WAYPOINT_ADD', routeId: sel.id, waypoint: { position } });
        }
        break;
      }
      case 'VIEW':
        break;
    }
  };

  /** Drop the route being drawn (memory only; nothing was persisted). */
  cancelDraft = (): void => this.patch({ draft: [] });

  /** Persist the drawn route as a HAND_DRAWN route (needs >= 2 points). */
  finishDraftRoute = async (name: string, transportMode: TransportMode): Promise<boolean> => {
    const draft = this.state.draft;
    if (draft.length < 2) {
      this.patch({
        error: { code: 'UI_DRAFT_TOO_SHORT', message: 'A route needs at least two points' },
      });
      return false;
    }
    const ok = await this.applyEdit({
      kind: 'ROUTE_CREATE_HAND_DRAWN',
      route: { name, transportMode, waypoints: draft.map((position) => ({ position })) },
    });
    if (ok) this.patch({ draft: [], mode: 'VIEW' });
    return ok;
  };

  /** Begin / update a drag: MEMORY ONLY, no IPC. */
  previewPlaceMove = (placeId: string, worldPosition: SpatialPosition): void => {
    this.patch({ preview: { placeId, position: roundPosition(worldPosition) } });
  };

  cancelPreview = (): void => this.patch({ preview: null });

  /** Pointer released: persist the previewed position as ONE edit. */
  commitPlaceMove = async (): Promise<boolean> => {
    const preview = this.state.preview;
    if (preview === null) return false;
    const ok = await this.applyEdit({
      kind: 'PLACE_UPDATE',
      placeId: preview.placeId,
      patch: { position: preview.position },
    });
    this.patch({ preview: null });
    return ok;
  };

  // ---- place / route / waypoint operations -------------------------------------------------------

  renamePlace = (placeId: string, name: string): Promise<boolean> =>
    this.applyEdit({ kind: 'PLACE_UPDATE', placeId, patch: { name } });

  deletePlace = (placeId: string): Promise<boolean> =>
    this.applyEdit({ kind: 'PLACE_DELETE', placeId });

  renameRoute = (routeId: string, name: string): Promise<boolean> =>
    this.applyEdit({ kind: 'ROUTE_UPDATE', routeId, patch: { name } });

  setRouteTransport = (routeId: string, transportMode: TransportMode): Promise<boolean> =>
    this.applyEdit({ kind: 'ROUTE_UPDATE', routeId, patch: { transportMode } });

  deleteRoute = (routeId: string): Promise<boolean> =>
    this.applyEdit({ kind: 'ROUTE_DELETE', routeId });

  replanRoute = (routeId: string): Promise<boolean> =>
    this.applyEdit({ kind: 'ROUTE_REPLAN', routeId });

  convertRouteToHandDrawn = (routeId: string): Promise<boolean> =>
    this.applyEdit({ kind: 'ROUTE_CONVERT_TO_HAND_DRAWN', routeId });

  removeWaypoint = (waypointId: string): Promise<boolean> =>
    this.applyEdit({ kind: 'WAYPOINT_REMOVE', waypointId });

  /** Move a waypoint one step earlier (-1) or later (+1) in the route order. */
  moveWaypoint = async (routeId: string, waypointId: string, delta: -1 | 1): Promise<boolean> => {
    const detail = this.state.routeDetail;
    if (detail === null || detail.route.route.id !== routeId) return false;
    const ids = detail.route.waypoints.map((w) => w.id);
    const from = ids.indexOf(waypointId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return false;
    const reordered = [...ids];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved as string);
    return this.applyEdit({ kind: 'WAYPOINT_REORDER', routeId, orderedWaypointIds: reordered });
  };

  /** Plan an AUTO route (passability honoured by the main process). */
  planAutoRoute = (args: {
    readonly name: string;
    readonly transportMode: TransportMode;
    readonly from: SpatialPosition | { readonly placeId: string };
    readonly to: SpatialPosition | { readonly placeId: string };
  }): Promise<boolean> => {
    const end = (
      e: SpatialPosition | { placeId: string },
      pos: 'from' | 'to',
    ): Record<string, unknown> =>
      'placeId' in e ? { [pos === 'from' ? 'fromPlaceId' : 'toPlaceId']: e.placeId } : { [pos]: e };
    return this.applyEdit({
      kind: 'ROUTE_PLAN_AUTO',
      route: {
        name: args.name,
        transportMode: args.transportMode,
        ...end(args.from, 'from'),
        ...end(args.to, 'to'),
      },
    });
  };

  // ---- transport profile ----------------------------------------------------------------------

  setTransportSpeed = async (mode: TransportMode, metersPerSecond: number): Promise<void> => {
    const { projectId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    const saved = await this.run(() =>
      this.api.setWorldMapTransportSpeed({
        projectId,
        transportMode: mode,
        speedMetersPerSecond: metersPerSecond,
      }),
    );
    if (saved !== undefined && !this.stale(epoch))
      await this.run(async () => {
        await this.loadTransport(epoch);
        await this.refreshMapData({}, epoch);
      });
  };

  resetTransportSpeed = async (mode: TransportMode): Promise<void> => {
    const { projectId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    const done = await this.run(() =>
      this.api.resetWorldMapTransportSpeed({ projectId, transportMode: mode }),
    );
    if (done !== undefined && !this.stale(epoch))
      await this.run(async () => {
        await this.loadTransport(epoch);
        await this.refreshMapData({}, epoch);
      });
  };

  // ---- export / import -----------------------------------------------------------------------------

  /** Ask the main process for the package JSON. The view turns it into a download. */
  exportActiveMap = async (
    options: { readonly includeAssetBytes?: boolean } = {},
  ): Promise<WorldMapExportFile | null> => {
    const scope = this.requireScope();
    if (scope === null) return null;
    const epoch = this.scopeEpoch;
    const file = await this.run(() =>
      this.api.exportWorldMap(
        options.includeAssetBytes === true ? { ...scope, includeAssetBytes: true } : scope,
      ),
    );
    if (file === undefined || this.stale(epoch)) return null;
    // CR-04 B14: never call a package self-contained when its asset bytes are not in it
    const state =
      file.assetDependencyCount === 0
        ? 'it has no asset dependencies'
        : file.selfContained
          ? `self-contained: ${file.assetBytesIncludedCount} asset file(s) included`
          : `NOT self-contained: ${file.assetDependencyCount} asset(s) are identified by SHA-256 but their bytes are not included`;
    this.patch({
      notice: `Exported ${file.fileNameHint} (package ${file.schemaVersion}; ${state})`,
    });
    return file;
  };

  /**
   * The user picked a package file. The size is checked against the main process's limit
   * BEFORE the file is read, so an oversize file never enters Renderer memory.
   */
  stageImportFile = async (file: PickedFile): Promise<void> => {
    const limits = this.state.limits;
    if (limits === null) {
      this.patch({
        error: { code: 'UI_LIMITS_UNKNOWN', message: 'The import size limit is not loaded yet' },
      });
      return;
    }
    if (file.size > limits.maxPackageBytes) {
      this.patch({
        error: {
          code: 'UI_FILE_TOO_LARGE',
          message: `"${file.name}" is ${formatBytes(file.size)}; the import limit is ${formatBytes(limits.maxPackageBytes)}`,
        },
      });
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      this.patch({ error: describeIpcError(error) });
      return;
    }
    await this.stageImport(text);
  };

  /** Stage a package (JSON TEXT). Nothing is imported yet. */
  stageImport = async (packageJson: string): Promise<void> => {
    const { projectId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    const plan = await this.run(() => this.api.stageWorldMapImport({ projectId, packageJson }));
    if (plan !== undefined && !this.stale(epoch))
      this.patch({ importFlow: { step: 'PLAN', plan } });
  };

  /** Step 1 of an overwrite: ask what would be replaced and get the single-use token. */
  requestOverwrite = async (workLink?: MapImportWorkLinkResolution): Promise<void> => {
    const { projectId, importFlow, pendingBackup } = this.state;
    if (projectId === null || importFlow.step !== 'PLAN') return;
    // CR-08 L3: a second overwrite would replace the only copy of the first one's previous content
    if (pendingBackup !== null && pendingBackup.status !== 'SAVED') {
      this.patch({
        error: {
          code: 'UI_BACKUP_PENDING',
          message:
            'The backup of the previous overwrite has not been saved. Save it (or discard it) before overwriting another map.',
        },
      });
      return;
    }
    const epoch = this.scopeEpoch;
    const confirmation = await this.run(() =>
      this.api.confirmWorldMapOverwrite({ projectId, stagingId: importFlow.plan.stagingId }),
    );
    if (confirmation !== undefined && !this.stale(epoch)) {
      this.patch({
        importFlow: {
          step: 'CONFIRM_OVERWRITE',
          plan: importFlow.plan,
          confirmation,
          ...(workLink !== undefined ? { workLink } : {}),
        },
      });
    }
  };

  /** Step 2 of an overwrite: the user confirmed in the dialog. */
  confirmOverwrite = async (): Promise<void> => {
    const flow = this.state.importFlow;
    if (flow.step !== 'CONFIRM_OVERWRITE') return;
    await this.commitImportDecision({
      action: 'OVERWRITE',
      confirmToken: flow.confirmation.confirmToken,
      ...(flow.workLink !== undefined ? { workLink: flow.workLink } : {}),
    });
  };

  /** Go back from the overwrite confirmation to the plan (the token is simply not used). */
  backToPlan = (): void => {
    const flow = this.state.importFlow;
    if (flow.step === 'CONFIRM_OVERWRITE')
      this.patch({ importFlow: { step: 'PLAN', plan: flow.plan } });
  };

  commitImportDecision = async (decision: MapImportDecision): Promise<void> => {
    const { projectId, importFlow } = this.state;
    if (
      projectId === null ||
      (importFlow.step !== 'PLAN' && importFlow.step !== 'CONFIRM_OVERWRITE')
    ) {
      return;
    }
    const epoch = this.scopeEpoch;
    const result = await this.run(() =>
      this.api.commitWorldMapImport({
        projectId,
        stagingId: importFlow.plan.stagingId,
        decision,
      }),
    );
    if (result === undefined) return;
    // CR-08 L3: the overwrite has committed; the replaced content exists ONLY in this result. Keep it
    // (independently of the result dialog and of this page) until it is saved as a file or explicitly
    // discarded. It is recorded for the project the commit was made for, even if the page was left or the
    // project changed while the commit ran.
    let pending: PendingBackup | null = null;
    if (result.replacedBackup !== null) {
      const backup = result.replacedBackup;
      // a 1.1.0 package carries both sections (always, possibly empty); a 1.0.0 one has neither
      const content = backup.content as unknown as {
        spatialObjects?: readonly unknown[];
        terrainVersions?: readonly unknown[];
      };
      pending = {
        mapName: result.mapName ?? '',
        packageJson: JSON.stringify(backup),
        spatialObjects: content.spatialObjects?.length ?? 0,
        terrainVersions: content.terrainVersions?.length ?? 0,
        status: 'UNSAVED',
        fileName: null,
        message: null,
      };
      retainedBackups.set(projectId, pending);
    }
    if (this.stale(epoch)) return;
    if (pending !== null) this.patch({ pendingBackup: pending });
    await this.run(async () => {
      await this.loadMaps(epoch);
      if (result.worldMapId !== null) await this.selectMapInternal(result.worldMapId, epoch);
    });
    if (this.stale(epoch)) return;
    // set AFTER the reload: selecting a map resets the import flow to IDLE
    this.patch({ importFlow: { step: 'DONE', result } });
  };

  /** Cancel at any step: discards the staging in the main process. */
  cancelImport = async (): Promise<void> => {
    const { projectId, importFlow } = this.state;
    if (
      projectId !== null &&
      (importFlow.step === 'PLAN' || importFlow.step === 'CONFIRM_OVERWRITE')
    ) {
      await this.run(() =>
        this.api.cancelWorldMapImport({ projectId, stagingId: importFlow.plan.stagingId }),
      );
    }
    this.patch({ importFlow: { step: 'IDLE' } });
  };

  dismissImportResult = (): void => this.patch({ importFlow: { step: 'IDLE' } });

  /**
   * CR-08 L3: save the backup of the overwritten map as a file. Main shows the native save dialog and
   * reports SAVED only after the file was written and read back. Cancelling or a failure keeps the
   * backup here (status CANCELLED / FAILED) so it can be saved again; nothing claims a file exists.
   */
  saveBackup = async (): Promise<void> => {
    const { projectId, pendingBackup } = this.state;
    if (
      projectId === null ||
      pendingBackup === null ||
      pendingBackup.status === 'SAVING' ||
      pendingBackup.status === 'SAVED'
    )
      return;
    const epoch = this.scopeEpoch;
    this.recordBackup(projectId, epoch, { ...pendingBackup, status: 'SAVING', message: null });
    try {
      const outcome = await this.api.saveWorldMapBackup({
        projectId,
        packageJson: pendingBackup.packageJson,
      });
      if (outcome.status === 'SAVED') {
        this.recordBackup(projectId, epoch, {
          ...pendingBackup,
          status: 'SAVED',
          fileName: outcome.fileName,
          message: null,
        });
        if (!this.stale(epoch)) this.patch({ notice: `Backup saved as ${outcome.fileName}` });
      } else {
        this.recordBackup(projectId, epoch, {
          ...pendingBackup,
          status: 'CANCELLED',
          message: 'Saving was cancelled. The backup has NOT been saved.',
        });
      }
    } catch (error) {
      this.recordBackup(projectId, epoch, {
        ...pendingBackup,
        status: 'FAILED',
        message: `${describeIpcError(error).message} The backup has NOT been saved.`,
      });
    }
  };

  /** Explicit only: drops the backup (after it was saved, or when the user chooses to lose it). */
  discardBackup = (): void => {
    const { projectId } = this.state;
    if (projectId !== null) retainedBackups.delete(projectId);
    this.patch({ pendingBackup: null });
  };

  /**
   * Record a new state of the backup of `projectId`: retained while it still needs action, released once it
   * is SAVED (or dropped); shown only if the project scope did not change in the meantime.
   */
  private recordBackup(projectId: string, epoch: number, next: PendingBackup | null): void {
    if (next === null || next.status === 'SAVED') retainedBackups.delete(projectId);
    else retainedBackups.set(projectId, next);
    if (!this.stale(epoch)) this.patch({ pendingBackup: next });
  }

  /**
   * A new store (the page was mounted again) gets back the unresolved backup of ITS project, never another
   * project's. A save that was running when the page was left is shown as unsaved: the safe reading, since
   * the outcome was never seen.
   */
  private restoreRetainedBackup(projectId: string): void {
    const kept = retainedBackups.get(projectId);
    if (kept === undefined || this.state.pendingBackup !== null) return;
    this.patch({
      pendingBackup:
        kept.status === 'SAVING' ? { ...kept, status: 'UNSAVED', message: null } : kept,
    });
  }

  // ---- explicit Global location copy ----------------------------------------------------------------

  loadTemplates = async (): Promise<void> => {
    const templates = await this.run(() => this.api.listGlobalSceneTemplates({}));
    if (templates !== undefined) this.patch({ templates });
  };

  /** Step 1: the user asked to copy a Place's Location to Global. Nothing is copied yet. */
  askCopyPlaceToGlobal = (placeId: string): void => {
    const place = this.state.places.find((p) => p.id === placeId);
    if (place === undefined) return;
    this.patch({ pendingCopy: { kind: 'TO_GLOBAL', placeId, placeName: place.name } });
  };

  /** Step 1: the user asked to copy a Global template onto the map. Nothing is copied yet. */
  askCopyTemplateToMap = (
    templateId: string,
    target: Extract<PendingCopy, { kind: 'FROM_GLOBAL' }>['target'],
  ): void => {
    const template = this.state.templates?.find((t) => t.id === templateId);
    if (template === undefined) return;
    this.patch({
      pendingCopy: { kind: 'FROM_GLOBAL', templateId, templateName: template.name, target },
    });
  };

  cancelCopy = (): void => this.patch({ pendingCopy: null });

  /** Step 2: the user confirmed in the dialog — now (and only now) the one-time copy runs. */
  confirmCopy = async (): Promise<void> => {
    const pending = this.state.pendingCopy;
    if (pending === null) return;
    this.patch({ pendingCopy: null });
    if (pending.kind === 'TO_GLOBAL') await this.copyPlaceToGlobal(pending.placeId);
    else await this.copyTemplateToMap(pending.templateId, pending.target);
  };

  /** One-time copy of the Place's Location to the Global database (runs only via confirmCopy). */
  private copyPlaceToGlobal = async (placeId: string, name?: string): Promise<void> => {
    const { projectId } = this.state;
    if (projectId === null) return;
    const epoch = this.scopeEpoch;
    const result = await this.run(() =>
      this.api.copyWorldMapPlaceToGlobal({
        projectId,
        placeId,
        ...(name !== undefined && name.trim().length > 0 ? { name: name.trim() } : {}),
      }),
    );
    if (result !== undefined && !this.stale(epoch)) {
      this.patch({
        lastCopy: result,
        notice: 'Copied to the Global database (one-time copy, no sync)',
      });
    }
  };

  /** One-time copy of a Global scene template onto the map (runs only via confirmCopy). */
  private copyTemplateToMap = async (
    templateId: string,
    target:
      | { readonly kind: 'NEW_PLACE'; readonly name?: string; readonly position?: SpatialPosition }
      | {
          readonly kind: 'EXISTING_PLACE';
          readonly placeId: string;
        },
  ): Promise<void> => {
    const scope = this.requireScope();
    if (scope === null) return;
    const epoch = this.scopeEpoch;
    const result = await this.run(() =>
      this.api.copyGlobalTemplateToWorldMapPlace({ ...scope, templateId, target }),
    );
    if (result !== undefined && !this.stale(epoch)) {
      // template reference assets the Project does not have linked are not carried: say so
      const unresolved = result.unresolvedReferenceAssetCount ?? 0;
      this.patch({
        lastCopy: result,
        notice:
          'Copied onto the map (one-time copy, no sync)' +
          (unresolved > 0
            ? `; ${unresolved} template reference asset(s) are not linked in this project and were not carried`
            : ''),
      });
      await this.run(() => this.refreshMapData({}, epoch));
    }
  };
}

/** The action surface the views need (lets view tests pass fakes). */
export type WorldMapActions = Pick<
  WorldMapStore,
  | 'init'
  | 'openRecentProject'
  | 'selectMap'
  | 'createMap'
  | 'selectPlace'
  | 'selectRoute'
  | 'setMode'
  | 'search'
  | 'undo'
  | 'redo'
  | 'mapClick'
  | 'cancelDraft'
  | 'finishDraftRoute'
  | 'previewPlaceMove'
  | 'cancelPreview'
  | 'commitPlaceMove'
  | 'renamePlace'
  | 'deletePlace'
  | 'renameRoute'
  | 'setRouteTransport'
  | 'deleteRoute'
  | 'replanRoute'
  | 'convertRouteToHandDrawn'
  | 'removeWaypoint'
  | 'moveWaypoint'
  | 'planAutoRoute'
  | 'setTransportSpeed'
  | 'resetTransportSpeed'
  | 'exportActiveMap'
  | 'stageImport'
  | 'stageImportFile'
  | 'requestOverwrite'
  | 'confirmOverwrite'
  | 'backToPlan'
  | 'commitImportDecision'
  | 'cancelImport'
  | 'dismissImportResult'
  | 'saveBackup'
  | 'discardBackup'
  | 'loadTemplates'
  | 'askCopyPlaceToGlobal'
  | 'askCopyTemplateToMap'
  | 'confirmCopy'
  | 'cancelCopy'
  | 'dismissError'
  | 'dismissNotice'
>;

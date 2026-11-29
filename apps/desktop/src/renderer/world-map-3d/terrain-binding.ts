import {
  decodeIpcError,
  type WorldMapTerrainGetRequest,
  type WorldMapTerrainGetResponse,
  type AssetVersionBytesReadRequest,
  type AssetVersionBytesReadResponse,
} from '@hairuibo/ipc-contracts';
import type {
  WorldMapRendererLoad,
  TerrainPlacement,
  TerrainVersionHistoricalView,
  TerrainViewMode,
} from '@hairuibo/shared-types';
import type { WorldMapRenderer } from './types';
import { decodePngHeightSamples, PNG_HEIGHT_LIMITS } from './png-height-decoder';
import { recipeHeightGrid } from './production-recipe';
import type { TerrainPlacementDisplayInput } from './terrain-placement-display-adapter';
export interface TerrainBindingApi {
  getCurrentProjectContext(): Promise<{
    readonly projectId: string;
    readonly sessionId: string;
  } | null>;
  loadWorldMapRendererView(r: {
    projectId: string;
    worldMapId: string;
  }): Promise<WorldMapRendererLoad>;
  getWorldMapTerrain(r: WorldMapTerrainGetRequest): Promise<WorldMapTerrainGetResponse>;
  readAssetVersionBytes(r: AssetVersionBytesReadRequest): Promise<AssetVersionBytesReadResponse>;
}
export interface TerrainBindingSelection {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly viewMode: TerrainViewMode;
  readonly terrainVersionId?: string;
  readonly displayOrigin: TerrainPlacementDisplayInput['displayOrigin'];
}
export interface TerrainBindingDisplay extends TerrainBindingSelection {
  readonly terrainVersionId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sha256: string;
  readonly recipeId: string;
  readonly placement: TerrainPlacement;
}
export interface TerrainBindingState {
  readonly state: 'idle' | 'loading' | 'ready' | 'failed' | 'cancelled' | 'disposed';
  readonly requested: TerrainBindingSelection | null;
  readonly displayed: TerrainBindingDisplay | null;
  readonly stale: boolean;
  readonly error: { readonly code: string; readonly message: string } | null;
}
class BindingError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function requireState(ok: boolean, code: string): asserts ok {
  if (!ok) throw new BindingError(code);
}
function aborted(): never {
  throw new BindingError('BINDING_CANCELLED');
}
/** Settle on invalidation even if an IPC promise never settles; consume its late rejection. */
function controlled<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = (): void => {
      signal.removeEventListener('abort', cancel);
      reject(new BindingError('BINDING_CANCELLED'));
    };
    if (signal.aborted) {
      task.catch(() => {});
      cancel();
      return;
    }
    signal.addEventListener('abort', cancel, { once: true });
    task.then(
      (v) => {
        signal.removeEventListener('abort', cancel);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', cancel);
        reject(e);
      },
    );
  });
}
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new BindingError('BINDING_CANCELLED'));
      return;
    }
    const cancel = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      reject(new BindingError('BINDING_CANCELLED'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
export async function exactAssetBytes(
  api: TerrainBindingApi,
  request: AssetVersionBytesReadRequest,
  expected: { sha256: string; sizeBytes: number },
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  let reply: AssetVersionBytesReadResponse | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal.aborted) aborted();
    try {
      reply = await controlled(api.readAssetVersionBytes(request), signal);
      break;
    } catch (error) {
      if (decodeIpcError(error).code !== 'HAIRUIBO_ASSET_E_0091' || attempt === 2) throw error;
      await delay(attempt === 0 ? 75 : 150, signal);
    }
  }
  requireState(reply !== undefined, 'ASSET_BYTES_UNAVAILABLE');
  requireState(
    reply.assetId === request.assetId && reply.assetVersionId === request.assetVersionId,
    'SOURCE_RECORD_MISMATCH',
  );
  requireState(
    reply.bytes instanceof Uint8Array &&
      reply.sizeBytes === expected.sizeBytes &&
      reply.bytes.byteLength === expected.sizeBytes &&
      reply.hashSha256 === expected.sha256,
    'HISTORICAL_INTEGRITY_FAILED',
  );
  const bytes = new Uint8Array(reply.bytes).buffer;
  const digest = await controlled(crypto.subtle.digest('SHA-256', bytes), signal);
  requireState(
    Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('') ===
      expected.sha256,
    'HISTORICAL_INTEGRITY_FAILED',
  );
  if (signal.aborted) aborted();
  return bytes;
}
/** Owner calls cancel/clear BEFORE project close/switch and dispose on component unmount.
 * Existing session API is also rechecked after decoding. No database access or persistent cache. */
export class TerrainBindingController {
  private state: TerrainBindingState = {
    state: 'idle',
    requested: null,
    displayed: null,
    stale: false,
    error: null,
  };
  private request: AbortController | null = null;
  private disposed = false;
  constructor(
    private readonly api: TerrainBindingApi,
    private readonly renderer: Pick<
      WorldMapRenderer,
      'setTerrain' | 'unloadTerrain' | 'unloadModel' | 'cancelModelLoad'
    >,
  ) {}
  snapshot(): TerrainBindingState {
    return structuredClone(this.state);
  }
  select(input: TerrainBindingSelection): Promise<TerrainBindingState> {
    if (this.disposed) throw new Error('Terrain binding disposed');
    this.request?.abort();
    const prior = this.state.requested;
    if (prior && (prior.projectId !== input.projectId || prior.worldMapId !== input.worldMapId))
      this.clear();
    const request = new AbortController();
    this.request = request;
    const selection = structuredClone(input);
    this.state = {
      ...this.state,
      state: 'loading',
      requested: selection,
      stale: this.state.displayed !== null,
      error: null,
    };
    return this.run(selection, request);
  }
  cancel(): void {
    this.request?.abort();
    this.request = null;
    if (!this.disposed)
      this.state = { ...this.state, state: 'cancelled', stale: this.state.displayed !== null };
  }
  clear(): void {
    this.cancel();
    this.renderer.unloadTerrain();
    this.renderer.unloadModel();
    this.state = { state: 'idle', requested: null, displayed: null, stale: false, error: null };
  }
  dispose(): void {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
    this.state = { ...this.state, state: 'disposed' };
  }
  private async run(
    s: TerrainBindingSelection,
    request: AbortController,
  ): Promise<TerrainBindingState> {
    const signal = request.signal,
      check = (): void => {
        if (signal.aborted || this.request !== request || this.disposed) aborted();
      };
    const get = <T>(task: Promise<T>): Promise<T> => controlled(task, signal);
    try {
      requireState(
        ['CURRENT_LIVE', 'HISTORICAL_VERSION'].includes(s.viewMode),
        'VIEW_MODE_INVALID',
      );
      const context = await get(this.api.getCurrentProjectContext());
      check();
      requireState(context?.projectId === s.projectId, 'PROJECT_SESSION_MISMATCH');
      const map = await get(
        this.api.loadWorldMapRendererView({ projectId: s.projectId, worldMapId: s.worldMapId }),
      );
      check();
      requireState(
        map.worldMap.id === s.worldMapId &&
          map.worldMap.projectId === s.projectId &&
          map.terrain?.terrainId === s.terrainId,
        'MAP_TERRAIN_MISMATCH',
      );
      let live: WorldMapTerrainGetResponse | undefined;
      let version = s.terrainVersionId;
      if (s.viewMode === 'CURRENT_LIVE') {
        live = await get(
          this.api.getWorldMapTerrain({
            projectId: s.projectId,
            terrainId: s.terrainId,
            viewMode: 'CURRENT_LIVE',
          }),
        );
        check();
        version = live.currentVersion?.terrainVersionId;
      }
      requireState(typeof version === 'string' && version.length > 0, 'TERRAIN_VERSION_MISSING');
      const response = await get(
        this.api.getWorldMapTerrain({
          projectId: s.projectId,
          terrainId: s.terrainId,
          viewMode: 'HISTORICAL_VERSION',
          terrainVersionId: version,
        }),
      );
      check();
      const h = response.historicalView;
      requireState(h !== undefined, 'HISTORICAL_SNAPSHOT_MISSING');
      this.validateHistorical(h, s, version);
      requireState(h.samplingRecipe.status === 'RECORDED', 'SAMPLING_RECIPE_MISSING');
      const { recipe, recipeId } = h.samplingRecipe;
      requireState(recipe.source.sizeBytes <= PNG_HEIGHT_LIMITS.maxFileBytes, 'PNG_BUDGET');
      const bytes = await exactAssetBytes(
        this.api,
        {
          projectId: s.projectId,
          assetId: recipe.source.assetId,
          assetVersionId: recipe.source.assetVersionId,
        },
        { sha256: recipe.source.sha256, sizeBytes: recipe.source.sizeBytes },
        signal,
      );
      check();
      const decoded = await get(decodePngHeightSamples(bytes));
      check();
      const grid = recipeHeightGrid(decoded, recipe);
      let placement: TerrainPlacement;
      if (s.viewMode === 'CURRENT_LIVE') {
        live = await get(
          this.api.getWorldMapTerrain({
            projectId: s.projectId,
            terrainId: s.terrainId,
            viewMode: 'CURRENT_LIVE',
          }),
        );
        check();
        requireState(
          live.currentVersion?.terrainVersionId === version &&
            live.terrainId === s.terrainId &&
            live.worldMapId === s.worldMapId,
          'CURRENT_VERSION_CHANGED',
        );
        requireState(live.placement !== null, 'PLACEMENT_INVALID');
        placement = live.placement;
      } else {
        requireState(h.placement.status === 'RECORDED', 'HISTORICAL_SNAPSHOT_MISSING');
        placement = h.placement.snapshot.placement;
      }
      const after = await get(this.api.getCurrentProjectContext());
      check();
      requireState(
        after?.sessionId === context.sessionId && after.projectId === s.projectId,
        'ASSET_VERSION_BYTES_SESSION_EXPIRED',
      );
      const result = this.renderer.setTerrain(grid, { placement, displayOrigin: s.displayOrigin });
      requireState(result.state === 'ready', 'TERRAIN_RENDER_FAILED');
      this.state = {
        state: 'ready',
        requested: s,
        displayed: {
          ...s,
          terrainVersionId: version,
          assetId: recipe.source.assetId,
          assetVersionId: recipe.source.assetVersionId,
          sha256: recipe.source.sha256,
          recipeId,
          placement: structuredClone(placement),
        },
        stale: false,
        error: null,
      };
    } catch (error) {
      if (signal.aborted || this.request !== request || this.disposed)
        return { ...this.snapshot(), state: 'cancelled' };
      const code =
        error instanceof BindingError
          ? error.code
          : error instanceof Error && /^(PNG_|RECIPE_)/.test(error.message)
            ? error.message
            : decodeIpcError(error).code;
      this.state = {
        ...this.state,
        state: 'failed',
        stale: this.state.displayed !== null,
        error: { code, message: `地形不可渲染（${code}）` },
      };
    }
    return this.snapshot();
  }
  private validateHistorical(
    h: TerrainVersionHistoricalView,
    s: TerrainBindingSelection,
    version: string,
  ): void {
    requireState(
      Object.is(h.viewMode, 'HISTORICAL_VERSION') &&
        h.terrainId === s.terrainId &&
        h.terrainVersion.terrainId === s.terrainId &&
        h.terrainVersion.terrainVersionId === version,
      'HISTORICAL_IDENTITY_MISMATCH',
    );
    if (s.viewMode === 'HISTORICAL_VERSION') {
      requireState(
        h.placement.status === 'RECORDED',
        h.placement.status === 'INTEGRITY_FAILED'
          ? 'HISTORICAL_INTEGRITY_FAILED'
          : 'HISTORICAL_SNAPSHOT_MISSING',
      );
      requireState(
        h.placement.snapshot.terrainId === s.terrainId &&
          h.placement.snapshot.terrainVersionId === version,
        'HISTORICAL_IDENTITY_MISMATCH',
      );
      requireState(
        h.readiness.historicalAppearanceReady &&
          h.readiness.placementReady &&
          h.readiness.blockers.length === 0,
        h.readiness.blockers[0] ?? 'HISTORICAL_NOT_READY',
      );
    }
    requireState(
      h.samplingRecipe.status === 'RECORDED',
      h.samplingRecipe.status === 'INTEGRITY_FAILED'
        ? 'HISTORICAL_INTEGRITY_FAILED'
        : 'SAMPLING_RECIPE_MISSING',
    );
    const r = h.samplingRecipe.recipe.source;
    const source = h.sources.find(
      (p) =>
        p.assetId === r.assetId &&
        p.assetVersionId === r.assetVersionId &&
        p.sourceType === 'HEIGHTMAP',
    );
    requireState(source !== undefined, 'SOURCE_RECORD_MISMATCH');
    requireState(source.availability === 'AVAILABLE', source.availability);
    const pin = h.terrainVersion.sources.find(
      (p) =>
        p.assetId === r.assetId &&
        p.assetVersionId === r.assetVersionId &&
        p.sourceType === 'HEIGHTMAP',
    );
    requireState(
      source.format === 'HEIGHTMAP' &&
        source.sha256 === r.sha256 &&
        source.sizeBytes === r.sizeBytes &&
        pin?.fileHash === r.sha256 &&
        pin.fileSize === r.sizeBytes,
      'SOURCE_RECORD_MISMATCH',
    );
    requireState(h.readiness.geometryInputsReady, 'SAMPLING_RECIPE_NOT_READY');
  }
}

/**
 * Deterministic fakes for the 3D host tests: a fake WebGL environment around the REAL sealed
 * renderer, and a fake Main-side API serving real PNG bytes to the REAL binding controller.
 * Test support only; never imported by host sources.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import type { WorldMapTerrainGetRequest } from '@hairuibo/ipc-contracts';
import { createWorldMapRenderer } from '../../world-map-3d/renderer';
import type { RenderBackend, RendererEnvironment } from '../../world-map-3d/runtime';
import type { WorldMapRenderer } from '../../world-map-3d/types';
import type { TerrainPlacementDisplayInput } from '../../world-map-3d/terrain-placement-display-adapter';
import type { WorldMap3DHostApi } from '../hostApi';

export const PNG = new Uint8Array(readFileSync('tests/world-map-3d/png-fixtures/hills-16.png'));
export const PNG_HASH = createHash('sha256').update(PNG).digest('hex');

// ---- Fake WebGL environment -------------------------------------------------------------

export interface FakeBackend extends RenderBackend {
  readonly canvas: HTMLCanvasElement;
  disposed: boolean;
}

export function createFakeEnvironment(
  create: typeof createWorldMapRenderer = createWorldMapRenderer,
): {
  readonly environment: RendererEnvironment;
  readonly backends: FakeBackend[];
  readonly renderers: WorldMapRenderer[];
  /** Every setTerrain the real controller issued, with the placement it was given. */
  readonly terrainCalls: { instance: number; placement?: TerrainPlacementDisplayInput }[];
  readonly createRenderer: () => WorldMapRenderer;
  step(): void;
  failNextCreate(message?: string): void;
  failNextRender(): void;
  liveCanvases(): number;
  loseContext(index?: number): void;
  restoreContext(index?: number): void;
} {
  const backends: FakeBackend[] = [];
  const renderers: WorldMapRenderer[] = [];
  const terrainCalls: { instance: number; placement?: TerrainPlacementDisplayInput }[] = [];
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  let createFailure: string | null = null;
  let renderFailure = false;
  const environment: RendererEnvironment = {
    createBackend: () => {
      if (createFailure !== null) {
        const message = createFailure;
        createFailure = null;
        throw new Error(message);
      }
      const backend: FakeBackend = {
        canvas: document.createElement('canvas'),
        disposed: false,
        setPixelRatio: vi.fn(),
        setSize: vi.fn(),
        render: vi.fn(() => {
          if (renderFailure) {
            renderFailure = false;
            throw new Error('render failure');
          }
        }),
        dispose: vi.fn(() => {
          backend.disposed = true;
        }),
        forceContextLoss: vi.fn(),
        memory: () => ({ geometries: 0, textures: 0 }),
      };
      backends.push(backend);
      return backend;
    },
    requestFrame: (callback) => {
      frames.set(++next, callback);
      return next;
    },
    cancelFrame: (id) => {
      frames.delete(id);
    },
    observeSize: () => () => {},
    pixelRatio: () => 1,
  };
  return {
    environment,
    backends,
    renderers,
    terrainCalls,
    createRenderer: () => {
      const renderer = create({ environment });
      const instance = renderers.length;
      renderers.push(renderer);
      const original = renderer.setTerrain.bind(renderer);
      renderer.setTerrain = (grid, placement) => {
        terrainCalls.push({ instance, placement });
        return original(grid, placement);
      };
      return renderer;
    },
    step: () => {
      const batch = [...frames.values()];
      frames.clear();
      batch.forEach((callback) => callback(16));
    },
    failNextCreate: (message = 'WebGL is not available') => {
      createFailure = message;
    },
    failNextRender: () => {
      renderFailure = true;
    },
    liveCanvases: () => document.querySelectorAll('canvas').length,
    loseContext: (index = backends.length - 1) =>
      backends[index]?.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })),
    restoreContext: (index = backends.length - 1) =>
      backends[index]?.canvas.dispatchEvent(new Event('webglcontextrestored')),
  };
}

/** jsdom reports a 0x0 box; the renderer needs a real size to frame content. */
export function installLayout(): () => void {
  const spy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 800, height: 600 } as DOMRect);
  return () => spy.mockRestore();
}

// ---- Controlled promises ------------------------------------------------------------------

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
/** Let queued microtasks and zero-delay timers settle (works with or without fake timers). */
export async function flush(times = 12): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

// ---- Fake Main-side API -------------------------------------------------------------------

export interface FakePlacement {
  readonly contractVersion: '1.0.0';
  readonly origin: { readonly x: number; readonly y: number; readonly elevation: number };
  readonly rotationDegrees: number;
  readonly scale: number;
}
export const LIVE_PLACEMENT: FakePlacement = {
  contractVersion: '1.0.0',
  origin: { x: 100, y: 200, elevation: 50 },
  rotationDegrees: 0,
  scale: 1,
};
export const OLD_PLACEMENT: FakePlacement = {
  contractVersion: '1.0.0',
  origin: { x: 105, y: 195, elevation: 52 },
  rotationDegrees: 90,
  scale: 2,
};

export interface FakeVersionSpec {
  readonly id: string;
  readonly number: number;
  /** Which historical records exist. */
  readonly recipe?: 'RECORDED' | 'MISSING' | 'NOT_APPLICABLE' | 'INTEGRITY_FAILED';
  readonly placement?: 'RECORDED' | 'MISSING' | 'INTEGRITY_FAILED';
  readonly placementValue?: FakePlacement;
  readonly identity?: boolean;
  /** Pinned sources are MODEL files only (unsupported by the height-map pipeline). */
  readonly modelOnly?: boolean;
  readonly sourceAvailability?: 'AVAILABLE' | 'SOURCE_VERSION_GONE' | 'SOURCE_RECORD_MISMATCH';
}

export interface FakeMapSpec {
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly versions: readonly FakeVersionSpec[];
  readonly currentVersionId: string;
  readonly livePlacement: FakePlacement | null;
  /** null = a map without terrain. */
  readonly hasTerrain?: boolean;
}

export function defaultMaps(): FakeMapSpec[] {
  return [
    {
      worldMapId: 'm1',
      terrainId: 't1',
      currentVersionId: 'v2',
      livePlacement: LIVE_PLACEMENT,
      versions: [
        { id: 'v0', number: 1, recipe: 'MISSING', placement: 'MISSING' },
        { id: 'v1', number: 2, placementValue: OLD_PLACEMENT },
        { id: 'v2', number: 3, placementValue: LIVE_PLACEMENT },
      ],
    },
    {
      worldMapId: 'm2',
      terrainId: 't2',
      currentVersionId: 'w1',
      livePlacement: { ...LIVE_PLACEMENT, origin: { x: 10, y: 20, elevation: 0 } },
      versions: [{ id: 'w1', number: 1, placementValue: LIVE_PLACEMENT }],
    },
    {
      worldMapId: 'm3',
      terrainId: 't3',
      currentVersionId: '',
      livePlacement: null,
      versions: [],
      hasTerrain: false,
    },
  ];
}

type Method =
  | 'getCurrentProjectContext'
  | 'loadWorldMapRendererView'
  | 'getWorldMapTerrain'
  | 'readAssetVersionBytes';

export interface FakeApi {
  readonly api: WorldMap3DHostApi;
  readonly calls: Record<Method, number>;
  readonly terrainRequests: WorldMapTerrainGetRequest[];
  readonly byteRequests: { assetVersionId: string }[];
  setContext(context: { projectId: string; sessionId: string } | null): void;
  /** Block the next call of `method` until the returned deferred is settled. */
  hold(method: Method): Deferred<void>;
  /** Make the next call of `method` reject with `error`. */
  failNext(method: Method, error: unknown): void;
  /** Mutate the data served from now on. */
  maps: FakeMapSpec[];
}

export function createFakeApi(
  initialContext: { projectId: string; sessionId: string } | null = {
    projectId: 'p1',
    sessionId: 's1',
  },
): FakeApi {
  let context = initialContext;
  const holds = new Map<Method, Deferred<void>[]>();
  const failures = new Map<Method, unknown[]>();
  const maps = defaultMaps();
  const calls: Record<Method, number> = {
    getCurrentProjectContext: 0,
    loadWorldMapRendererView: 0,
    getWorldMapTerrain: 0,
    readAssetVersionBytes: 0,
  };
  const terrainRequests: WorldMapTerrainGetRequest[] = [];
  const byteRequests: { assetVersionId: string }[] = [];

  const gate = async (method: Method): Promise<void> => {
    calls[method]++;
    const failure = failures.get(method)?.shift();
    if (failure !== undefined) throw failure;
    const wait = holds.get(method)?.shift();
    if (wait) await wait.promise;
  };
  const mapOf = (worldMapId: string): FakeMapSpec => {
    const found = maps.find((m) => m.worldMapId === worldMapId);
    if (!found) throw new Error('unknown map');
    return found;
  };
  const mapOfTerrain = (terrainId: string): FakeMapSpec => {
    const found = maps.find((m) => m.terrainId === terrainId);
    if (!found) throw new Error('unknown terrain');
    return found;
  };
  const source = (v: FakeVersionSpec): Record<string, unknown> => ({
    assetId: 'asset',
    assetVersionId: `av-${v.id}`,
    sha256: PNG_HASH,
    sizeBytes: PNG.length,
    format: v.modelOnly ? 'GLB' : 'HEIGHTMAP',
    sourceType: v.modelOnly ? 'MODEL' : 'HEIGHTMAP',
    availability: v.sourceAvailability ?? 'AVAILABLE',
  });
  const pin = (m: FakeMapSpec, v: FakeVersionSpec): Record<string, unknown> => ({
    ...source(v),
    fileHash: PNG_HASH,
    fileSize: PNG.length,
    terrainVersionId: v.id,
    terrainId: m.terrainId,
  });
  const historicalFlags = (v: FakeVersionSpec): Record<string, unknown> => ({
    placementSnapshot: (v.placement ?? 'RECORDED') === 'RECORDED' ? 'RECORDED' : 'MISSING',
    samplingRecipe: v.recipe === 'INTEGRITY_FAILED' ? 'RECORDED' : (v.recipe ?? 'RECORDED'),
  });
  const versionOf = (m: FakeMapSpec, v: FakeVersionSpec): Record<string, unknown> => ({
    terrainVersionId: v.id,
    terrainId: m.terrainId,
    versionNumber: v.number,
    sources: [pin(m, v)],
    historical: historicalFlags(v),
  });
  const recipeOf = (v: FakeVersionSpec): Record<string, unknown> => ({
    recipeSchemaVersion: '1.0.0',
    source: { ...source(v), format: 'PNG', bitDepth: 16, width: 33, height: 25 },
    decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
    grid: {
      sampleSemantics: 'PIXEL_CENTER',
      columns: 33,
      rows: 25,
      spacingX: 0.75,
      spacingZ: 0.8,
      horizontalUnit: 'METER',
      origin: { x: -12, z: -9.6 },
      columnAxis: '+X',
      rowAxis: '+Z',
    },
    elevation: {
      mapping: {
        minElevationMeters: -4,
        maxElevationMeters: 4,
        heightmapMinValue: 0,
        heightmapMaxValue: 65535,
      },
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
  });
  const historicalView = (m: FakeMapSpec, v: FakeVersionSpec): Record<string, unknown> => {
    const recipeState = v.recipe ?? 'RECORDED';
    const placementState = v.placement ?? 'RECORDED';
    const blockers: string[] = [];
    if (placementState === 'MISSING') blockers.push('HISTORICAL_SNAPSHOT_MISSING');
    if (placementState === 'INTEGRITY_FAILED' || recipeState === 'INTEGRITY_FAILED')
      blockers.push('HISTORICAL_INTEGRITY_FAILED');
    if (recipeState === 'MISSING') blockers.push('SAMPLING_RECIPE_MISSING');
    if (v.sourceAvailability && v.sourceAvailability !== 'AVAILABLE')
      blockers.push(v.sourceAvailability);
    return {
      viewMode: 'HISTORICAL_VERSION',
      terrainId: m.terrainId,
      terrainVersion: versionOf(m, v),
      sources: [source(v)],
      placement:
        placementState === 'RECORDED'
          ? {
              status: 'RECORDED',
              snapshot: {
                terrainId: m.terrainId,
                terrainVersionId: v.id,
                placement: v.placementValue ?? LIVE_PLACEMENT,
                capturedAsDefaultIdentity: v.identity ?? false,
              },
            }
          : placementState === 'MISSING'
            ? { status: 'MISSING', blocker: 'HISTORICAL_SNAPSHOT_MISSING' }
            : {
                status: 'INTEGRITY_FAILED',
                blocker: 'HISTORICAL_INTEGRITY_FAILED',
                errorCode: 'X',
              },
      samplingRecipe:
        recipeState === 'RECORDED'
          ? { status: 'RECORDED', recipe: recipeOf(v), recipeId: `recipe-${v.id}` }
          : recipeState === 'MISSING'
            ? { status: 'MISSING', blocker: 'SAMPLING_RECIPE_MISSING' }
            : recipeState === 'NOT_APPLICABLE'
              ? { status: 'NOT_APPLICABLE' }
              : {
                  status: 'INTEGRITY_FAILED',
                  blocker: 'HISTORICAL_INTEGRITY_FAILED',
                  errorCode: 'X',
                },
      readiness: {
        geometryInputsReady:
          recipeState === 'RECORDED' && (v.sourceAvailability ?? 'AVAILABLE') === 'AVAILABLE',
        placementReady: placementState === 'RECORDED',
        historicalAppearanceReady: blockers.length === 0,
        blockers,
      },
    };
  };

  const api: WorldMap3DHostApi = {
    getCurrentProjectContext: async () => {
      await gate('getCurrentProjectContext');
      return context ? { ...context } : null;
    },
    loadWorldMapRendererView: async (request) => {
      await gate('loadWorldMapRendererView');
      const m = mapOf(request.worldMapId);
      const current = m.versions.find((v) => v.id === m.currentVersionId);
      return {
        worldMap: { id: m.worldMapId, projectId: request.projectId },
        terrain:
          m.hasTerrain === false
            ? null
            : {
                terrainId: m.terrainId,
                worldMapId: m.worldMapId,
                placement: m.livePlacement,
                currentVersion: current ? versionOf(m, current) : null,
                versions: m.versions.map((v) => versionOf(m, v)),
              },
      } as never;
    },
    getWorldMapTerrain: async (request) => {
      terrainRequests.push(structuredClone(request));
      await gate('getWorldMapTerrain');
      const m = mapOfTerrain(request.terrainId);
      const current = m.versions.find((v) => v.id === m.currentVersionId);
      const base = {
        terrainId: m.terrainId,
        worldMapId: m.worldMapId,
        placement: m.livePlacement,
        currentVersion: current ? versionOf(m, current) : null,
        versions: m.versions.map((v) => versionOf(m, v)),
        sources: [],
      };
      if (request.viewMode !== 'HISTORICAL_VERSION') return base as never;
      const v = m.versions.find((x) => x.id === request.terrainVersionId);
      if (!v) throw new Error('version not found');
      return { ...base, historicalView: historicalView(m, v) } as never;
    },
    readAssetVersionBytes: async (request) => {
      byteRequests.push({ assetVersionId: request.assetVersionId });
      await gate('readAssetVersionBytes');
      return {
        assetId: request.assetId,
        assetVersionId: request.assetVersionId,
        mimeType: 'image/png',
        sizeBytes: PNG.length,
        hashSha256: PNG_HASH,
        bytes: PNG.slice(),
      };
    },
  };
  return {
    api,
    calls,
    terrainRequests,
    byteRequests,
    maps,
    setContext: (next) => {
      context = next;
    },
    hold: (method) => {
      const d = deferred<void>();
      holds.set(method, [...(holds.get(method) ?? []), d]);
      return d;
    },
    failNext: (method, error) => {
      failures.set(method, [...(failures.get(method) ?? []), error]);
    },
  };
}

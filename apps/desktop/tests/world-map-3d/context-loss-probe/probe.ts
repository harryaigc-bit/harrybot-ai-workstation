// TEST_ONLY context-loss regression probe (CR-06c-B2). Runs inside real Electron/Chromium WebGL2 and
// drives the production renderer module unchanged. index.html installs the GL create/delete stamping
// BEFORE any three.js code runs; this module adds a dispose-listener census and a stepwise API that the
// Node runner (../context-loss-probe.mjs) calls, taking real screenshots between steps.
import { BufferGeometry, EventDispatcher, Material, Texture } from 'three';
import { createWorldMapRenderer } from '../../../src/renderer/world-map-3d/renderer';
import type { WorldMapRenderer } from '../../../src/renderer/world-map-3d/types';
import type { TerrainHeightGrid } from '../../../src/renderer/world-map-3d/terrain-types';

interface GlState {
  epoch: number;
  lost: boolean;
  created: Record<string, number>;
  deletes: {
    method: string;
    born: number | undefined;
    at: number;
    stale: boolean;
    lost: boolean;
  }[];
  live: Map<unknown, { kind: string; epoch: number }>;
  events: string[];
}
declare global {
  interface Window {
    __gl: GlState;
    __liveByEpoch: () => Record<string, number>;
    probe: Record<string, (...args: never[]) => unknown>;
  }
}

function grid(seed: number): TerrainHeightGrid {
  const width = 33;
  const height = 25;
  const samples = new Float32Array(width * height);
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++)
      samples[r * width + c] = Math.sin((c + seed) / 4) * Math.cos(r / 3) * 2;
  return {
    width,
    height,
    spacingX: 0.75,
    spacingZ: 0.8,
    origin: [-12, 0, -9.6],
    unit: 'local-display-unit',
    samples,
  };
}

// ---- dispose-listener census (geometries, materials, textures) ---------------------------------
const counts = new WeakMap<object, number>();
const tracked: object[] = [];
const origAdd = EventDispatcher.prototype.addEventListener;
const origRemove = EventDispatcher.prototype.removeEventListener;
EventDispatcher.prototype.addEventListener = function (type: string, listener: never) {
  if (type === 'dispose') {
    if (!counts.has(this)) tracked.push(this);
    counts.set(this, (counts.get(this) ?? 0) + 1);
  }
  return origAdd.call(this, type as never, listener);
} as never;
EventDispatcher.prototype.removeEventListener = function (type: string, listener: never) {
  if (type === 'dispose' && this.hasEventListener(type as never, listener))
    counts.set(this, (counts.get(this) ?? 1) - 1);
  return origRemove.call(this, type as never, listener);
} as never;
const listeners = (): { total: number; max: number; byKind: Record<string, number> } => {
  let total = 0;
  let max = 0;
  const byKind: Record<string, number> = {};
  for (const o of tracked) {
    if (!(o instanceof BufferGeometry || o instanceof Material || o instanceof Texture)) continue;
    const n = counts.get(o) ?? 0;
    if (n <= 0) continue;
    total += n;
    max = Math.max(max, n);
    byKind[o.constructor.name] = (byKind[o.constructor.name] ?? 0) + n;
  }
  return { total, max, byKind };
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const host = document.getElementById('host') as HTMLElement;
let renderer: WorldMapRenderer | null = null;
let extension: WEBGL_lose_context | null = null;

async function until(cond: () => boolean, label: string, ms = 8000): Promise<void> {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timeout ' + label);
    await sleep(15);
  }
}
const frames = (): number => renderer?.getDiagnostics().frames ?? 0;
async function settle(): Promise<void> {
  const f = frames();
  await until(() => frames() > f + 3, 'frames');
}
function resetInstrumentation(): void {
  const g = window.__gl;
  g.created = {};
  g.deletes = [];
  g.live = new Map();
  g.events = [];
  g.epoch = 0;
  g.lost = false;
}
function summary(): Record<string, unknown> {
  const g = window.__gl;
  const byMethod: Record<string, { total: number; stale: number; whileLost: number }> = {};
  for (const d of g.deletes) {
    const e = (byMethod[d.method] ??= { total: 0, stale: 0, whileLost: 0 });
    e.total++;
    if (d.stale) e.stale++;
    if (d.lost) e.whileLost++;
  }
  return {
    staleDeletes: g.deletes.filter((d) => d.stale).length,
    deletesByMethod: byMethod,
    liveByEpoch: window.__liveByEpoch(),
    listeners: listeners(),
    epoch: g.epoch,
  };
}

window.probe = {
  /** kind: 'terrain' | 'model' | 'both'. modelBytes: the GLB for 'model'/'both'. */
  async start(kind: string, modelBytes: number[]): Promise<unknown> {
    resetInstrumentation();
    renderer = createWorldMapRenderer();
    renderer.mount(host);
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    extension = (canvas.getContext('webgl2') as WebGL2RenderingContext).getExtension(
      'WEBGL_lose_context',
    );
    if (!extension) throw new Error('no WEBGL_lose_context');
    if (kind !== 'model') renderer.setTerrain(grid(0));
    if (kind !== 'terrain') {
      const data = new Uint8Array(modelBytes).buffer;
      const loaded = await renderer.loadModel({ data });
      if (loaded.state !== 'ready') throw new Error('model load failed: ' + JSON.stringify(loaded));
      renderer.focusModel();
    } else renderer.focusTerrain();
    await settle();
    return this.snapshot();
  },
  snapshot(): unknown {
    return {
      state: renderer?.getState(),
      resources: renderer?.getDiagnostics().resources,
      canvases: document.querySelectorAll('canvas').length,
      heapMB:
        Math.round(
          ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
            ?.usedJSHeapSize ?? 0) / 10485.76,
        ) / 100,
      ...summary(),
    };
  },
  async cycle(): Promise<unknown> {
    const f = frames();
    extension?.loseContext();
    await until(() => renderer?.getState() === 'context-lost', 'context-lost');
    extension?.restoreContext();
    await until(() => renderer?.getState() === 'running', 'running');
    await until(() => frames() > f + 3, 'frames after restore');
    (window as unknown as { gc?: () => void }).gc?.();
    return this.snapshot();
  },
  async replaceTerrain(seed: number): Promise<unknown> {
    renderer?.setTerrain(grid(seed));
    await settle();
    return this.snapshot();
  },
  async setTerrainDuringLoss(): Promise<unknown> {
    extension?.loseContext();
    await until(() => renderer?.getState() === 'context-lost', 'context-lost');
    renderer?.setTerrain(grid(3));
    extension?.restoreContext();
    await until(() => renderer?.getState() === 'running', 'running');
    await settle();
    return this.snapshot();
  },
  async finish(): Promise<unknown> {
    const beforeFinish = summary();
    renderer?.unloadTerrain();
    renderer?.unloadModel();
    await sleep(120);
    const afterUnload = summary();
    renderer?.destroy();
    await sleep(120);
    const state = renderer?.getState();
    renderer = null;
    return {
      beforeFinish,
      afterUnload,
      afterDestroy: summary(),
      state,
      canvases: document.querySelectorAll('canvas').length,
    };
  },
};
document.title = 'ready';

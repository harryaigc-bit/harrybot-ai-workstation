// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { BufferGeometry, MeshStandardMaterial } from 'three';
import { createWorldMapRenderer } from './renderer';
import type { RenderBackend, RendererEnvironment } from './runtime';
import { createTestOnlyScene } from './testing/test-only-scene';

function harness(): {
  host: HTMLDivElement;
  backend: RenderBackend;
  environment: RendererEnvironment;
  step: () => void;
  pending: () => number;
  resize: () => void;
} {
  const host = document.createElement('div');
  document.body.append(host);
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 600 } as DOMRect);
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  let resize = (): void => {};
  const canvas = document.createElement('canvas');
  const backend: RenderBackend = {
    canvas,
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
    memory: () => ({ geometries: 0, textures: 0 }),
  };
  const environment: RendererEnvironment = {
    createBackend: () => backend,
    requestFrame: (callback) => {
      frames.set(++next, callback);
      return next;
    },
    cancelFrame: (id) => {
      frames.delete(id);
    },
    observeSize: (_host, callback) => {
      resize = callback;
      return vi.fn();
    },
    pixelRatio: () => 3,
  };
  return {
    host,
    backend,
    environment,
    pending: () => frames.size,
    resize: () => resize(),
    step: () => {
      const batch = [...frames.values()];
      frames.clear();
      batch.forEach((cb) => cb(16));
    },
  };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('isolated renderer lifecycle', () => {
  it('forwards placement to the terrain parent and focuses actual rebased world bounds', () => {
    const h = harness(),
      r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    const status = r.setTerrain(
      {
        width: 3,
        height: 2,
        samples: new Float32Array([-2, 0, 3, 1, 4, -1]),
        spacingX: 2,
        spacingZ: 3,
        origin: [1, 2, -1],
        unit: 'local-display-unit',
      },
      {
        placement: {
          contractVersion: '1.0.0',
          origin: { x: 100, y: 200, elevation: 50 },
          scale: 2,
          rotationDegrees: 37.5,
        },
        displayOrigin: { east: 96, north: 204, elevation: 52 },
      },
    );
    expect(status.state).toBe('ready');
    r.focusTerrain();
    expect(r.getCameraState().target).toEqual(status.bounds!.center);
    h.step();
    const scene = vi.mocked(h.backend.render).mock.calls.at(-1)![0];
    const parent = scene.getObjectByName('TERRAIN_PLACEMENT_DISPLAY')!;
    expect(parent.position.toArray()).toEqual([4, -2, 4]);
    expect(parent.scale.toArray()).toEqual([2, 2, 2]);
    const geometry = vi.spyOn((parent.children[0] as import('three').Mesh).geometry, 'dispose');
    r.unmount();
    r.destroy();
    expect(geometry).toHaveBeenCalledOnce();
    expect(h.pending()).toBe(0);
  });
  it('keeps model and terrain independent, frames large terrain, and frees both on repeated lifecycle', async () => {
    const h = harness(),
      r = createWorldMapRenderer({ environment: h.environment });
    const doc = JSON.parse(readFileSync('tests/world-map-3d/fixtures/pyramid.gltf', 'utf8'));
    doc.images = [];
    doc.textures = [];
    doc.materials = [];
    delete doc.meshes[0].primitives[0].material;
    const bin = readFileSync('tests/world-map-3d/fixtures/geometry.bin');
    const modelInput = {
      data: new TextEncoder().encode(JSON.stringify(doc)).buffer,
      resources: new Map([
        ['geometry.bin', bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)],
      ]),
    };
    const grid = {
      width: 2,
      height: 2,
      samples: new Float32Array([-2, 0, 4, 10]),
      spacingX: 1000,
      spacingZ: 2000,
      origin: [-500, 5, -1000] as const,
      unit: 'local-display-unit' as const,
    };
    for (let i = 0; i < 3; i++) {
      r.mount(h.host);
      await r.loadModel(modelInput);
      const model = r.getModelStatus();
      expect(r.setTerrain(grid).state).toBe('ready');
      expect(r.getModelStatus()).toEqual(model);
      r.focusTerrain();
      expect(r.getCameraState().target).toEqual([0, 9, 0]);
      expect(Math.hypot(...r.getCameraState().position)).toBeGreaterThan(200);
      h.step();
      const scene = vi.mocked(h.backend.render).mock.calls.at(-1)![0];
      expect(scene.children.some((node) => node.name === 'LOCAL_HEIGHT_GRID_TERRAIN')).toBe(true);
      expect(scene.getObjectByName('TEST_ONLY_PYRAMID')).toBeDefined();
      expect(r.setTerrain({ ...grid, samples: new Float32Array([NaN, 0, 0, 0]) }).state).toBe(
        'failed',
      );
      expect(r.getState()).toBe('running');
      r.focusModel();
      r.getCameraState().target.forEach((v, index) =>
        expect(v).toBeCloseTo([3, 3, -2][index]!, 10),
      );
      r.unloadTerrain();
      expect(r.getModelStatus()).toEqual(model);
      r.unmount();
      expect(r.getTerrainStatus().state).toBe('idle');
      expect(r.getModelStatus().state).toBe('idle');
      expect(h.pending()).toBe(0);
    }
    r.destroy();
    expect(() => r.setTerrain(grid)).toThrow('destroyed');
    r.unloadTerrain();
  });
  it('focuses real transformed mesh bounds and cancels loading on unmount/destroy', async () => {
    const base = 'tests/world-map-3d/fixtures/';
    const doc = JSON.parse(readFileSync(base + 'pyramid.gltf', 'utf8'));
    // Real geometry fixture without images so this lifecycle test needs no browser decoder.
    doc.images = [];
    doc.textures = [];
    doc.materials = [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0, 1] } }];
    const bin = readFileSync(base + 'geometry.bin');
    const input = {
      data: new TextEncoder().encode(JSON.stringify(doc)).buffer,
      resources: new Map([
        ['geometry.bin', bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)],
      ]),
    };
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    expect((await r.loadModel(input)).state).toBe('ready');
    r.focusModel();
    r.getCameraState().target.forEach((value, i) => expect(value).toBeCloseTo([3, 3, -2][i]!, 10));
    const state = r.getModelStatus();
    expect(state.bounds?.size[2]).toBeCloseTo(4, 10);
    r.unloadModel();
    expect(r.getModelStatus().state).toBe('idle');
    expect(() => r.focusModel()).toThrow('No model');
    const pending = r.loadModel(input);
    r.unmount();
    expect((await pending).state).toBe('cancelled');
    r.mount(h.host);
    const pending2 = r.loadModel(input);
    r.destroy();
    expect((await pending2).state).toBe('cancelled');
    await Promise.resolve();
    expect(h.pending()).toBe(0);
    expect(h.host.children).toHaveLength(0);
  });
  it.each(['detached canvas', 'Control held'])(
    'removes document listeners after %s',
    (scenario) => {
      const active = new Map<string, Set<EventListenerOrEventListenerObject>>();
      const add = document.addEventListener.bind(document);
      const remove = document.removeEventListener.bind(document);
      const addSpy = vi
        .spyOn(document, 'addEventListener')
        .mockImplementation((name, callback, options) => {
          if (name === 'keydown' || name === 'keyup') {
            const callbacks = active.get(name) ?? new Set();
            callbacks.add(callback);
            active.set(name, callbacks);
          }
          add(name, callback, options);
        });
      const removeSpy = vi
        .spyOn(document, 'removeEventListener')
        .mockImplementation((name, callback, options) => {
          active.get(name)?.delete(callback);
          remove(name, callback, options);
        });
      const h = harness();
      const r = createWorldMapRenderer({ environment: h.environment });
      try {
        r.mount(h.host);
        if (scenario === 'detached canvas') {
          h.backend.canvas.remove();
          h.step();
        } else {
          document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft' }),
          );
        }
        r.destroy();
        expect([...active.values()].reduce((n, callbacks) => n + callbacks.size, 0)).toBe(0);
      } finally {
        r.destroy();
        for (const [name, callbacks] of active)
          for (const callback of callbacks) remove(name, callback, true);
        addSpy.mockRestore();
        removeSpy.mockRestore();
      }
    },
  );
  it('mounts once, draws, pauses and resumes without duplicate frames', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    expect(r.getState()).toBe('new');
    r.mount(h.host);
    r.mount(h.host);
    expect(h.host.querySelectorAll('canvas')).toHaveLength(1);
    expect(h.pending()).toBe(1);
    h.step();
    expect(h.backend.render).toHaveBeenCalled();
    r.pause();
    expect(r.getState()).toBe('paused');
    expect(h.pending()).toBe(0);
    r.resume();
    r.resume();
    expect(h.pending()).toBe(1);
    r.destroy();
    expect(h.pending()).toBe(0);
  });
  it('repeated unmount/remount frees each backend and keeps one canvas', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    for (let i = 0; i < 5; i++) {
      r.mount(h.host);
      h.step();
      r.unmount();
      expect(h.pending()).toBe(0);
      expect(h.host.children).toHaveLength(0);
    }
    expect(h.backend.dispose).toHaveBeenCalledTimes(5);
    expect(h.backend.forceContextLoss).toHaveBeenCalledTimes(5);
    r.destroy();
    r.destroy();
    expect(() => r.mount(h.host)).toThrow('destroyed');
  });
  it('caps DPR, resizes and rejects invalid dimensions without changing state', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    expect(h.backend.setPixelRatio).toHaveBeenLastCalledWith(2);
    r.resize(640, 320, 1.5);
    expect(h.backend.setSize).toHaveBeenLastCalledWith(640, 320);
    expect(r.getDiagnostics().size).toEqual({ width: 640, height: 320, pixelRatio: 1.5 });
    expect(() => r.resize(NaN, 200)).toThrow();
    h.resize();
    expect(h.backend.setSize).toHaveBeenLastCalledWith(800, 600);
    r.destroy();
  });
  it('copies camera state, restores and resets without leaking mutable references', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    const initial = r.getCameraState();
    const moved = { position: [12, 10, 8] as const, target: [2, 1, 0] as const };
    r.setCameraState(moved);
    expect(r.getCameraState().target).toEqual([2, 1, 0]);
    const snapshot = r.getCameraState();
    snapshot.position[0] = 999;
    expect(r.getCameraState().position[0]).not.toBe(999);
    r.unmount();
    r.mount(h.host);
    expect(r.getCameraState().target).toEqual([2, 1, 0]);
    r.resetCamera();
    expect(r.getCameraState()).toEqual(initial);
    expect(() => r.setCameraState({ position: [0, 0, 0], target: [0, 0, 0] })).toThrow();
    r.destroy();
  });
  it('reports initialization failure and can retry without a leftover canvas', () => {
    const h = harness();
    const onError = vi.fn();
    const create = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('WebGL2 unavailable');
      })
      .mockReturnValue(h.backend);
    const r = createWorldMapRenderer({
      environment: { ...h.environment, createBackend: create },
      onError,
    });
    r.mount(h.host);
    expect(r.getState()).toBe('error');
    expect(onError).toHaveBeenCalledOnce();
    expect(h.host.children).toHaveLength(0);
    expect(h.pending()).toBe(0);
    r.mount(h.host);
    expect(r.getState()).toBe('running');
    r.destroy();
  });
  it('context loss prevents frames, restoration honors pause intent, listeners are removed', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    const lost = new Event('webglcontextlost', { cancelable: true });
    h.backend.canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(r.getState()).toBe('context-lost');
    expect(h.pending()).toBe(0);
    r.pause();
    h.backend.canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(r.getState()).toBe('paused');
    expect(h.pending()).toBe(0);
    r.resume();
    expect(h.pending()).toBe(1);
    r.destroy();
    h.backend.canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(r.getState()).toBe('destroyed');
    expect(h.pending()).toBe(0);
  });
  it('restores a running context without allocating a second renderer', () => {
    const h = harness();
    const create = vi.fn(() => h.backend);
    const r = createWorldMapRenderer({ environment: { ...h.environment, createBackend: create } });
    r.mount(h.host);
    h.backend.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    h.backend.canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(create).toHaveBeenCalledOnce();
    expect(r.getState()).toBe('running');
    expect(h.pending()).toBe(1);
    r.destroy();
  });
  it('detects externally removed canvas and cancels its loop', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    h.backend.canvas.remove();
    h.step();
    expect(r.getState()).toBe('error');
    expect(h.pending()).toBe(0);
    expect(h.backend.dispose).toHaveBeenCalledOnce();
    r.destroy();
  });
  it('cleans up when scene construction or drawing fails', () => {
    const h = harness();
    const r = createWorldMapRenderer({
      environment: h.environment,
      adapter: () => {
        throw new Error('scene failure');
      },
    });
    r.mount(h.host);
    expect(r.getState()).toBe('error');
    expect(h.backend.dispose).toHaveBeenCalledOnce();
    r.destroy();
    const h2 = harness();
    vi.mocked(h2.backend.render).mockImplementation(() => {
      throw new Error('draw');
    });
    const r2 = createWorldMapRenderer({ environment: h2.environment });
    r2.mount(h2.host);
    h2.step();
    expect(r2.getState()).toBe('error');
    expect(h2.pending()).toBe(0);
    r2.destroy();
  });
  it('releases TEST_ONLY geometry, materials and textures exactly once', () => {
    const h = harness();
    const scene = createTestOnlyScene();
    const geometry = scene.resources.geometries.map((g) => vi.spyOn(g, 'dispose'));
    const materials = scene.resources.materials.map((m) => vi.spyOn(m, 'dispose'));
    const textures = scene.resources.textures.map((t) => vi.spyOn(t, 'dispose'));
    const r = createWorldMapRenderer({ environment: h.environment, adapter: () => scene });
    r.mount(h.host);
    r.unmount();
    r.destroy();
    [...geometry, ...materials, ...textures].forEach((spy) => expect(spy).toHaveBeenCalledOnce());
  });
});

describe('CR-06c-B2: context loss releases the GPU side of the displayed terrain', () => {
  const smallGrid = {
    width: 2,
    height: 2,
    samples: new Float32Array([-1, 0, 1, 2]),
    spacingX: 2,
    spacingZ: 3,
    origin: [0, 0, 0] as [number, number, number],
    unit: 'local-display-unit' as const,
  };
  it('disposes geometry/material on every loss, keeps the terrain, and draws it again after restoration', () => {
    const h = harness();
    const r = createWorldMapRenderer({ environment: h.environment });
    r.mount(h.host);
    expect(r.setTerrain(smallGrid).state).toBe('ready');
    const geometryDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const materialDispose = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    for (let cycle = 1; cycle <= 3; cycle++) {
      h.backend.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      expect(geometryDispose).toHaveBeenCalledTimes(cycle);
      expect(materialDispose).toHaveBeenCalledTimes(cycle);
      expect(r.getTerrainStatus().state).toBe('ready'); // nothing was unloaded
      h.backend.canvas.dispatchEvent(new Event('webglcontextrestored'));
      expect(r.getState()).toBe('running');
      h.step();
    }
    expect(r.getDiagnostics().resources.geometries).toBe(0); // fake backend memory; ownership unchanged
    r.destroy();
    geometryDispose.mockRestore();
    materialDispose.mockRestore();
  });
});

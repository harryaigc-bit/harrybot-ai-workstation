/**
 * F01 Head Preview — controller lifecycle tests.
 *
 * WebGL is replaced by a fake renderer so the lifecycle (mount, resize, reset, replacement,
 * stale loads, unmount, disposal) is verified deterministically in the Node test environment.
 * The GLB used for the real-parse case is generated in memory (test fixture only).
 */

import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture, Vector3 } from 'three';
import type { AssetReadModelResponse } from '@hairuibo/ipc-contracts';
import { HeadPreviewController } from './head-preview-controller';
import type {
  PreviewContainer,
  PreviewControls,
  PreviewDependencies,
  PreviewRenderer,
  PreviewState,
} from './head-preview-controller';
import { loadPreviewModel, ModelLoadError } from './model-loader';
import type { LoadedPreviewModel } from './model-loader';

// ---- Fakes ----

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeContainer(width = 640, height = 480): PreviewContainer & { children: unknown[] } {
  const children: unknown[] = [];
  return {
    children,
    clientWidth: width,
    clientHeight: height,
    appendChild: (node) => children.push(node),
    removeChild: (node) => children.splice(children.indexOf(node), 1),
    contains: (node) => children.includes(node),
  };
}

interface FakeRenderer extends PreviewRenderer {
  readonly setSize: ReturnType<typeof vi.fn>;
  readonly render: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
  readonly forceContextLoss: ReturnType<typeof vi.fn>;
}

function fakeRenderer(): FakeRenderer {
  return {
    domElement: { tagName: 'CANVAS' } as unknown as HTMLElement,
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
  };
}

interface FakeControls extends PreviewControls {
  readonly listeners: Set<() => void>;
  readonly update: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

function fakeControls(): FakeControls {
  const listeners = new Set<() => void>();
  return {
    listeners,
    target: new Vector3(),
    minDistance: 0,
    maxDistance: Infinity,
    update: vi.fn(() => false),
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    dispose: vi.fn(),
  };
}

function fakeModel(size = 1): LoadedPreviewModel & { dispose: ReturnType<typeof vi.fn> } {
  const mesh = new Mesh(new BoxGeometry(size, size, size), new MeshStandardMaterial());
  return { scene: mesh, dispose: vi.fn() };
}

const LOADED: AssetReadModelResponse = {
  status: 'loaded',
  bytes: new ArrayBuffer(8),
  resources: [],
};

it('deduplicates the same in-flight and already-loaded Asset without rebuilding renderer or scene', async () => {
  const read = deferred<AssetReadModelResponse>();
  const harness = createHarness({ readModel: vi.fn(() => read.promise) });
  const first = harness.controller.setAsset('same');
  const second = harness.controller.setAsset('same');
  expect(second).toBe(first);
  read.resolve(LOADED);
  await first;
  await harness.controller.setAsset('same');
  expect(harness.deps.readModel).toHaveBeenCalledTimes(1);
  expect(harness.deps.parseModel).toHaveBeenCalledTimes(1);
  expect(harness.renderers).toHaveLength(1);
  expect(harness.controller.attachedModelCount()).toBe(1);
  harness.controller.dispose();
});

interface Harness {
  readonly controller: HeadPreviewController;
  readonly container: ReturnType<typeof fakeContainer>;
  readonly renderers: FakeRenderer[];
  readonly controls: FakeControls[];
  readonly states: PreviewState[];
  readonly frames: Map<number, () => void>;
  readonly cancelFrame: ReturnType<typeof vi.fn>;
  readonly stopObserving: ReturnType<typeof vi.fn>;
  readonly deps: PreviewDependencies;
  resizeTo(width: number, height: number): void;
  flushFrames(): void;
}

function createHarness(overrides: Partial<PreviewDependencies> = {}): Harness {
  const container = fakeContainer();
  const renderers: FakeRenderer[] = [];
  const controls: FakeControls[] = [];
  const states: PreviewState[] = [];
  const frames = new Map<number, () => void>();
  let nextFrame = 1;
  let onResize: ((width: number, height: number) => void) | null = null;
  const stopObserving = vi.fn();
  const cancelFrame = vi.fn((handle: number) => {
    frames.delete(handle);
  });
  const deps: PreviewDependencies = {
    createRenderer: () => {
      const renderer = fakeRenderer();
      renderers.push(renderer);
      return renderer;
    },
    createControls: () => {
      const control = fakeControls();
      controls.push(control);
      return control;
    },
    readModel: vi.fn(() => Promise.resolve(LOADED)),
    parseModel: vi.fn(() => Promise.resolve(fakeModel())),
    requestFrame: (callback) => {
      const handle = nextFrame++;
      frames.set(handle, callback);
      return handle;
    },
    cancelFrame,
    observeResize: (_container, callback) => {
      onResize = callback;
      return stopObserving;
    },
    ...overrides,
  };
  const controller = new HeadPreviewController(container, (state) => states.push(state), deps);
  return {
    controller,
    container,
    renderers,
    controls,
    states,
    frames,
    cancelFrame,
    stopObserving,
    deps,
    resizeTo: (width, height) => onResize?.(width, height),
    flushFrames: () => {
      for (let guard = 0; guard < 10 && frames.size > 0; guard++) {
        const pending = [...frames.entries()];
        frames.clear();
        for (const [, callback] of pending) {
          callback();
        }
      }
    },
  };
}

// ---- Tests ----

describe('HeadPreviewController lifecycle', () => {
  it('mounts one renderer, sizes it to the container and starts idle', () => {
    const h = createHarness();
    expect(h.renderers).toHaveLength(1);
    expect(h.container.children).toEqual([h.renderers[0]!.domElement]);
    expect(h.renderers[0]!.setSize).toHaveBeenCalledWith(640, 480, false);
    expect(h.controller.getState()).toEqual({ status: 'idle' });
    expect(h.controls[0]!.listeners.size).toBe(1);
  });

  it('resizes the renderer and camera from the resize observer and ignores zero sizes', () => {
    const h = createHarness();
    h.resizeTo(800, 400);
    expect(h.renderers[0]!.setSize).toHaveBeenLastCalledWith(800, 400, false);
    const calls = h.renderers[0]!.setSize.mock.calls.length;
    h.resizeTo(0, 400);
    expect(h.renderers[0]!.setSize.mock.calls.length).toBe(calls);
    h.flushFrames();
    expect(h.renderers[0]!.render).toHaveBeenCalled();
  });

  it('loads a model, attaches it once and renders on demand', async () => {
    const h = createHarness();
    await h.controller.setAsset('asset-a');
    expect(h.states.map((s) => s.status)).toEqual(['loading', 'loaded']);
    expect(h.controller.attachedModelCount()).toBe(1);
    expect(h.deps.readModel).toHaveBeenCalledWith('asset-a');
    h.flushFrames();
    expect(h.renderers[0]!.render).toHaveBeenCalled();
    expect(h.frames.size).toBe(0);
  });

  it('keeps one renderer across repeated asset changes (no Scene/Renderer re-creation)', async () => {
    const h = createHarness();
    await h.controller.setAsset('asset-a');
    await h.controller.setAsset('asset-b');
    await h.controller.setAsset(null);
    await h.controller.setAsset('asset-c');
    expect(h.renderers).toHaveLength(1);
    expect(h.controls).toHaveLength(1);
    expect(h.controller.hasRenderer()).toBe(true);
  });

  it('resets the view to the framing computed for the model', async () => {
    const h = createHarness({ parseModel: () => Promise.resolve(fakeModel(2)) });
    await h.controller.setAsset('asset-a');
    const control = h.controls[0]!;
    const homeTarget = control.target.clone();
    control.target.set(5, 5, 5);
    h.controller.resetView();
    expect(control.target.equals(homeTarget)).toBe(true);
    expect(control.update).toHaveBeenCalled();
    expect(control.maxDistance).toBeGreaterThan(control.minDistance);
  });

  it('frames a head at its eye height instead of looking up from the neck', async () => {
    const scene = new Group();
    scene.add(fakeModel().scene);
    for (const [side, x] of [
      ['L', 0.2],
      ['R', -0.2],
    ] as const) {
      const pivot = new Group();
      pivot.name = `FACS_EyePivot_${side}`;
      pivot.position.set(x, 0.3, 0.2);
      scene.add(pivot);
    }
    const h = createHarness({ parseModel: async () => ({ scene, dispose: vi.fn() }) });
    await h.controller.setAsset('head');
    expect(h.controller.getCameraState().position[1]).toBeCloseTo(0.3, 8);
    expect(h.controller.getCameraState().target[1]).toBeCloseTo(0.3, 8);
    h.controller.dispose();
  });

  it('orbits the preset views at the same distance around the model', async () => {
    const h = createHarness({ parseModel: () => Promise.resolve(fakeModel(2)) });
    await h.controller.setAsset('head');
    const front = h.controller.getCameraState();
    h.controller.setViewPreset(90);
    const side = h.controller.getCameraState();
    expect(side.target).toEqual(front.target);
    expect(side.position[0] - side.target[0]).toBeCloseTo(front.position[2] - front.target[2]);
    expect(side.position[2]).toBeCloseTo(side.target[2]);
    h.controller.setViewPreset(180);
    const back = h.controller.getCameraState();
    expect(back.target).toEqual(front.target);
    expect(back.position[0]).toBeCloseTo(back.target[0]);
    expect(back.position[2] - back.target[2]).toBeCloseTo(front.target[2] - front.position[2]);
    h.controller.setViewPreset(0);
    expect(h.controller.getCameraState()).toEqual(front);
    h.controller.dispose();
  });

  it('retains the studio environment across model changes and disposes it once', async () => {
    const texture = new Texture();
    const dispose = vi.fn();
    const createEnvironment = vi.fn(() => ({ texture, dispose }));
    const h = createHarness({ createEnvironment });
    await h.controller.setAsset('first');
    await h.controller.setAsset('second');
    h.flushFrames();
    expect(createEnvironment).toHaveBeenCalledTimes(1);
    expect(h.renderers[0]!.render.mock.lastCall?.[0].environment).toBe(texture);
    expect(dispose).not.toHaveBeenCalled();
    h.controller.dispose();
    h.controller.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('disposes the previous model when replacing it', async () => {
    const modelA = fakeModel();
    const modelB = fakeModel();
    const h = createHarness({
      parseModel: vi
        .fn()
        .mockImplementationOnce(() => Promise.resolve(modelA))
        .mockImplementationOnce(() => Promise.resolve(modelB)),
    });
    await h.controller.setAsset('asset-a');
    await h.controller.setAsset('asset-b');
    expect(modelA.dispose).toHaveBeenCalledTimes(1);
    expect(modelB.dispose).not.toHaveBeenCalled();
    expect(h.controller.attachedModelCount()).toBe(1);
  });

  it('never lets a stale load overwrite a newer asset', async () => {
    const slowA = deferred<LoadedPreviewModel>();
    const parsingA = deferred<void>();
    const modelA = fakeModel();
    const modelB = fakeModel();
    const h = createHarness({
      readModel: (assetId) =>
        Promise.resolve({
          status: 'loaded',
          bytes: new ArrayBuffer(assetId === 'asset-a' ? 1 : 2),
          resources: [],
        }),
      parseModel: (content) => {
        if (content.bytes.byteLength === 1) {
          parsingA.resolve();
          return slowA.promise;
        }
        return Promise.resolve(modelB);
      },
    });
    const loadA = h.controller.setAsset('asset-a');
    await parsingA.promise; // A is now inside the (slow) glTF parse
    await h.controller.setAsset('asset-b');
    expect(h.controller.getState()).toEqual({ status: 'loaded' });

    slowA.resolve(modelA);
    await loadA;
    expect(modelA.dispose).toHaveBeenCalledTimes(1);
    expect(modelB.dispose).not.toHaveBeenCalled();
    expect(h.controller.attachedModelCount()).toBe(1);
    expect(h.controller.getState()).toEqual({ status: 'loaded' });
  });

  it('drops a stale read error for a replaced asset', async () => {
    const slowRead = deferred<AssetReadModelResponse>();
    const h = createHarness({
      readModel: vi
        .fn()
        .mockImplementationOnce(() => slowRead.promise)
        .mockImplementationOnce(() => Promise.resolve(LOADED)),
    });
    const loadA = h.controller.setAsset('asset-a');
    await h.controller.setAsset('asset-b');
    slowRead.resolve({ status: 'missing-asset' });
    await loadA;
    expect(h.controller.getState()).toEqual({ status: 'loaded' });
  });

  it('disposes a load that completes after unmount and never touches the destroyed scene', async () => {
    const slow = deferred<LoadedPreviewModel>();
    const parsing = deferred<void>();
    const model = fakeModel();
    const h = createHarness({
      parseModel: () => {
        parsing.resolve();
        return slow.promise;
      },
    });
    const pending = h.controller.setAsset('asset-a');
    await parsing.promise;
    h.controller.dispose();
    const statesAtDispose = h.states.length;

    slow.resolve(model);
    await pending;
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(h.controller.attachedModelCount()).toBe(0);
    expect(h.states.length).toBe(statesAtDispose);
    expect(h.frames.size).toBe(0);
  });

  it('skips parsing when unmounted while the Main read is still in flight', async () => {
    const slowRead = deferred<AssetReadModelResponse>();
    const h = createHarness({ readModel: () => slowRead.promise });
    const pending = h.controller.setAsset('asset-a');
    h.controller.dispose();
    slowRead.resolve(LOADED);
    await pending;
    expect(h.deps.parseModel).not.toHaveBeenCalled();
    expect(h.controller.attachedModelCount()).toBe(0);
  });

  it('releases renderer, context, controls, listeners, observer, frame and model on unmount', async () => {
    const model = fakeModel();
    const h = createHarness({ parseModel: () => Promise.resolve(model) });
    await h.controller.setAsset('asset-a');
    h.resizeTo(300, 300); // leaves a frame pending
    expect(h.frames.size).toBe(1);

    h.controller.dispose();
    h.controller.dispose(); // idempotent

    const renderer = h.renderers[0]!;
    const control = h.controls[0]!;
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(h.container.children).toEqual([]);
    expect(control.dispose).toHaveBeenCalledTimes(1);
    expect(control.listeners.size).toBe(0);
    expect(h.stopObserving).toHaveBeenCalledTimes(1);
    expect(h.cancelFrame).toHaveBeenCalledTimes(1);
    expect(h.frames.size).toBe(0);
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(h.controller.hasRenderer()).toBe(false);

    await h.controller.setAsset('asset-b');
    expect(h.deps.readModel).toHaveBeenCalledTimes(1);
  });

  it('does not accumulate renderers or listeners over repeated mount/unmount', async () => {
    const renderers: FakeRenderer[] = [];
    const controls: FakeControls[] = [];
    const models: ReturnType<typeof fakeModel>[] = [];
    for (let round = 0; round < 5; round++) {
      const h = createHarness({
        parseModel: () => {
          const model = fakeModel();
          models.push(model);
          return Promise.resolve(model);
        },
      });
      await h.controller.setAsset('asset-a');
      h.controller.dispose();
      renderers.push(...h.renderers);
      controls.push(...h.controls);
    }
    expect(renderers).toHaveLength(5);
    expect(renderers.every((r) => r.dispose.mock.calls.length === 1)).toBe(true);
    expect(renderers.every((r) => r.forceContextLoss.mock.calls.length === 1)).toBe(true);
    expect(controls.every((c) => c.listeners.size === 0 && c.dispose.mock.calls.length === 1)).toBe(
      true,
    );
    expect(models.every((m) => m.dispose.mock.calls.length === 1)).toBe(true);
  });
});

describe('HeadPreviewController error states', () => {
  it.each([
    'missing-asset',
    'unsupported-asset',
    'invalid-model',
    'missing-resource',
    'rejected-resource',
  ] as const)('reports %s from the Main boundary without crashing', async (status) => {
    const h = createHarness({ readModel: () => Promise.resolve({ status }) });
    await h.controller.setAsset('asset-a');
    const state = h.controller.getState();
    expect(state.status).toBe('error');
    if (state.status === 'error') {
      expect(state.errorKind).toBe(status);
      expect(state.message).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//);
    }
    expect(h.controller.attachedModelCount()).toBe(0);
  });

  it('reports glTF parse failures', async () => {
    const h = createHarness({
      parseModel: () => Promise.reject(new ModelLoadError('parse-failure', 'bad')),
    });
    await h.controller.setAsset('asset-a');
    expect(h.controller.getState()).toMatchObject({ status: 'error', errorKind: 'parse-failure' });
  });

  it('reports unexpected IPC failures as unknown', async () => {
    const h = createHarness({ readModel: () => Promise.reject(new Error('C:\\secret\\path')) });
    await h.controller.setAsset('asset-a');
    const state = h.controller.getState();
    expect(state).toMatchObject({ status: 'error', errorKind: 'unknown' });
    expect(JSON.stringify(state)).not.toContain('secret');
  });

  it('reports renderer initialization failure and stays safe to use and dispose', async () => {
    const h = createHarness({
      createRenderer: () => {
        throw new Error('Error creating WebGL context.');
      },
    });
    expect(h.controller.getState()).toMatchObject({ status: 'error', errorKind: 'renderer-init' });
    await h.controller.setAsset('asset-a');
    expect(h.deps.readModel).not.toHaveBeenCalled();
    h.controller.resetView();
    h.controller.resize(100, 100);
    h.controller.dispose();
    expect(h.container.children).toEqual([]);
  });

  it('releases the renderer when controls creation fails', () => {
    const renderer = fakeRenderer();
    const h = createHarness({
      createRenderer: () => renderer,
      createControls: () => {
        throw new Error('controls failed');
      },
    });
    expect(h.controller.getState()).toMatchObject({ errorKind: 'renderer-init' });
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(h.controller.hasRenderer()).toBe(false);
  });
});

describe('HeadPreviewController with the real glTF loader', () => {
  function triangleGlb(): ArrayBuffer {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const json = new TextEncoder().encode(
      JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        buffers: [{ byteLength: 36 }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
        accessors: [
          {
            bufferView: 0,
            componentType: 5126,
            count: 3,
            type: 'VEC3',
            min: [0, 0, 0],
            max: [1, 1, 0],
          },
        ],
      }),
    );
    const length = Math.ceil(json.length / 4) * 4;
    const bytes = new ArrayBuffer(28 + length + positions.byteLength);
    const view = new DataView(bytes);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, bytes.byteLength, true);
    view.setUint32(12, length, true);
    view.setUint32(16, 0x4e4f534a, true);
    new Uint8Array(bytes, 20, length).fill(32);
    new Uint8Array(bytes, 20, json.length).set(json);
    view.setUint32(20 + length, positions.byteLength, true);
    view.setUint32(24 + length, 0x004e4942, true);
    new Uint8Array(bytes, 28 + length).set(new Uint8Array(positions.buffer));
    return bytes;
  }

  it('parses a GLB, frames it and releases its GPU resources on replacement', async () => {
    const h = createHarness({
      readModel: () => Promise.resolve({ status: 'loaded', bytes: triangleGlb(), resources: [] }),
      parseModel: loadPreviewModel,
    });
    await h.controller.setAsset('asset-a');
    expect(h.controller.getState()).toEqual({ status: 'loaded' });
    const target = h.controls[0]!.target;
    expect(target.x).toBeCloseTo(0.5);
    expect(target.y).toBeCloseTo(0.5);

    await h.controller.setAsset(null);
    expect(h.controller.attachedModelCount()).toBe(0);
    expect(h.controller.getState()).toEqual({ status: 'idle' });
    h.controller.dispose();
  });
});

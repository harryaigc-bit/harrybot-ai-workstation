// @vitest-environment jsdom
/**
 * CR-07: the host shows and edits the shared spatial draft in the sealed renderer while keeping every
 * CR-06c guarantee (session guard first, fail-closed gate, recreation, lifecycle cleanup).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  SpatialDisplayObject,
  SpatialEditHandlers,
  SpatialHostBinding,
  SpatialHostSnapshot,
} from '../world-map-3d/spatial-types';
import { PreviewHost } from './previewHost';
import {
  createFakeApi,
  createFakeEnvironment,
  installLayout,
  type FakeApi,
} from './testing/hostTestKit';

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const obj = (id: string, x = 0, y = 0): SpatialDisplayObject => ({
  id,
  depth: 0,
  shape: 'BOX',
  color: '#8b6f47',
  opacity: 1,
  size: [6, 6, 4],
  world: { r: I3, t: [x, y, 0] },
  worldYaw: 0,
});

interface Fake {
  binding: SpatialHostBinding;
  set(patch: Partial<SpatialHostSnapshot>): void;
  handlers: { [K in keyof SpatialEditHandlers]: ReturnType<typeof vi.fn> };
  listeners: Set<() => void>;
}
function fakeBinding(initial: Partial<SpatialHostSnapshot> = {}): Fake {
  let snapshot: SpatialHostSnapshot = {
    objects: [obj('a')],
    selectedId: null,
    tool: 'select',
    editable: true,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const handlers = { select: vi.fn(), move: vi.fn(), rotate: vi.fn(), scale: vi.fn() };
  return {
    binding: {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      getSnapshot: () => snapshot,
      handlers: handlers,
    },
    set: (patch) => {
      snapshot = { ...snapshot, ...patch };
      [...listeners].forEach((l) => l());
    },
    handlers,
    listeners,
  };
}

const hosts: PreviewHost[] = [];
let restoreLayout: () => void;
beforeEach(() => {
  document.body.replaceChildren();
  restoreLayout = installLayout();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    x: 0,
    y: 0,
  } as DOMRect);
  Object.assign(HTMLCanvasElement.prototype, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => false),
  });
});
afterEach(() => {
  hosts.splice(0).forEach((h) => h.dispose());
  restoreLayout();
  vi.restoreAllMocks();
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  delete proto['setPointerCapture'];
  delete proto['releasePointerCapture'];
  delete proto['hasPointerCapture'];
});

interface Setup {
  host: PreviewHost;
  fake: FakeApi;
  env: ReturnType<typeof createFakeEnvironment>;
  element: HTMLElement;
  clock: { t: number };
  spatial: Fake;
}
function setup(spatial: Fake): Setup {
  const clock = { t: 1_000_000 };
  const env = createFakeEnvironment();
  const fake = createFakeApi();
  const element = document.createElement('div');
  document.body.append(element);
  const host = new PreviewHost({
    api: fake.api,
    element,
    createRenderer: env.createRenderer,
    sessionPollMs: 1_000_000,
    rendererPollMs: 10,
    now: () => clock.t,
    spatial: spatial.binding,
  });
  hosts.push(host);
  return { host, fake, env, element, clock, spatial };
}
const press = (s: Setup, x: number, y: number): MouseEvent => {
  const canvas = s.env.backends.at(-1)!.canvas;
  const e = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  });
  canvas.dispatchEvent(e);
  return e;
};
const waitFor = (fn: () => void): Promise<void> => vi.waitFor(fn, { timeout: 4000 });
async function noTerrain(s: Setup): Promise<void> {
  s.host.setIdentity('p1', 'm3');
  await waitFor(() => expect(s.host.getSnapshot().status).toBe('no-terrain'));
}
async function ready(s: Setup): Promise<void> {
  s.host.setIdentity('p1', 'm1');
  await waitFor(() => expect(s.host.getSnapshot().status).toBe('ready'));
}
const renderer = (s: Setup) => s.env.renderers.at(-1)!;

describe('spatial objects in the host', () => {
  it('shows the draft on a map WITHOUT terrain and frames it once', async () => {
    const s = setup(fakeBinding({ objects: [obj('a', 300, 200)] }));
    await noTerrain(s);
    expect(renderer(s).getSpatialDiagnostics().objects).toBe(1);
    const cam = renderer(s).getCameraState();
    expect(cam.target[0]).toBeCloseTo(300, 3); // framed: east
    expect(cam.target[2]).toBeCloseTo(-200, 3); // north is display -Z
    // the user moves the camera: a later change does not steal it back
    renderer(s).setCameraState({ position: [0, 50, 50], target: [0, 0, 0] });
    s.spatial.set({ objects: [obj('a', 300, 200), obj('b', 10, 10)] });
    expect(renderer(s).getSpatialDiagnostics().objects).toBe(2);
    expect(renderer(s).getCameraState().target).toEqual([0, 0, 0]);
  });

  it('follows the draft: objects, selection and removal; the same object list is not re-synced needlessly', async () => {
    const s = setup(fakeBinding());
    await noTerrain(s);
    const sync = vi.spyOn(renderer(s), 'setSpatialObjects');
    s.spatial.set({ selectedId: 'a' });
    expect(renderer(s).getSpatialDiagnostics().selectedId).toBe('a');
    expect(sync).not.toHaveBeenCalled();
    s.spatial.set({ objects: [] });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(renderer(s).getSpatialDiagnostics()).toMatchObject({ objects: 0, selectedId: null });
  });

  it('uses the terrain display origin so objects and terrain share one frame', async () => {
    const s = setup(fakeBinding());
    await ready(s);
    const origin = vi.spyOn(renderer(s), 'setSpatialObjects');
    s.spatial.set({ objects: [obj('a', 1, 1)] });
    const used = origin.mock.calls.at(-1)![1];
    expect(Number.isFinite(used.east) && Number.isFinite(used.north)).toBe(true);
    expect(s.host.getSnapshot().hasTerrain).toBe(true);
  });

  it('direct manipulation reaches the draft handlers on a fresh session', async () => {
    const s = setup(fakeBinding());
    await noTerrain(s);
    const p = renderer(s).getSpatialScreenPoint('a')!;
    press(s, p.x, p.y);
    expect(s.spatial.handlers.select).toHaveBeenCalledWith('a');
  });

  it('CR-06c guard stays first: with terrain shown and a stale session, a press never selects', async () => {
    const s = setup(fakeBinding());
    await ready(s);
    renderer(s).setCameraState({ position: [0, 60, 5], target: [0, 0, 0] });
    s.clock.t += 60_000; // verification is now stale
    s.fake.setContext({ projectId: 'p1', sessionId: 's1' });
    const p = renderer(s).getSpatialScreenPoint('a')!;
    const held = press(s, p.x, p.y);
    expect(held.defaultPrevented).toBe(true);
    expect(s.spatial.handlers.select).not.toHaveBeenCalled();
    await waitFor(() => expect(s.fake.calls.getCurrentProjectContext).toBeGreaterThan(1));
    s.clock.t += 10; // the check verified the session just now
    await vi.waitFor(() => {
      press(s, p.x, p.y);
      expect(s.spatial.handlers.select).toHaveBeenCalledWith('a');
    });
  });

  it('recreation re-attaches the editor AFTER the guard and keeps the objects', async () => {
    const s = setup(fakeBinding());
    await ready(s);
    s.host.recreate();
    await waitFor(() => expect(s.host.getSnapshot().rendererInstance).toBe(2));
    await waitFor(() => expect(s.host.getSnapshot().status).toBe('ready'));
    expect(s.env.renderers).toHaveLength(2);
    expect(renderer(s).getSpatialDiagnostics().objects).toBe(1);
    renderer(s).setCameraState({ position: [0, 60, 5], target: [0, 0, 0] });
    s.clock.t += 60_000;
    const p = renderer(s).getSpatialScreenPoint('a')!;
    press(s, p.x, p.y);
    expect(s.spatial.handlers.select).not.toHaveBeenCalled(); // still guarded
  });

  it('context loss keeps the objects and they work again after restoration', async () => {
    const s = setup(fakeBinding());
    await noTerrain(s);
    s.env.loseContext();
    await waitFor(() => expect(s.host.getSnapshot().rendererState).toBe('context-lost'));
    expect(renderer(s).getSpatialDiagnostics().objects).toBe(1);
    s.env.restoreContext();
    await waitFor(() => expect(s.host.getSnapshot().rendererState).not.toBe('context-lost'));
    renderer(s).setCameraState({ position: [0, 60, 5], target: [0, 0, 0] });
    const p = renderer(s).getSpatialScreenPoint('a')!;
    press(s, p.x, p.y);
    expect(s.spatial.handlers.select).toHaveBeenCalledWith('a');
  });

  it('a read-only / unloaded draft is shown but takes no edits; session gate also stops editing', async () => {
    const s = setup(fakeBinding({ editable: false }));
    await noTerrain(s);
    renderer(s).setCameraState({ position: [0, 60, 5], target: [0, 0, 0] });
    const p = renderer(s).getSpatialScreenPoint('a')!;
    press(s, p.x, p.y);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: p.x + 60, clientY: p.y }));
    expect(s.spatial.handlers.move).not.toHaveBeenCalled();
    s.fake.setContext(null);
    s.spatial.set({ editable: true });
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(s.host.getSnapshot().status).toBe('gate'));
    press(s, p.x, p.y);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: p.x + 60, clientY: p.y }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: p.x + 60, clientY: p.y }));
    expect(s.spatial.handlers.move).not.toHaveBeenCalled();
  });

  it('dispose removes the subscription and every spatial resource', async () => {
    const s = setup(fakeBinding());
    await noTerrain(s);
    const r = renderer(s);
    expect(s.spatial.listeners.size).toBe(1);
    s.host.dispose();
    expect(s.spatial.listeners.size).toBe(0);
    expect(r.getState()).toBe('destroyed');
    s.spatial.set({ objects: [obj('z')] }); // nothing listens any more; must not throw
  });

  it('a host without a binding behaves exactly as before (no spatial listeners, nothing drawn)', async () => {
    const env = createFakeEnvironment();
    const fake = createFakeApi();
    const element = document.createElement('div');
    document.body.append(element);
    const host = new PreviewHost({ api: fake.api, element, createRenderer: env.createRenderer });
    hosts.push(host);
    host.setIdentity('p1', 'm3');
    await waitFor(() => expect(host.getSnapshot().status).toBe('no-terrain'));
    expect(env.renderers[0]!.getSpatialDiagnostics().objects).toBe(0);
  });
});

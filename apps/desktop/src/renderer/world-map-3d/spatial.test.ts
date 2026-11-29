// @vitest-environment jsdom
/**
 * CR-07 engine: SpatialLayer (display frame, resources, picking, GPU release) and SpatialInteraction
 * (direct manipulation with the real camera and ray casting), inside the real renderer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  BufferGeometry,
  MeshStandardMaterial,
  type Mesh,
  Raycaster,
  Vector3,
} from 'three';
import { createWorldMapRenderer } from './renderer';
import { SpatialLayer } from './spatial-layer';
import type { RenderBackend, RendererEnvironment } from './runtime';
import type { SpatialDisplayObject, SpatialEditHandlers } from './spatial-types';
import type { WorldMapRenderer } from './types';

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;
function rotZ(deg: number): number[] {
  const c = Math.cos((deg * Math.PI) / 180),
    s = Math.sin((deg * Math.PI) / 180);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}
const obj = (id: string, over: Partial<SpatialDisplayObject> = {}): SpatialDisplayObject => ({
  id,
  depth: 0,
  shape: 'BOX',
  color: '#8b6f47',
  opacity: 1,
  size: [4, 4, 3],
  world: { r: [...I3], t: [0, 0, 0] },
  worldYaw: 0,
  ...over,
});
const ORIGIN0 = { east: 0, north: 0, elevation: 0 };

function harness(): {
  host: HTMLDivElement;
  backend: RenderBackend;
  environment: RendererEnvironment;
  step: () => void;
} {
  const host = document.createElement('div');
  document.body.append(host);
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    x: 0,
    y: 0,
  } as DOMRect);
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    x: 0,
    y: 0,
  } as DOMRect);
  // jsdom has no pointer capture; the real OrbitControls calls it on press
  Object.assign(canvas, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => false),
  });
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
    requestFrame: (cb) => {
      frames.set(++next, cb);
      return next;
    },
    cancelFrame: (id) => void frames.delete(id),
    observeSize: () => vi.fn(),
    pixelRatio: () => 1,
  };
  return {
    host,
    backend,
    environment,
    step: () => {
      const [id, cb] = [...frames][0] ?? [];
      if (id !== undefined && cb) {
        frames.delete(id);
        cb(0);
      }
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('SpatialLayer: frames, resources, picking', () => {
  it('converts the map frame (east, north, up) to the display frame with the display origin', () => {
    const layer = new SpatialLayer();
    layer.sync([obj('a', { world: { r: [...I3], t: [110, 40, 5] } })], {
      east: 100,
      north: 50,
      elevation: 2,
    });
    const p = layer.originOf('a')!;
    expect([p.x, p.y, p.z]).toEqual([10, 3, 10]); // (110-100, 5-2, 50-40)
    layer.dispose();
  });

  it('rotation: map yaw 90 turns the local east axis toward north, which is display -Z', () => {
    const layer = new SpatialLayer();
    layer.sync([obj('a', { world: { r: rotZ(90), t: [0, 0, 0] } })], ORIGIN0);
    const group = layer.root.children[0]!;
    group.updateMatrixWorld(true);
    const east = new Vector3(1, 0, 0).transformDirection(group.matrixWorld);
    expect(east.x).toBeCloseTo(0, 6);
    expect(east.z).toBeCloseTo(-1, 6);
    const up = new Vector3(0, 1, 0).transformDirection(group.matrixWorld);
    expect(up.y).toBeCloseTo(1, 6); // yaw never tips the object
    layer.dispose();
  });

  it('keeps a stable set of meshes/materials and does not rebuild unchanged objects', () => {
    const layer = new SpatialLayer();
    const river = obj('r', {
      shape: 'PATH',
      pathPoints: [
        { x: -5, y: 0 },
        { x: 5, y: 2 },
      ],
      pathWidth: 3,
      size: [10, 2, 0.5],
    });
    layer.sync(
      [obj('a'), obj('b', { shape: 'CYLINDER' }), obj('c', { shape: 'ROOM_SHELL' }), river],
      ORIGIN0,
    );
    expect(layer.diagnostics()).toMatchObject({
      objects: 4,
      meshes: 1 + 1 + 4 + 1,
      ownedGeometries: 1,
      materials: 4,
    });
    const ribbonOf = (): BufferGeometry =>
      (layer.root.children.find((g) => g.name === 'SPATIAL_r')!.children[0] as unknown as Mesh)
        .geometry;
    const ribbon = ribbonOf();
    layer.sync(
      [obj('a'), obj('b', { shape: 'CYLINDER' }), obj('c', { shape: 'ROOM_SHELL' }), river],
      ORIGIN0,
    );
    expect(ribbonOf()).toBe(ribbon);
    layer.dispose();
  });

  it('removing objects and replacing a river path release their resources (no leak across scene changes)', () => {
    const layer = new SpatialLayer();
    const matDispose = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const river = obj('r', {
      shape: 'PATH',
      pathPoints: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
      ],
      pathWidth: 3,
      size: [5, 0.01, 0.5],
    });
    layer.sync([obj('a'), obj('b'), river], ORIGIN0);
    layer.sync(
      [
        obj('a'),
        {
          ...river,
          pathPoints: [
            { x: 0, y: 0 },
            { x: 8, y: 3 },
          ],
          size: [8, 3, 0.5],
        },
      ],
      ORIGIN0,
    ); // b removed, river path replaced
    expect(layer.diagnostics()).toMatchObject({ objects: 2, ownedGeometries: 1, materials: 2 });
    expect(matDispose).toHaveBeenCalledTimes(1); // b's material
    expect(geoDispose).toHaveBeenCalledTimes(1); // the old river ribbon
    layer.sync([], ORIGIN0);
    expect(layer.diagnostics()).toMatchObject({
      objects: 0,
      meshes: 0,
      ownedGeometries: 0,
      materials: 0,
    });
    expect(matDispose).toHaveBeenCalledTimes(3);
    layer.dispose();
    layer.dispose(); // idempotent
  });

  it('never draws objects with non-finite numbers', () => {
    const layer = new SpatialLayer();
    layer.sync(
      [
        obj('ok'),
        obj('bad', { world: { r: [...I3], t: [Number.NaN, 0, 0] } }),
        obj('bad2', { size: [0, 1, 1] }),
      ],
      ORIGIN0,
    );
    expect(layer.diagnostics().objects).toBe(1);
    layer.dispose();
  });

  it('picking prefers the most specific object: furniture inside a translucent building and room', () => {
    const layer = new SpatialLayer();
    layer.sync(
      [
        obj('building', { depth: 0, size: [20, 20, 10], opacity: 0.3 }),
        obj('room', {
          depth: 2,
          shape: 'ROOM_SHELL',
          size: [8, 8, 3],
          world: { r: [...I3], t: [0, 0, 0] },
        }),
        obj('chair', { depth: 3, size: [1, 1, 1], world: { r: [...I3], t: [0, 0, 0] } }),
      ],
      ORIGIN0,
    );
    layer.root.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(0, 30, 0), new Vector3(0, -1, 0));
    expect(layer.pick(ray)).toBe('chair'); // the building's roof is nearer but the chair is more specific
    const miss = new Raycaster(new Vector3(7, 30, 0), new Vector3(0, -1, 0));
    expect(layer.pick(miss)).toBe('building');
    const none = new Raycaster(new Vector3(50, 30, 0), new Vector3(0, -1, 0));
    expect(layer.pick(none)).toBeNull();
    layer.dispose();
  });

  it('selection feedback: one outline follows the selection, is never pickable, and clears on delete', () => {
    const layer = new SpatialLayer();
    layer.sync([obj('a'), obj('b', { world: { r: [...I3], t: [20, 0, 0] } })], ORIGIN0);
    layer.setSelection('a');
    const outline = layer.root.getObjectByName('SPATIAL_SELECTION')!;
    expect(outline.visible).toBe(true);
    expect(outline.parent!.name).toBe('SPATIAL_a');
    layer.setSelection('b');
    expect(outline.parent!.name).toBe('SPATIAL_b');
    layer.root.updateMatrixWorld(true);
    expect(layer.pick(new Raycaster(new Vector3(20, 10, 0), new Vector3(0, -1, 0)))).toBe('b');
    layer.sync([obj('a')], ORIGIN0); // b deleted
    expect(layer.diagnostics().selectedId).toBeNull();
    expect(outline.visible).toBe(false);
    layer.dispose();
  });

  it('releaseGpu disposes the GPU side but keeps every object; the layer still draws and picks afterwards', () => {
    const layer = new SpatialLayer();
    layer.sync([obj('a'), obj('b', { shape: 'CONE' })], ORIGIN0);
    layer.setSelection('a');
    const geo = vi.spyOn(BoxGeometry.prototype, 'dispose');
    const mat = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    layer.releaseGpu();
    expect(geo).toHaveBeenCalled();
    expect(mat).toHaveBeenCalledTimes(2);
    expect(layer.diagnostics().objects).toBe(2);
    layer.root.updateMatrixWorld(true);
    expect(layer.pick(new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0)))).not.toBeNull();
    layer.dispose();
  });
});

describe('SpatialInteraction in the real renderer', () => {
  let h: ReturnType<typeof harness>;
  let renderer: WorldMapRenderer;
  let handlers: { [K in keyof SpatialEditHandlers]: ReturnType<typeof vi.fn> };
  const topDown = (): void => renderer.setCameraState({ position: [0, 40, 3], target: [0, 0, 0] });
  const ptr = (
    target: EventTarget,
    type: string,
    x: number,
    y: number,
    extra: MouseEventInit = {},
  ): MouseEvent => {
    const e = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      ...extra,
    });
    target.dispatchEvent(e);
    return e;
  };

  beforeEach(() => {
    h = harness();
    renderer = createWorldMapRenderer({ environment: h.environment });
    renderer.mount(h.host);
    handlers = { select: vi.fn(), move: vi.fn(), rotate: vi.fn(), scale: vi.fn() };
    renderer.setSpatialObjects([obj('a', { world: { r: [...I3], t: [0, 0, 0] } })], ORIGIN0);
    renderer.setSpatialEditing({
      tool: 'select',
      editable: true,
      handlers: handlers,
    });
    renderer.attachSpatialInput(h.host);
    topDown();
  });
  afterEach(() => renderer.destroy());

  it('pressing an object selects it and consumes the press (the orbit controls never see it)', () => {
    const seen = vi.fn();
    h.backend.canvas.addEventListener('pointerdown', seen);
    const p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    expect(handlers.select).toHaveBeenCalledWith('a');
    expect(seen).not.toHaveBeenCalled();
    ptr(window, 'pointerup', p.x, p.y);
    // empty space is left to the orbit controls
    ptr(h.backend.canvas, 'pointerdown', 20, 20);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a short click on empty space clears the selection; an orbit drag does not', () => {
    ptr(h.backend.canvas, 'pointerdown', 20, 20);
    ptr(window, 'pointerup', 22, 21);
    expect(handlers.select).toHaveBeenCalledWith(null);
    handlers.select.mockClear();
    ptr(h.backend.canvas, 'pointerdown', 20, 20);
    ptr(window, 'pointerup', 120, 80);
    expect(handlers.select).not.toHaveBeenCalled();
  });

  it('dragging moves on the horizontal plane through the object and reports WORLD MAP values (north = -display Z)', () => {
    const p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    ptr(window, 'pointermove', p.x + 100, p.y - 100); // right and UP on screen
    const last = handlers.move.mock.calls.at(-1)!;
    expect(last[0]).toBe('a');
    const m = last[1] as { x: number; y: number; z?: number };
    expect(m.x).toBeGreaterThan(3); // ~5.5 m east
    expect(m.x).toBeLessThan(8);
    expect(m.y).toBeGreaterThan(3); // up on screen is NORTH
    expect(m.y).toBeLessThan(8);
    expect(m.z).toBeUndefined(); // a horizontal move never touches the elevation
    ptr(window, 'pointerup', p.x + 100, p.y - 100);
    handlers.move.mockClear();
    ptr(window, 'pointermove', p.x + 200, p.y); // the drag ended: no more events
    expect(handlers.move).not.toHaveBeenCalled();
  });

  it('there is no jump: the first move reports (almost) the grab offset, not the object centre', () => {
    const p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x + 20, p.y + 10); // grab off-centre
    ptr(window, 'pointermove', p.x + 21, p.y + 10);
    const m = handlers.move.mock.calls[0]![1] as { x: number; y: number };
    expect(Math.abs(m.x)).toBeLessThan(0.2);
    expect(Math.abs(m.y)).toBeLessThan(0.2);
  });

  it('Ctrl+drag lifts (elevation only); the rotate tool reports world yaw (Shift snaps); the scale tool resizes', () => {
    renderer.setCameraState({ position: [0, 5, 30], target: [0, 1, 0] }); // side view for lifting
    let p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y, { ctrlKey: true });
    ptr(window, 'pointermove', p.x, p.y - 60);
    const lift = handlers.move.mock.calls.at(-1)![1] as { x?: number; y?: number; z: number };
    expect(lift.z).toBeGreaterThan(1);
    expect(lift.x).toBeUndefined();
    ptr(window, 'pointerup', p.x, p.y);
    topDown();
    renderer.setSpatialEditing({
      tool: 'rotate',
      editable: true,
      handlers: handlers,
    });
    p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x + 1, p.y);
    ptr(window, 'pointermove', p.x + 100, p.y); // same angle as the start: ~0°
    ptr(window, 'pointermove', p.x, p.y - 100, { shiftKey: true }); // a quarter turn counter-clockwise (north)
    expect(handlers.rotate.mock.calls.at(-1)![1]).toBeCloseTo(90, 5);
    ptr(window, 'pointerup', p.x, p.y);
    renderer.setSpatialEditing({
      tool: 'scale',
      editable: true,
      handlers: handlers,
    });
    ptr(h.backend.canvas, 'pointerdown', p.x + 20, p.y);
    ptr(window, 'pointermove', p.x + 40, p.y);
    const sc = handlers.scale.mock.calls.at(-1)![1] as { x: number; y: number; z: number };
    expect(sc.x).toBeGreaterThan(7); // 4 m doubled
    expect(sc.z).toBe(3); // height untouched without Shift
  });

  it('a read-only / non-editable viewport selects but never reports an edit', () => {
    renderer.setSpatialEditing({
      tool: 'select',
      editable: false,
      handlers: handlers,
    });
    const p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    ptr(window, 'pointermove', p.x + 80, p.y);
    expect(handlers.select).toHaveBeenCalledWith('a');
    expect(handlers.move).not.toHaveBeenCalled();
  });

  it('input the session guard already held back (defaultPrevented) never reaches the editor', () => {
    const guard = (e: Event): void => e.preventDefault();
    h.host.addEventListener('pointerdown', guard, true); // registered BEFORE the editor? no: the guard runs first only if registered first
    h.host.removeEventListener('pointerdown', guard, true);
    const guardFirst = document.createElement('div');
    document.body.append(guardFirst);
    const r2 = createWorldMapRenderer({ environment: h.environment });
    r2.mount(guardFirst);
    const hs = { select: vi.fn(), move: vi.fn(), rotate: vi.fn(), scale: vi.fn() };
    r2.setSpatialObjects([obj('a')], ORIGIN0);
    r2.setSpatialEditing({
      tool: 'select',
      editable: true,
      handlers: hs,
    });
    guardFirst.addEventListener('pointerdown', guard, true); // the host's guard registers first ...
    r2.attachSpatialInput(guardFirst); // ... the editor after it
    r2.setCameraState({ position: [0, 40, 3], target: [0, 0, 0] });
    const p = r2.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    expect(hs.select).not.toHaveBeenCalled();
    r2.destroy();
  });

  it('detaching stops all editing; destroying the renderer removes listeners and every spatial resource', () => {
    const detach = renderer.attachSpatialInput(h.host);
    detach();
    const p = renderer.getSpatialScreenPoint('a')!;
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    expect(handlers.select).not.toHaveBeenCalled();
    renderer.attachSpatialInput(h.host);
    expect(renderer.getSpatialDiagnostics().objects).toBe(1);
    renderer.destroy();
    expect(renderer.getSpatialDiagnostics()).toMatchObject({ objects: 0, meshes: 0, materials: 0 });
    ptr(h.backend.canvas, 'pointerdown', p.x, p.y);
    expect(handlers.select).not.toHaveBeenCalled();
  });

  it('context loss releases the GPU side of the spatial objects, keeps them, and they pick again after restoration', () => {
    const mat = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    h.backend.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(mat).toHaveBeenCalled();
    expect(renderer.getSpatialDiagnostics().objects).toBe(1);
    h.backend.canvas.dispatchEvent(new Event('webglcontextrestored'));
    h.step();
    topDown();
    const p = renderer.getSpatialScreenPoint('a')!;
    expect(renderer.pickSpatialAt(p.x, p.y)).toBe('a');
  });

  it('focusSpatialObject frames the object (display-only camera move); an unknown id is refused', () => {
    renderer.setSpatialObjects([obj('a', { world: { r: [...I3], t: [200, 100, 0] } })], ORIGIN0);
    renderer.focusSpatialObject('a');
    const cam = renderer.getCameraState();
    expect(cam.target[0]).toBeCloseTo(200, 3);
    expect(cam.target[2]).toBeCloseTo(-100, 3);
    expect(() => renderer.focusSpatialObject('nope')).toThrow();
  });

  it('spatial objects survive an unmount/mount of the same renderer (state is kept, the layer is rebuilt)', () => {
    renderer.unmount();
    expect(renderer.getSpatialDiagnostics().objects).toBe(0);
    const again = document.createElement('div');
    document.body.append(again);
    renderer.mount(again);
    expect(renderer.getSpatialDiagnostics().objects).toBe(1);
  });
});

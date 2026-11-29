import type { TerrainSessionToken } from '@hairuibo/shared-types';
import type { BrushSettings, MapPoint } from './terrain-brush';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import type { mountDirectPanel } from './direct-panel';
import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { Raycaster, Vector2 } from 'three';
import { displayOrigin } from './contour-settings';
import { pagedRayHit } from './paged-ray';
const isAborted = (signal: AbortSignal): boolean => signal.aborted;

export function unifiedPointerHit(
  document: AsyncPagedTerrain,
  two: Terrain2DView,
  three: Terrain3DView,
  view: 'two' | 'three',
  event: PointerEvent,
  signal: AbortSignal,
): Promise<MapPoint | null> {
  if (view === 'two') return Promise.resolve(two.point(event.clientX, event.clientY));
  const rect = three.canvas.getBoundingClientRect(),
    raycaster = new Raycaster();
  raycaster.setFromCamera(
    new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    ),
    three.camera,
  );
  const origin = displayOrigin(document);
  raycaster.ray.origin.x += origin.east;
  raycaster.ray.origin.z -= origin.north;
  return pagedRayHit(document, raycaster.ray, signal);
}

export function bindUnifiedPointers(options: {
  two: Terrain2DView;
  three: Terrain3DView;
  direct: ReturnType<typeof mountDirectPanel>;
  scenePoint: (point: MapPoint) => boolean;
  token: () => TerrainSessionToken;
  prepare: () => Promise<void>;
  wait: () => Promise<void>;
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  hit: (
    view: 'two' | 'three',
    event: PointerEvent,
    signal: AbortSignal,
  ) => Promise<MapPoint | null>;
  numeric: (point: MapPoint, height: number, signal?: AbortSignal) => Promise<unknown>;
  brush: (
    token: TerrainSessionToken,
    path: readonly MapPoint[],
    settings: BrushSettings,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  message: (message: string) => void;
  cancel: () => void;
  signal: AbortSignal;
}): () => void {
  const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;
  const mode = (): string => field('interaction').value;
  const settings = (): BrushSettings => ({
    kind: field('brush').value as BrushSettings['kind'],
    radius: Number(field('radius').value),
    strength: Number(field('strength').value),
    height: Number(field('height').value),
  });
  let generation = 0;
  let gesture: AbortController | null = null;
  const gestures = new Set<AbortController>();
  let stroke: {
    pointerId: number;
    token: TerrainSessionToken;
    points: MapPoint[];
    settings: BrushSettings;
  } | null = null;
  const cancel = (): void => {
    generation++;
    gesture?.abort();
    for (const pending of gestures) pending.abort();
    gestures.clear();
    stroke = null;
    options.direct.cancel();
    options.cancel();
  };
  for (const [view, canvas] of [
    ['two', options.two.canvas],
    ['three', options.three.canvas],
  ] as const) {
    const queue = (operation: () => Promise<void>): void => {
      void options.run(operation).catch((error) => options.message(String(error)));
    };
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || mode() === 'Navigate') return;
        gesture = new AbortController();
        gestures.add(gesture);
        const own = generation,
          interaction = mode(),
          signal = gesture.signal;
        const point2D = view === 'two' ? options.two.point(event.clientX, event.clientY) : null;
        canvas.setPointerCapture(event.pointerId);
        queue(async () => {
          if (own !== generation || isAborted(signal)) return;
          const point = view === 'two' ? point2D : await options.hit(view, event, signal);
          if (!point || own !== generation || isAborted(signal)) return;
          if (interaction === 'Direct') {
            await options.prepare();
            if (own === generation && !isAborted(signal))
              options.direct.pointer(view, 'DOWN', event, point);
            return;
          }
          if (
            document.querySelector<HTMLSelectElement>('#semantic-controls [data-id="pointer"]')
              ?.value !== 'Terrain'
          ) {
            await options.prepare();
            if (own !== generation || isAborted(signal) || options.scenePoint(point)) return;
          }
          if (interaction === 'Numeric')
            await options.numeric(point, Number(field('height').value), signal);
          else
            stroke = {
              pointerId: event.pointerId,
              token: options.token(),
              points: [point],
              settings: settings(),
            };
        });
      },
      { signal: options.signal },
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (!canvas.hasPointerCapture(event.pointerId) || mode() === 'Navigate') return;
        const own = generation,
          interaction = mode(),
          signal = gesture?.signal ?? options.signal;
        const point2D = view === 'two' ? options.two.point(event.clientX, event.clientY) : null;
        queue(async () => {
          if (own !== generation || isAborted(signal)) return;
          const point = view === 'two' ? point2D : await options.hit(view, event, signal);
          if (!point || own !== generation || isAborted(signal)) return;
          if (interaction === 'Direct') {
            options.direct.pointer(view, 'MOVE', event, point);
            return;
          }
          if (stroke?.pointerId === event.pointerId) {
            if (stroke.points.length >= 255) {
              cancel();
              options.message('Stroke cancelled: maximum 256 path points');
            } else stroke.points.push(point);
          }
          const readout = document.getElementById('readout');
          if (readout)
            readout.textContent = `${view}: E ${point.east.toFixed(2)} N ${point.north.toFixed(2)}`;
        });
      },
      { signal: options.signal },
    );
    canvas.addEventListener(
      'pointerup',
      (event) => {
        if (!canvas.hasPointerCapture(event.pointerId) || mode() === 'Navigate') return;
        const own = generation,
          interaction = mode(),
          controller = gesture,
          signal = controller?.signal ?? options.signal;
        const point2D = view === 'two' ? options.two.point(event.clientX, event.clientY) : null;
        canvas.releasePointerCapture(event.pointerId);
        queue(async () => {
          if (own !== generation || isAborted(signal)) return;
          const point = view === 'two' ? point2D : await options.hit(view, event, signal);
          if (own !== generation || isAborted(signal)) return;
          if (interaction === 'Direct') {
            options.direct.pointer(view, 'UP', event, point);
            await options.wait();
          } else if (stroke?.pointerId === event.pointerId) {
            const committed = stroke;
            stroke = null;
            if (point) committed.points.push(point);
            await options.brush(committed.token, committed.points, committed.settings, signal);
          }
          if (controller) gestures.delete(controller);
        });
      },
      { signal: options.signal },
    );
    canvas.addEventListener('pointercancel', cancel, { signal: options.signal });
  }
  window.addEventListener('blur', cancel, { signal: options.signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') cancel();
    },
    { signal: options.signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) cancel();
    },
    { signal: options.signal },
  );
  field('interaction').addEventListener(
    'change',
    () => {
      cancel();
      options.three.orbit.controls.enabled = mode() === 'Navigate' && !options.three.lost;
    },
    { signal: options.signal },
  );
  options.three.orbit.controls.enabled = mode() === 'Navigate';
  return cancel;
}

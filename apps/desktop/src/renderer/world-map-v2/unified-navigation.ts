import type { TerrainIndexBounds, TerrainReader } from '@hairuibo/shared-types';
import type { Terrain2DView, Terrain3DView } from './terrain-views';

export function mountUnifiedNavigation(
  reader: TerrainReader,
  two: Terrain2DView,
  three: Terrain3DView,
  changed: () => void,
  signal: AbortSignal,
) {
  const panel = document.createElement('details');
  panel.open = true;
  panel.innerHTML = `<summary>Unified world viewport · navigation never edits terrain</summary>
    <label>Center E<input data-id="east" type="number"></label><label>Center N<input data-id="north" type="number"></label>
    <label>Span samples<input data-id="span" type="number" value="512" min="16"></label><button data-id="go">Go / focus both views</button>
    <button data-id="west">West</button><button data-id="eastward">East</button><button data-id="northward">North</button><button data-id="south">South</button>
    <p>Navigate: drag or wheel the 2D map; orbit or zoom the 3D map. The last complete coverage stays visible during loading.</p>`;
  document.getElementById('terrain-sources')?.append(panel);
  const field = (id: string): HTMLInputElement =>
    panel.querySelector(`[data-id="${id}"]`) as HTMLInputElement;
  const sync = (): void => {
    const bounds = two.bounds(),
      coordinates = reader.describe().coordinates;
    field('east').value = String(
      coordinates.originEast + ((bounds.minX + bounds.maxX) / 2) * coordinates.spacingEast,
    );
    field('north').value = String(
      coordinates.originNorth + ((bounds.minY + bounds.maxY) / 2) * coordinates.spacingNorth,
    );
    field('span').value = String(bounds.maxX - bounds.minX);
  };
  const viewport = (bounds: TerrainIndexBounds): void => {
    two.setBounds(bounds);
    sync();
    const coordinates = reader.describe().coordinates;
    three.focus({
      east: coordinates.originEast + ((bounds.minX + bounds.maxX) / 2) * coordinates.spacingEast,
      north: coordinates.originNorth + ((bounds.minY + bounds.maxY) / 2) * coordinates.spacingNorth,
    });
    const span = Math.max(
      (bounds.maxX - bounds.minX) * coordinates.spacingEast,
      (bounds.maxY - bounds.minY) * coordinates.spacingNorth,
    );
    const direction = three.camera.position.clone().sub(three.orbit.controls.target);
    direction.setLength(Math.max(16, span * 0.8));
    three.camera.position.copy(three.orbit.controls.target).add(direction);
    three.orbit.controls.update();
    changed();
  };
  const go = (): void => {
    const coordinates = reader.describe().coordinates,
      span = Number(field('span').value);
    const centerX =
      (Number(field('east').value) - coordinates.originEast) / coordinates.spacingEast;
    const centerY =
      (Number(field('north').value) - coordinates.originNorth) / coordinates.spacingNorth;
    viewport({
      minX: centerX - span / 2,
      minY: centerY - span / 2,
      maxX: centerX + span / 2,
      maxY: centerY + span / 2,
    });
  };
  field('go').addEventListener('click', go, { signal });
  for (const [id, dx, dy] of [
    ['west', -1, 0],
    ['eastward', 1, 0],
    ['northward', 0, 1],
    ['south', 0, -1],
  ] as const)
    field(id).addEventListener(
      'click',
      () => {
        const bounds = two.bounds(),
          span = (bounds.maxX - bounds.minX) / 2;
        viewport({
          minX: bounds.minX + dx * span,
          maxX: bounds.maxX + dx * span,
          minY: bounds.minY + dy * span,
          maxY: bounds.maxY + dy * span,
        });
      },
      { signal },
    );
  let drag: { x: number; y: number; bounds: TerrainIndexBounds } | null = null;
  two.canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (
        (document.getElementById('interaction') as HTMLSelectElement).value !== 'Navigate' ||
        event.button !== 0
      )
        return;
      drag = { x: event.clientX, y: event.clientY, bounds: two.bounds() };
      two.canvas.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  two.canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!drag) return;
      const rect = two.canvas.getBoundingClientRect(),
        bounds = drag.bounds;
      const dx = ((drag.x - event.clientX) / rect.width) * (bounds.maxX - bounds.minX);
      const dy = ((event.clientY - drag.y) / rect.height) * (bounds.maxY - bounds.minY);
      viewport({
        minX: bounds.minX + dx,
        maxX: bounds.maxX + dx,
        minY: bounds.minY + dy,
        maxY: bounds.maxY + dy,
      });
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    two.canvas.addEventListener(
      type,
      () => {
        drag = null;
      },
      { signal },
    );
  two.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const bounds = two.bounds(),
        factor = Math.exp(Math.max(-1, Math.min(1, event.deltaY / 400)));
      const centerX = (bounds.minX + bounds.maxX) / 2,
        centerY = (bounds.minY + bounds.maxY) / 2;
      const span = Math.max(16, Math.min(8192, (bounds.maxX - bounds.minX) * factor));
      viewport({
        minX: centerX - span / 2,
        maxX: centerX + span / 2,
        minY: centerY - span / 2,
        maxY: centerY + span / 2,
      });
    },
    { signal, passive: false },
  );
  const bounds = reader.describe().bounds,
    centerX = (bounds.minX + bounds.maxX) / 2,
    centerY = (bounds.minY + bounds.maxY) / 2;
  two.setBounds({
    minX: Math.max(bounds.minX, centerX - 256),
    maxX: Math.min(bounds.maxX, centerX + 256),
    minY: Math.max(bounds.minY, centerY - 256),
    maxY: Math.min(bounds.maxY, centerY + 256),
  });
  sync();
  viewport(two.bounds());
  return { viewport, dispose: () => panel.remove() };
}

/** Prepare asynchronous proposal snapshots before legacy synchronous panel handlers run. */
export function prepareUnifiedPanel(
  parent: HTMLElement,
  prepare: () => Promise<void>,
  signal: AbortSignal,
  failed: (error: unknown) => void,
): void {
  const replayed = new WeakSet<Event>();
  for (const type of ['click', 'change'])
    parent.addEventListener(
      type,
      (event) => {
        if (replayed.has(event)) return;
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          ['cancel', 'reject'].includes(target.closest('button')?.dataset['id'] ?? '')
        )
          return;
        if (
          !(target instanceof HTMLElement) ||
          (type === 'click'
            ? !target.closest('button')
            : !(target instanceof HTMLInputElement && target.type === 'file'))
        )
          return;
        event.stopImmediatePropagation();
        event.preventDefault();
        void prepare()
          .then(() => {
            if (signal.aborted || !target.isConnected) return;
            const replay = new Event(type, { bubbles: true, cancelable: true });
            replayed.add(replay);
            target.dispatchEvent(replay);
          })
          .catch(failed);
      },
      { capture: true, signal },
    );
}

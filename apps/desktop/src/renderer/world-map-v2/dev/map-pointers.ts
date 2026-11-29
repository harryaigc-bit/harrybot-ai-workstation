import type { Terrain2DView, Terrain3DView } from '../terrain-views';
import type { TerrainEditController } from '../edit-controller';
import type { mountDirectPanel } from '../direct-panel';
import type { BrushSettings, MapPoint } from '../terrain-brush';
export function bindMapPointers(
  two: Terrain2DView,
  three: Terrain3DView,
  edit: TerrainEditController,
  direct: ReturnType<typeof mountDirectPanel>,
  scenePanel: { point(p: MapPoint): boolean },
  settings: () => BrushSettings,
  events: AbortController,
  onMessage: (text: string) => void,
): void {
  const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const select = (id: string): string => element<HTMLSelectElement>(id).value;
  const number = (id: string): number => Number(element<HTMLInputElement>(id).value);
  const listen = (target: EventTarget, type: string, fn: EventListener): void =>
    target.addEventListener(type, fn, { signal: events.signal });
  for (const [id, hit] of [
    ['two', (x: number, y: number) => two.point(x, y)],
    ['three', (x: number, y: number) => three.point(x, y)],
  ] as const) {
    const canvas = element<HTMLCanvasElement>(id);
    const point = (e: PointerEvent): MapPoint | null => hit(e.clientX, e.clientY);
    listen(canvas, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      if (e.button !== 0 || select('interaction') === 'Navigate') return;
      const p = point(e);
      if (!p) return;
      if (direct.pointer(id, 'DOWN', e, p)) {
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (scenePanel.point(p)) return;
      if (select('interaction') === 'Numeric') {
        const r = edit.numeric(p, number('height'));
        onMessage(r.ok ? 'Numeric edit committed' : r.error.message);
        return;
      }
      if (edit.begin(e.pointerId, p, settings())) canvas.setPointerCapture(e.pointerId);
    });
    listen(canvas, 'pointermove', (event) => {
      const e = event as PointerEvent,
        p = point(e);
      if (!p) return;
      if (direct.pointer(id, 'MOVE', e, p)) return;
      element('readout').textContent =
        `${id}: E ${p.east.toFixed(2)} N ${p.north.toFixed(2)} · ${JSON.stringify(edit.read(p))}`;
      if (canvas.hasPointerCapture(e.pointerId) && !edit.move(e.pointerId, p))
        onMessage('Stroke cancelled: path budget exceeded');
    });
    listen(canvas, 'pointerup', (event) => {
      const e = event as PointerEvent;
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      const p = point(e);
      if (direct.pointer(id, 'UP', e, p)) {
        canvas.releasePointerCapture(e.pointerId);
        return;
      }
      if (p) edit.move(e.pointerId, p);
      const result = edit.end(e.pointerId);
      onMessage(
        result ? (result.ok ? 'Stroke committed' : result.error.message) : 'Stroke cancelled',
      );
      canvas.releasePointerCapture(e.pointerId);
    });
    listen(canvas, 'pointercancel', () => {
      edit.cancel();
      direct.cancel();
    });
    listen(canvas, 'lostpointercapture', () => edit.cancel());
  }
}

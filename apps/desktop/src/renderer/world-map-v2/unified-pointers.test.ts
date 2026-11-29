// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { bindUnifiedPointers } from './unified-pointers';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import type { mountDirectPanel } from './direct-panel';
import { identity } from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';

const controllers: AbortController[] = [];
afterEach(() => {
  controllers.splice(0).forEach((c) => c.abort());
  document.body.replaceChildren();
});
function fixture(mode: string) {
  document.body.innerHTML = `<select id="interaction"><option>${mode}</option></select><input id="brush" value="RAISE"><input id="radius" value="4"><input id="strength" value="2"><input id="height" value="9"><div id="semantic-controls"><select data-id="pointer"><option>Terrain</option></select></div><canvas id="two"></canvas><canvas id="three"></canvas>`;
  const canvas = document.querySelector<HTMLCanvasElement>('#two')!,
    other = document.querySelector<HTMLCanvasElement>('#three')!;
  const captured = new Set<number>();
  for (const c of [canvas, other]) {
    c.setPointerCapture = (id) => {
      captured.add(id);
    };
    c.hasPointerCapture = (id) => captured.has(id);
    c.releasePointerCapture = (id) => {
      captured.delete(id);
    };
  }
  const control = new AbortController();
  controllers.push(control);
  let queue = Promise.resolve(),
    offset = 0;
  const pointer = vi.fn(),
    numeric = vi.fn(async (..._args: unknown[]) => {}),
    brush = vi.fn(async (..._args: unknown[]) => {});
  const cancel = bindUnifiedPointers({
    two: {
      canvas,
      point: (x: number, y: number) => ({ east: x + offset, north: y }),
    } as Terrain2DView,
    three: { canvas: other, orbit: { controls: { enabled: false } }, lost: false } as Terrain3DView,
    direct: { pointer, cancel: () => {} } as unknown as ReturnType<typeof mountDirectPanel>,
    scenePoint: () => false,
    token: () => ({
      schemaVersion: '2.0.0',
      ...identity,
      sessionEpoch: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      expectedRevision: 0,
    }),
    prepare: async () => {},
    wait: async () => {},
    run: <T>(operation: () => Promise<T>): Promise<T> => {
      const result = queue.then(operation);
      queue = result.then(() => {});
      return result;
    },
    hit: async () => ({ east: 1, north: 2 }),
    numeric,
    brush,
    message: () => {},
    cancel: () => {},
    signal: control.signal,
  });
  const send = (type: string, x: number) => {
    const event = new MouseEvent(type, { button: 0, clientX: x, clientY: 3 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    canvas.dispatchEvent(event);
  };
  return {
    pointer,
    numeric,
    brush,
    cancel,
    send,
    idle: () => queue,
    offset: (value: number) => {
      offset = value;
    },
  };
}
it('preserves every rapid direct polygon point while asynchronous preparation is queued', async () => {
  const f = fixture('Direct');
  for (let x = 1; x <= 4; x++) {
    f.send('pointerdown', x);
    f.send('pointerup', x);
  }
  f.offset(100);
  await f.idle();
  expect(f.pointer.mock.calls.filter((c) => c[1] === 'DOWN').map((c) => c[3])).toEqual([
    { east: 1, north: 3 },
    { east: 2, north: 3 },
    { east: 3, north: 3 },
    { east: 4, north: 3 },
  ]);
});
it('Escape cancels pending numeric input before it can mutate the document', async () => {
  const f = fixture('Numeric');
  f.send('pointerdown', 1);
  f.send('pointerup', 1);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await f.idle();
  expect(f.numeric).not.toHaveBeenCalled();
});
it('one completed spatial brush gesture commits once; pointercancel commits nothing', async () => {
  const f = fixture('Edit');
  f.send('pointerdown', 1);
  f.send('pointermove', 2);
  f.send('pointerup', 3);
  await f.idle();
  expect(f.brush).toHaveBeenCalledTimes(1);
  expect(f.brush.mock.calls[0]?.[1]).toEqual([
    { east: 1, north: 3 },
    { east: 2, north: 3 },
    { east: 3, north: 3 },
  ]);
  f.send('pointerdown', 8);
  f.send('pointercancel', 8);
  await f.idle();
  expect(f.brush).toHaveBeenCalledTimes(1);
});

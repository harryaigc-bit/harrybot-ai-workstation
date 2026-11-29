/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOverlayApi, overlayContext } from './testing/fake-overlay-api';
import type { FakeOverlayOptions, OverlayFake } from './testing/fake-overlay-api';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((done) => setTimeout(done, 0));
};

function pointer(type: string, target: EventTarget, x: number, y: number): void {
  const event = new MouseEvent(type, { bubbles: true, button: 0, screenX: x, screenY: y });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}

let fake: OverlayFake;

async function load(options: FakeOverlayOptions = {}): Promise<HTMLElement> {
  vi.resetModules();
  document.body.innerHTML = '<div id="overlay-root"></div>';
  document.documentElement.removeAttribute('data-theme');
  fake = createFakeOverlayApi(options);
  (window as unknown as { hairuiboComfyOverlay: unknown }).hairuiboComfyOverlay = fake.api;
  await import('./overlay');
  await flush();
  return document.querySelector('.ov-ball') as HTMLElement;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const panel = (): HTMLElement | null => document.querySelector('.pnl');
const click = async (ball: HTMLElement): Promise<void> => {
  pointer('pointerdown', ball, 100, 100);
  pointer('pointerup', ball, 101, 102);
  await flush();
};

describe('ComfyUI overlay ball (DOM)', () => {
  it('renders exactly one ball at the lower right and follows the shell theme', async () => {
    const ball = await load({ context: overlayContext('CONNECTED', 'dark') });
    expect(document.querySelectorAll('.ov-ball')).toHaveLength(1);
    expect(ball.getAttribute('aria-label')).toBe('工作流与生成任务');
    expect(ball.getAttribute('aria-haspopup')).toBe('dialog');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    // 1166 × 704: 24 px from the right, above ComfyUI's own canvas toolbar
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({
      mode: 'RECT',
      rect: { x: 1094, y: 552, width: 48, height: 48 },
    });
    expect(panel()).toBeNull();
  });

  it('opens the unified panel on a real click, keeps ComfyUI usable around it, and closes it with Escape', async () => {
    const ball = await load();
    await click(ball);
    expect(ball.getAttribute('aria-expanded')).toBe('true');
    expect(panel()?.getAttribute('aria-label')).toBe('工作流与生成任务');
    // not modal: the overlay covers only the ball and the panel, never the whole of U3
    const request = fake.api.FRAME.mock.calls.at(-1)?.[0] as {
      mode: string;
      rect: { x: number; y: number; width: number; height: number };
    };
    expect(request.mode).toBe('RECT');
    expect(request.rect.x).toBeLessThan(1094);
    expect(request.rect.x + request.rect.width).toBe(1142);
    expect(request.rect.height).toBeGreaterThan(48);
    ball.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(panel()).toBeNull();
    expect(ball.getAttribute('aria-expanded')).toBe('false');
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({
      mode: 'RECT',
      rect: { x: 1094, y: 552, width: 48, height: 48 },
    });
  });

  it('toggles the panel from the keyboard', async () => {
    const ball = await load();
    ball.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(panel()).not.toBeNull();
    ball.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await flush();
    expect(panel()).toBeNull();
  });

  it('opens the panel even when ComfyUI is not connected: the tasks stay reachable and only the imports say why they cannot run', async () => {
    const ball = await load({ context: overlayContext('UNREACHABLE') });
    await click(ball);
    expect(panel()).not.toBeNull();
    expect(
      [...document.querySelectorAll<HTMLButtonElement>('.row-act')].every((item) => item.disabled),
    ).toBe(true);
    expect(panel()?.textContent).toContain('未连接 ComfyUI，暂时无法导入');
    (document.querySelector('[data-dom="gen"]') as HTMLElement).click();
    await flush();
    expect(fake.calls.map((call) => call.op)).toContain('LIST');
  });

  it('moves the ball on drag without opening the panel and stays inside U3', async () => {
    const ball = await load();
    pointer('pointerdown', ball, 500, 500);
    pointer('pointermove', ball, 470, 480);
    // while the ball is held the overlay covers U3 so the pointer cannot be lost
    await flush();
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({ mode: 'EXPANDED' });
    pointer('pointermove', ball, -5000, -5000);
    pointer('pointerup', ball, -5000, -5000);
    await flush();
    expect(panel()).toBeNull();
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({
      mode: 'RECT',
      rect: { x: 16, y: 16, width: 48, height: 48 },
    });
    expect(fake.api.IMPORT_JSON).not.toHaveBeenCalled();
  });

  it('moves in 16 px steps with the arrow keys, inside the safety margin', async () => {
    const ball = await load();
    ball.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await flush();
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({
      mode: 'RECT',
      rect: { x: 1078, y: 552, width: 48, height: 48 },
    });
    for (let i = 0; i < 80; i++)
      ball.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await flush();
    expect(fake.api.FRAME).toHaveBeenLastCalledWith({
      mode: 'RECT',
      rect: { x: 1078, y: 16, width: 48, height: 48 },
    });
  });

  it('keeps the panel beside the ball when the ball is dragged while it is open', async () => {
    const ball = await load();
    await click(ball);
    pointer('pointerdown', ball, 900, 600);
    pointer('pointermove', ball, 400, 300);
    pointer('pointerup', ball, 400, 300);
    await flush();
    expect(panel()).not.toBeNull();
    const request = fake.api.FRAME.mock.calls.at(-1)?.[0] as { mode: string };
    expect(request.mode).toBe('RECT');
  });
});

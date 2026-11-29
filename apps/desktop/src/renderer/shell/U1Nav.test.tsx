/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { applyOrder, dropIndexFor, moveItem } from './u1-order';
import { SHELL_MODULES } from './modules';
import { U1Nav } from './U1Nav';

describe('u1-order helpers', () => {
  const defaults = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

  it('applies a saved order, ignores unknown ids and appends modules the order does not know', () => {
    expect(applyOrder(defaults, ['c', 'a']).map((m) => m.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(applyOrder(defaults, ['x', 'd', 'a', 'a']).map((m) => m.id)).toEqual([
      'd',
      'a',
      'b',
      'c',
    ]);
    expect(applyOrder(defaults, []).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('moves one module to a place among the others (clamped)', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 'b', 99)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 'b', -5)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b'], 'zzz', 0)).toEqual(['a', 'b']);
  });

  it('drops after the others whose centre is above the pointer', () => {
    const others = [{ center: 10 }, { center: 30 }, { center: 50 }];
    expect(dropIndexFor(others, 5)).toBe(0);
    expect(dropIndexFor(others, 35)).toBe(2);
    expect(dropIndexFor(others, 90)).toBe(3);
  });
});

describe('U1 reordering', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onSelect = vi.fn();
  const upperIds = SHELL_MODULES.filter((m) => m.placement === 'upper').map((m) => m.id as string);
  const footerIds = SHELL_MODULES.filter((m) => m.placement === 'footer').map(
    (m) => m.id as string,
  );

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    window.localStorage.clear();
    onSelect.mockReset();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const mount = async (): Promise<void> => {
    await act(async () => {
      root.render(
        createElement(U1Nav, { modules: SHELL_MODULES, active: upperIds[0] as never, onSelect }),
      );
    });
    // stacked tiles, 60px high each, in DOM order
    [...host.querySelectorAll<HTMLElement>('.u1-btn')].forEach((tile, index) => {
      tile.getBoundingClientRect = () =>
        ({
          top: index * 60,
          height: 60,
          bottom: index * 60 + 60,
          left: 0,
          right: 50,
          width: 50,
          x: 0,
          y: index * 60,
        }) as DOMRect;
    });
  };
  const order = (): string[] =>
    [...host.querySelectorAll('.u1-group .u1-btn')].map((el) => el.getAttribute('data-mod') ?? '');
  const tile = (id: string): HTMLElement => host.querySelector(`[data-mod="${id}"]`) as HTMLElement;
  const fire = (el: Element, type: string, init: Record<string, unknown> = {}): void => {
    const Ctor =
      (window as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
    el.dispatchEvent(
      new Ctor(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        ...init,
      } as MouseEventInit),
    );
  };
  const longPress = async (id: string, y = 0): Promise<void> => {
    await act(async () => fire(tile(id), 'pointerdown', { clientX: 10, clientY: y }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
  };

  it('lists the upper modules in order and keeps 总设置 apart at the bottom', async () => {
    await mount();
    expect(order()).toEqual(upperIds);
    const footer = [...host.querySelectorAll('.u1-btn')].filter((el) => !el.closest('.u1-group'));
    expect(footer.map((el) => el.getAttribute('data-mod'))).toEqual(footerIds);
    expect(footer[0]?.textContent).toContain('总设置');
  });

  it('switches off the native link drag for every module (no path / #module tooltip)', async () => {
    await mount();
    for (const el of host.querySelectorAll('.u1-btn')) {
      expect(el.getAttribute('draggable')).toBe('false');
      const event = new Event('dragstart', { bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it('a long press then a drag down reorders the modules, keeps the order, and does not select the dragged one', async () => {
    await mount();
    const dragged = upperIds[0] as string;
    await longPress(dragged, 30);
    expect(tile(dragged).classList.contains('u1-dragging')).toBe(true);
    // 3 other tiles' centres are at 90, 150, 210 ...: a pointer at y = 190 passes two of them
    await act(async () => fire(tile(dragged), 'pointermove', { clientX: 10, clientY: 190 }));
    await act(async () => fire(tile(dragged), 'pointerup', { clientX: 10, clientY: 190 }));
    const expected = [...upperIds.slice(1, 3), dragged, ...upperIds.slice(3)];
    expect(order()).toEqual(expected);
    expect(JSON.parse(window.localStorage.getItem('hairuibo.shell.u1Order') ?? '[]')).toEqual(
      expected,
    );
    expect(tile(dragged).classList.contains('u1-dragging')).toBe(false);
    // the click that follows the release does not open the module
    await act(async () => tile(dragged).click());
    expect(onSelect).not.toHaveBeenCalled();
    // a later ordinary click works again
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    await act(async () => tile(dragged).click());
    expect(onSelect).toHaveBeenCalledWith(dragged);
  });

  it('a bare long press (no drag) changes nothing and still counts as one click', async () => {
    await mount();
    const id = upperIds[2] as string;
    await longPress(id, 130);
    await act(async () => fire(tile(id), 'pointerup', { clientX: 10, clientY: 130 }));
    await act(async () => tile(id).click());
    expect(order()).toEqual(upperIds);
    expect(window.localStorage.getItem('hairuibo.shell.u1Order')).toBeNull();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(id);
    expect(tile(id).classList.contains('u1-dragging')).toBe(false);
  });

  it('moving before the long press elapses is an ordinary gesture: no drag, no reorder', async () => {
    await mount();
    const id = upperIds[0] as string;
    await act(async () => fire(tile(id), 'pointerdown', { clientX: 10, clientY: 30 }));
    await act(async () => fire(tile(id), 'pointermove', { clientX: 10, clientY: 120 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => fire(tile(id), 'pointerup', { clientX: 10, clientY: 120 }));
    expect(tile(id).classList.contains('u1-dragging')).toBe(false);
    expect(order()).toEqual(upperIds);
  });

  it('总设置 never takes part: a long press and drag on it changes nothing', async () => {
    await mount();
    const settings = footerIds[0] as string;
    await act(async () => fire(tile(settings), 'pointerdown', { clientX: 10, clientY: 500 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => fire(tile(settings), 'pointermove', { clientX: 10, clientY: 20 }));
    await act(async () => fire(tile(settings), 'pointerup', { clientX: 10, clientY: 20 }));
    expect(tile(settings).classList.contains('u1-dragging')).toBe(false);
    expect(order()).toEqual(upperIds);
    expect(host.querySelectorAll('.u1-group [data-mod="' + settings + '"]')).toHaveLength(0);
  });

  it('starts from the saved order, ignoring modules that no longer exist', async () => {
    window.localStorage.setItem(
      'hairuibo.shell.u1Order',
      JSON.stringify(['workflow', 'gone', 'prompts']),
    );
    await mount();
    expect(order().slice(0, 2)).toEqual(['workflow', 'prompts']);
    expect(order().sort()).toEqual([...upperIds].sort());
  });

  it('the keyboard moves the focused module with Alt + ↓ / ↑', async () => {
    await mount();
    const first = upperIds[0] as string;
    await act(async () =>
      tile(first).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowDown',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(order().slice(0, 2)).toEqual([upperIds[1], first]);
    await act(async () =>
      tile(first).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowUp',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(order()).toEqual(upperIds);
  });
});

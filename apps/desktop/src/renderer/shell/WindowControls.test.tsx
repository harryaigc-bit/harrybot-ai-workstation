/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { HairuiboWindowApi, WindowControlState } from '../../shared/window-controls';
import { press, settle } from '../testing/dom-helpers';
import { FeedbackProvider } from './FeedbackProvider';
import { WindowControls } from './WindowControls';

interface FakeBridge {
  readonly api: HairuiboWindowApi;
  readonly push: (state: WindowControlState) => void;
  readonly calls: string[];
}

function fakeBridge(initial: WindowControlState, failClose = false): FakeBridge {
  let state = initial;
  const listeners = new Set<(next: WindowControlState) => void>();
  const calls: string[] = [];
  const api: HairuiboWindowApi = {
    minimize: vi.fn(async () => {
      calls.push('minimize');
    }),
    toggleMaximize: vi.fn(async () => {
      calls.push('toggle');
      state = { maximized: !state.maximized };
      return state;
    }),
    close: vi.fn(async () => {
      calls.push('close');
      if (failClose) throw new Error('窗口无法关闭');
    }),
    getState: vi.fn(async () => state),
    onStateChanged: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    api,
    calls,
    push: (next) => {
      state = next;
      for (const listener of listeners) listener(next);
    },
  };
}

describe('WindowControls', () => {
  let host: HTMLDivElement;
  let root: Root;

  const mount = async (): Promise<void> => {
    await act(async () => {
      root.render(createElement(FeedbackProvider, null, createElement(WindowControls)));
    });
    await settle();
  };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete window.hairuiboWindow;
    vi.unstubAllGlobals();
  });

  it('renders nothing when the Electron bridge is absent', async () => {
    await mount();
    expect(host.querySelector('.ctl')).toBeNull();
  });

  it('draws the three design buttons and drives the real window', async () => {
    const bridge = fakeBridge({ maximized: false });
    window.hairuiboWindow = bridge.api;
    await mount();

    const labels = [...host.querySelectorAll('.ctl button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['最小化', '最大化', '关闭']);

    await press(host.querySelector('[data-window-min]'));
    await press(host.querySelector('[data-window-max]'));
    await press(host.querySelector('[data-window-close]'));
    expect(bridge.calls).toEqual(['minimize', 'toggle', 'close']);
  });

  it('shows 还原 while maximised and follows state pushed by the window (drag, keyboard)', async () => {
    const bridge = fakeBridge({ maximized: true });
    window.hairuiboWindow = bridge.api;
    await mount();
    const maximise = (): Element | null => host.querySelector('[data-window-max]');

    expect(maximise()?.getAttribute('aria-label')).toBe('还原');
    await act(async () => bridge.push({ maximized: false }));
    expect(maximise()?.getAttribute('aria-label')).toBe('最大化');
    await act(async () => bridge.push({ maximized: true }));
    expect(maximise()?.getAttribute('aria-label')).toBe('还原');
  });

  it('reports a failed window command instead of swallowing it', async () => {
    window.hairuiboWindow = fakeBridge({ maximized: false }, true).api;
    await mount();
    await press(host.querySelector('[data-window-close]'));
    await settle();
    expect(document.body.textContent).toContain('窗口无法关闭');
  });

  it('stops listening when unmounted', async () => {
    const bridge = fakeBridge({ maximized: false });
    const stop = vi.fn();
    window.hairuiboWindow = { ...bridge.api, onStateChanged: () => stop };
    await mount();
    act(() => root.render(createElement('div')));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

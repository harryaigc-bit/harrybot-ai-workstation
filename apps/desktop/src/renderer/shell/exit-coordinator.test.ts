/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { createUnsavedSource, resetExitCoordinator, useExitCoordinator } from './exit-coordinator';
import { registerLeaveGuard } from './leave-guards';

const api = {
  setDirty: vi.fn(async () => true),
  decideClose: vi.fn(async () => true),
  onExit: vi.fn((_handler: () => void) => () => undefined),
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  resetExitCoordinator();
  Object.values(api).forEach((fn) => fn.mockClear());
  Object.assign(window, { hairuiboAPI: { worldMapV2: api } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('unsaved sources', () => {
  it('main holds a close while ANY module has unsaved work, and only the last release clears it', () => {
    const map = createUnsavedSource();
    const facs = createUnsavedSource();
    map.setDirty(true);
    expect(api.setDirty).toHaveBeenLastCalledWith({ dirty: true });
    facs.setDirty(true);
    expect(api.setDirty).toHaveBeenCalledTimes(1); // already dirty: nothing new to tell main
    map.setDirty(false);
    expect(api.setDirty).toHaveBeenCalledTimes(1); // the other module is still dirty
    facs.release();
    expect(api.setDirty).toHaveBeenLastCalledWith({ dirty: false });
    expect(api.setDirty).toHaveBeenCalledTimes(2);
  });

  it('is silent while nothing is unsaved and works without the bridge', () => {
    const source = createUnsavedSource();
    source.setDirty(false);
    source.release();
    expect(api.setDirty).not.toHaveBeenCalled();
    Object.assign(window, { hairuiboAPI: {} });
    expect(() => {
      source.setDirty(true);
      source.release();
    }).not.toThrow();
  });
});

describe('answering main when the window closes', () => {
  function mountCoordinator(): () => void {
    function Host(): null {
      useExitCoordinator();
      return null;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(createElement(StrictMode, null, createElement(Host))));
    return () => act(() => root.unmount());
  }
  const exitHandler = (): (() => void) => {
    const call = api.onExit.mock.calls.at(-1);
    if (!call) throw new Error('no exit handler registered');
    return call[0];
  };
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('lets the window close when every leave guard agrees', async () => {
    const unmount = mountCoordinator();
    const guard = vi.fn(async () => true);
    const off = registerLeaveGuard(guard);
    exitHandler()();
    await flush();
    expect(guard).toHaveBeenCalledWith('WINDOW_CLOSE');
    expect(api.decideClose).toHaveBeenCalledWith({ allow: true });
    off();
    unmount();
  });

  it('keeps the window open when a guard says 取消, and does not ask the guards after it', async () => {
    const unmount = mountCoordinator();
    const first = vi.fn(async () => false);
    const second = vi.fn(async () => true);
    const offs = [registerLeaveGuard(first), registerLeaveGuard(second)];
    exitHandler()();
    await flush();
    expect(api.decideClose).toHaveBeenCalledWith({ allow: false });
    expect(second).not.toHaveBeenCalled();
    offs.forEach((off) => off());
    unmount();
  });

  it('keeps the window open when a guard fails', async () => {
    const unmount = mountCoordinator();
    const off = registerLeaveGuard(async () => {
      throw new Error('boom');
    });
    exitHandler()();
    await flush();
    expect(api.decideClose).toHaveBeenCalledWith({ allow: false });
    off();
    unmount();
  });
});

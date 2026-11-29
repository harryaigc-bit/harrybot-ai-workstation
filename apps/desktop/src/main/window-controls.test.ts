import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

type Handler = (event: { sender: unknown }) => unknown;

const electron = vi.hoisted(() => {
  const handlers = new Map<string, Handler>();
  const owners = new Map<unknown, unknown>();
  return {
    handlers,
    owners,
    ipcMain: {
      handle: (channel: string, handler: Handler): void => {
        handlers.set(channel, handler);
      },
      removeHandler: (channel: string): void => {
        handlers.delete(channel);
      },
    },
    BrowserWindow: {
      fromWebContents: (contents: unknown): unknown => owners.get(contents) ?? null,
    },
  };
});

vi.mock('electron', () => ({ ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow }));

import { WINDOW_CONTROL_CHANNELS, WINDOW_CONTROL_EVENTS } from '../shared/window-controls';
import { registerWindowControls, watchWindowState } from './window-controls';

class FakeWindow extends EventEmitter {
  maximized = false;
  destroyed = false;
  minimize = vi.fn();
  close = vi.fn();
  maximize = vi.fn(() => {
    this.maximized = true;
  });
  unmaximize = vi.fn(() => {
    this.maximized = false;
  });
  isMaximized = (): boolean => this.maximized;
  isDestroyed = (): boolean => this.destroyed;
  readonly webContents = { send: vi.fn(), isDestroyed: (): boolean => false };
}

function invoke(channel: string, sender: unknown): unknown {
  const handler = electron.handlers.get(channel);
  if (!handler) throw new Error(`no handler for ${channel}`);
  return handler({ sender });
}

describe('window controls (main process)', () => {
  let window: FakeWindow;

  beforeEach(() => {
    electron.handlers.clear();
    electron.owners.clear();
    window = new FakeWindow();
    electron.owners.set(window.webContents, window);
    registerWindowControls();
  });

  it('registers exactly the four window channels', () => {
    expect([...electron.handlers.keys()].sort()).toEqual(
      Object.values(WINDOW_CONTROL_CHANNELS).sort(),
    );
  });

  it('can be registered again without throwing (window re-created on activate)', () => {
    expect(() => registerWindowControls()).not.toThrow();
    expect(electron.handlers.size).toBe(4);
  });

  it('minimises, closes and reports state for the window that owns the sender', () => {
    invoke(WINDOW_CONTROL_CHANNELS.MINIMIZE, window.webContents);
    invoke(WINDOW_CONTROL_CHANNELS.CLOSE, window.webContents);
    expect(window.minimize).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(invoke(WINDOW_CONTROL_CHANNELS.STATE, window.webContents)).toEqual({ maximized: false });
  });

  it('toggles maximise and restore and answers with the new state', () => {
    expect(invoke(WINDOW_CONTROL_CHANNELS.TOGGLE_MAXIMIZE, window.webContents)).toEqual({
      maximized: true,
    });
    expect(window.maximize).toHaveBeenCalledTimes(1);
    expect(invoke(WINDOW_CONTROL_CHANNELS.TOGGLE_MAXIMIZE, window.webContents)).toEqual({
      maximized: false,
    });
    expect(window.unmaximize).toHaveBeenCalledTimes(1);
  });

  it('refuses senders that are not a main window (mirror / overlay views, unknown contents)', () => {
    const view = { id: 'overlay-view' };
    electron.owners.set(view, window); // a child view resolves to the window but is not its renderer
    for (const sender of [view, { id: 'unknown' }]) {
      for (const channel of Object.values(WINDOW_CONTROL_CHANNELS)) {
        expect(() => invoke(channel, sender)).toThrow('窗口控制只接受主窗口的请求');
      }
    }
    expect(window.minimize).not.toHaveBeenCalled();
    expect(window.close).not.toHaveBeenCalled();
    expect(window.maximize).not.toHaveBeenCalled();
  });

  it('refuses a destroyed window', () => {
    window.destroyed = true;
    expect(() => invoke(WINDOW_CONTROL_CHANNELS.MINIMIZE, window.webContents)).toThrow();
  });

  it('pushes the maximised state on maximise, unmaximise and restore only', () => {
    watchWindowState(window as never);
    window.maximized = true;
    window.emit('maximize');
    window.maximized = false;
    window.emit('unmaximize');
    window.emit('restore');
    window.emit('resize');
    expect(window.webContents.send.mock.calls).toEqual([
      [WINDOW_CONTROL_EVENTS.STATE_CHANGED, { maximized: true }],
      [WINDOW_CONTROL_EVENTS.STATE_CHANGED, { maximized: false }],
      [WINDOW_CONTROL_EVENTS.STATE_CHANGED, { maximized: false }],
    ]);
  });

  it('does not push to a destroyed window', () => {
    watchWindowState(window as never);
    window.destroyed = true;
    window.emit('maximize');
    expect(window.webContents.send).not.toHaveBeenCalled();
  });
});

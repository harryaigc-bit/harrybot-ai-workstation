import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { WorldMapV2ExitGuard } from './exit-guard';

function fakeApp() {
  const listeners: ((event: { preventDefault(): void }) => void)[] = [];
  return {
    on: (_event: 'before-quit', listener: (event: { preventDefault(): void }) => void) => {
      listeners.push(listener);
    },
    quit: vi.fn(),
    emitQuit() {
      const event = {
        prevented: false,
        preventDefault() {
          this.prevented = true;
        },
      };
      for (const l of listeners) l(event);
      return event.prevented;
    },
  };
}

function fakeWindow(id: number) {
  const emitter = new EventEmitter();
  const window = Object.assign(emitter, {
    webContents: Object.assign(new EventEmitter(), { id }),
    close: vi.fn(() => {
      const event = {
        prevented: false,
        preventDefault() {
          this.prevented = true;
        },
      };
      emitter.emit('close', event);
    }),
    isDestroyed: () => false,
  });
  return window as unknown as BrowserWindow & { close: ReturnType<typeof vi.fn> };
}

function closeEvent() {
  return {
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  };
}

describe('WorldMapV2ExitGuard', () => {
  it('lets a clean window close and the application quit without asking', () => {
    const app = fakeApp();
    const send = vi.fn();
    const guard = new WorldMapV2ExitGuard(app, send);
    const window = fakeWindow(1);
    guard.attach(window);
    const event = closeEvent();
    window.emit('close', event);
    expect(event.prevented).toBe(false);
    expect(app.emitQuit()).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('holds a window close while a map has unsaved changes and asks the renderer once', () => {
    const app = fakeApp();
    const send = vi.fn();
    const guard = new WorldMapV2ExitGuard(app, send);
    const window = fakeWindow(1);
    guard.attach(window);
    guard.setDirty(1, true);
    const first = closeEvent();
    window.emit('close', first);
    const second = closeEvent();
    window.emit('close', second);
    expect(first.prevented && second.prevented).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(window.webContents, 'WINDOW_CLOSE');
  });

  it('keeps the window open when the user cancels, and closes it when the user decides to go', () => {
    const app = fakeApp();
    const guard = new WorldMapV2ExitGuard(app, vi.fn());
    const window = fakeWindow(1);
    guard.attach(window);
    guard.setDirty(1, true);
    window.emit('close', closeEvent());
    expect(guard.decide(1, false)).toBe(false);
    expect(window.close).not.toHaveBeenCalled();
    window.emit('close', closeEvent());
    expect(guard.decide(1, true)).toBe(true);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it('holds a quit the same way and quits only after the decision', () => {
    const app = fakeApp();
    const send = vi.fn();
    const guard = new WorldMapV2ExitGuard(app, send);
    const window = fakeWindow(1);
    guard.attach(window);
    guard.setDirty(1, true);
    expect(app.emitQuit()).toBe(true);
    expect(send).toHaveBeenCalledWith(window.webContents, 'APP_QUIT');
    expect(app.quit).not.toHaveBeenCalled();
    guard.decide(1, true);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('ignores a decision nobody asked for, or one from another sender', () => {
    const guard = new WorldMapV2ExitGuard(fakeApp(), vi.fn());
    const window = fakeWindow(1);
    guard.attach(window);
    expect(guard.decide(1, true)).toBe(false);
    guard.setDirty(1, true);
    window.emit('close', closeEvent());
    expect(guard.decide(2, true)).toBe(false);
    expect(window.close).not.toHaveBeenCalled();
  });

  it('forgets the dirty flag once a save made the map clean', () => {
    const app = fakeApp();
    const guard = new WorldMapV2ExitGuard(app, vi.fn());
    const window = fakeWindow(1);
    guard.attach(window);
    guard.setDirty(1, true);
    guard.setDirty(1, false);
    const event = closeEvent();
    window.emit('close', event);
    expect(event.prevented).toBe(false);
  });
  it('clears a pending quit when the renderer is replaced', () => {
    const app = fakeApp();
    const guard = new WorldMapV2ExitGuard(app, vi.fn());
    const window = fakeWindow(1);
    guard.attach(window);
    guard.setDirty(1, true);
    expect(app.emitQuit()).toBe(true);
    window.webContents.emit('render-process-gone');
    expect(app.emitQuit()).toBe(false);
    expect(guard.decide(1, true)).toBe(false);
  });
});

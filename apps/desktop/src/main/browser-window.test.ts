import { beforeEach, describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => ({
  options: [] as Record<string, unknown>[],
  windows: [] as { removeMenu: ReturnType<typeof vi.fn> }[],
}));

vi.mock('electron', () => {
  class FakeBrowserWindow {
    readonly removeMenu = vi.fn();
    readonly on = vi.fn();
    readonly once = vi.fn();
    readonly loadURL = vi.fn(async () => undefined);
    readonly loadFile = vi.fn(async () => undefined);
    readonly show = vi.fn();
    readonly focus = vi.fn();
    readonly restore = vi.fn();
    readonly isMinimized = vi.fn(() => false);
    readonly isDestroyed = vi.fn(() => false);
    readonly webContents = { on: vi.fn(), setWindowOpenHandler: vi.fn() };
    constructor(options: Record<string, unknown>) {
      created.options.push(options);
      created.windows.push(this);
    }
  }
  return { BrowserWindow: FakeBrowserWindow, shell: { openExternal: vi.fn() } };
});

import { createMainWindow, revealMainWindow } from './browser-window';

describe('main window shell', () => {
  beforeEach(() => {
    created.options.length = 0;
    created.windows.length = 0;
  });

  it('is frameless with no native menu: the M14 shell is the only visible top chrome', () => {
    createMainWindow();
    const [options] = created.options;
    expect(options).toMatchObject({
      width: 1120,
      height: 760,
      frame: false,
      show: false,
      minWidth: 800,
      minHeight: 600,
    });
    expect(options).not.toHaveProperty('titleBarStyle');
    expect(created.windows[0]?.removeMenu).toHaveBeenCalledTimes(1);
  });

  it('keeps the required Electron security posture', () => {
    createMainWindow();
    expect(created.options[0]?.['webPreferences']).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
    });
  });

  it('shows a hidden running window before focusing it on a repeated launch', () => {
    const window = createMainWindow();
    revealMainWindow(window);
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
    expect(vi.mocked(window.show).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(window.focus).mock.invocationCallOrder[0]!,
    );
    expect(window.restore).not.toHaveBeenCalled();
  });

  it('restores a minimized window before showing and focusing it', () => {
    const window = createMainWindow();
    vi.mocked(window.isMinimized).mockReturnValue(true);
    revealMainWindow(window);
    expect(window.restore).toHaveBeenCalledOnce();
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
  });

  it('does not access a destroyed window during repeated launch', () => {
    const window = createMainWindow();
    vi.mocked(window.isDestroyed).mockReturnValue(true);
    revealMainWindow(window);
    expect(window.show).not.toHaveBeenCalled();
    expect(window.focus).not.toHaveBeenCalled();
  });
});

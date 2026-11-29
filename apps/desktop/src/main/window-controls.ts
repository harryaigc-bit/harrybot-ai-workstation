/**
 * Main-process side of the custom window controls.
 *
 * Handlers act on the window that owns the calling renderer and refuse every other sender
 * (the ComfyUI mirror and overlay views never reach these channels).
 */
import { BrowserWindow, ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { WINDOW_CONTROL_CHANNELS, WINDOW_CONTROL_EVENTS } from '../shared/window-controls';
import type { WindowControlState } from '../shared/window-controls';

export function stateOf(window: BrowserWindow): WindowControlState {
  return { maximized: window.isMaximized() };
}

/** The main window that owns `event.sender`; throws for any other sender. */
export function windowOfSender(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed() || window.webContents !== event.sender) {
    throw new Error('窗口控制只接受主窗口的请求。');
  }
  return window;
}

export function registerWindowControls(): void {
  const channels = Object.values(WINDOW_CONTROL_CHANNELS);
  for (const channel of channels) ipcMain.removeHandler(channel);

  ipcMain.handle(WINDOW_CONTROL_CHANNELS.MINIMIZE, (event): void => {
    windowOfSender(event).minimize();
  });
  ipcMain.handle(WINDOW_CONTROL_CHANNELS.TOGGLE_MAXIMIZE, (event): WindowControlState => {
    const window = windowOfSender(event);
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return stateOf(window);
  });
  ipcMain.handle(WINDOW_CONTROL_CHANNELS.CLOSE, (event): void => {
    windowOfSender(event).close();
  });
  ipcMain.handle(WINDOW_CONTROL_CHANNELS.STATE, (event): WindowControlState =>
    stateOf(windowOfSender(event)),
  );
}

/** Tells the renderer whenever the maximised state changes, however it was triggered. */
export function watchWindowState(window: BrowserWindow): void {
  const push = (): void => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    window.webContents.send(WINDOW_CONTROL_EVENTS.STATE_CHANGED, stateOf(window));
  };
  window.on('maximize', push);
  window.on('unmaximize', push);
  window.on('restore', push);
}

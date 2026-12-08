import { BrowserWindow, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appIconPath } from './app-icon';
import { watchWindowState } from './window-controls';
const DEV_SERVER_URL = process.env['HAIRUIBO_ELECTRON_DEV_SERVER_URL'];
const isDev = Boolean(DEV_SERVER_URL);
export const MIN_ZOOM_FACTOR = 0.8;
export const MAX_ZOOM_FACTOR = 1.5;
export function clampZoomFactor(factor: number): number {
  if (!Number.isFinite(factor)) return 1;
  return Math.round(Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, factor)) * 100) / 100;
}
export function revealMainWindow(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}
export const DEFAULT_WINDOW_WIDTH = 1120;
export const DEFAULT_WINDOW_HEIGHT = 760;
export function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: 800,
    minHeight: 600,
    show: false,
    title: '哈睿波特 AI 工作站',
    icon: appIconPath(),
    frame: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(__dirname, '..', 'preload', 'index.cjs'),
      webviewTag: false,
      devTools: isDev,
    },
  });
  mainWindow.removeMenu();
  watchWindowState(mainWindow);
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt || !(input.control || input.meta)) return;
    if (input.key === '=' || input.key === '+') {
      mainWindow.webContents.setZoomFactor(clampZoomFactor(mainWindow.webContents.getZoomFactor() + 0.1));
      event.preventDefault();
    } else if (input.key === '-' || input.key === '_') {
      mainWindow.webContents.setZoomFactor(clampZoomFactor(mainWindow.webContents.getZoomFactor() - 0.1));
      event.preventDefault();
    } else if (input.key === '0' && !input.shift) {
      mainWindow.webContents.setZoomFactor(1);
      event.preventDefault();
    }
  });
  if (isDev) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const isToggle =
        input.type === 'keyDown' &&
        (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'));
      if (!isToggle) return;
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    });
  }
  const entryFile = join(__dirname, '..', 'renderer', 'index.html');
  const entryUrl = pathToFileURL(entryFile).href;
  const guardNavigation = (event: Electron.Event, url: string): void => {
    const target = URL.canParse(url) ? new URL(url) : null;
    if (target) {
      target.hash = '';
      if (isDev && DEV_SERVER_URL && target.origin === new URL(DEV_SERVER_URL).origin) return;
      if (!(isDev && DEV_SERVER_URL) && target.href === entryUrl) return;
    }
    event.preventDefault();
  };
  mainWindow.webContents.on('will-navigate', guardNavigation);
  mainWindow.webContents.on('will-redirect', guardNavigation);
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const target = URL.canParse(url) ? new URL(url) : null;
    if (target?.protocol === 'https:' && !target.username && !target.password) {
      void shell.openExternal(target.href).catch((error: unknown) => {
        console.error('[Security] Failed to open external URL:', error);
      });
    }
    return { action: 'deny' };
  });
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
  if (isDev && DEV_SERVER_URL) {
    mainWindow.loadURL(DEV_SERVER_URL).catch((err: unknown) => {
      console.error('[Main] Failed to load dev server:', err);
    });
  } else {
    mainWindow.loadFile(entryFile).catch((err: unknown) => {
      console.error('[Main] Failed to load renderer:', err);
    });
  }
  return mainWindow;
}

/**
 * BrowserWindow Factory
 *
 * Creates the main application window with strict security settings
 * as required by ARCHITECTURE.md and MASTER.txt.
 *
 * Security requirements enforced:
 * - contextIsolation: true
 * - sandbox: true
 * - nodeIntegration: false
 * - preload script (minimal API only)
 * - CSP via meta tag in renderer
 * - Navigation restricted to self
 * - New window creation blocked
 */

import { BrowserWindow, shell } from 'electron';
import { join } from 'node:path';
import { appIconPath } from './app-icon';
import { watchWindowState } from './window-controls';

/** Dev server URL from environment variable */
const DEV_SERVER_URL = process.env['HAIRUIBO_ELECTRON_DEV_SERVER_URL'];

/** Whether we are running in development mode */
const isDev = Boolean(DEV_SERVER_URL);

/** A repeated launch must also reveal a hidden window, not only focus it. */
export function revealMainWindow(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/**
 * Create the main application BrowserWindow.
 * Enforces all Electron security requirements.
 */
export function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    title: '哈睿波特 AI 工作站',
    // the approved H emblem (window, taskbar, Alt+Tab) — never the Electron default
    icon: appIconPath(),
    // The approved M14 shell is the whole window: no native title bar, no native menu bar.
    // Move / minimise / maximise / close are drawn by the shell (see window-controls.ts).
    frame: false,
    webPreferences: {
      // ---- Security: MUST be true ----
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,

      // ---- Preload: only way to expose APIs to renderer ----
      preload: join(__dirname, '..', 'preload', 'index.cjs'),

      // ---- Disable unnecessary web features ----
      webviewTag: false,
      devTools: isDev,
    },
  });

  mainWindow.removeMenu();
  watchWindowState(mainWindow);

  if (isDev) {
    // The menu that carried the DevTools shortcut is gone; keep F12 / Ctrl+Shift+I for development.
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const isToggle =
        input.type === 'keyDown' &&
        (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'));
      if (!isToggle) return;
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    });
  }

  // Block navigation to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedOrigins = isDev ? ['http://localhost:5173'] : ['file://'];

    const isAllowed = allowedOrigins.some((origin) => url.startsWith(origin));
    if (!isAllowed) {
      event.preventDefault();
      console.error(`[Security] Blocked navigation to: ${url}`);
    }
  });

  // Block new window creation (window.open, target="_blank")
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Open external links in system browser instead
    shell.openExternal(url).catch((err: unknown) => {
      console.error('[Security] Failed to open external URL:', err);
    });
    return { action: 'deny' };
  });

  // Show window when ready to avoid visual flash
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Load content
  if (isDev && DEV_SERVER_URL) {
    mainWindow.loadURL(DEV_SERVER_URL).catch((err: unknown) => {
      console.error('[Main] Failed to load dev server:', err);
    });
  } else {
    mainWindow.loadFile(join(__dirname, '..', 'renderer', 'index.html')).catch((err: unknown) => {
      console.error('[Main] Failed to load renderer:', err);
    });
  }

  return mainWindow;
}

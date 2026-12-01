/**
 * Electron Main Process Entry
 *
 * Harrybot AI Workstation - Desktop Application
 * Milestone 01: Engineering Shell
 */

import { app, BrowserWindow, Menu, protocol } from 'electron';
import { createMainWindow, revealMainWindow } from './browser-window';
import { APP_USER_MODEL_ID } from './app-icon';
import { registerAppPreferences } from './app-preferences';
import { registerAppUpdates } from './app-update';
import { checkNativeDatabase, reportNativeDatabase } from './native-database-check';
import { defaultWorkspaceDeps, ensureDefaultWorkspace } from './default-workspace';
import { registerWindowControls } from './window-controls';
import { registerIpcHandlers } from './ipc/handlers';
import {
  declareReferenceLibraryScheme,
  registerReferenceLibraryProtocol,
} from './ipc/reference-library-handlers';
import { attachWorldMapV2ExitGuard } from './world-map-v2-host/handlers';
import { registerComfyHandlers } from './comfyui/comfy-handlers';
import { registerExecutionHandlers } from './execution/execution-handlers';
import { sweepDirectorCoreTemp } from './director-core-temp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { registerAgentEntry } from './agent/runtime';
import { resolveAppUserDataPath, setActiveStorageLocation } from './storage-location';

// Portable mode puts packaged app data under `<exeDir>/user-data`; env override isolates agent/test runs.
const resolvedStorage = resolveAppUserDataPath({
  envUserData: process.env['HAIRUIBO_AGENT_USER_DATA'],
  // Replacing a macOS .app also replaces its bundle contents.
  isPackaged: app.isPackaged && process.platform !== 'darwin',
  exePath: app.getPath('exe'),
  defaultUserData: app.getPath('userData'),
});
setActiveStorageLocation(resolvedStorage);
if (resolvedStorage.userDataPath !== app.getPath('userData')) {
  app.setPath('userData', resolvedStorage.userDataPath);
}
app.setPath('sessionData', resolvedStorage.userDataPath);
try {
  const logsDir = join(resolvedStorage.userDataPath, 'logs');
  mkdirSync(logsDir, { recursive: true });
  app.setPath('logs', logsDir);
} catch {
  // Keep Electron's default logs folder if the target path cannot be created yet.
}

/**
 * M12: ComfyUI mirror + workstation-owned import overlay for the main window.
 * M13: generation execution through the same window's ComfyUI runtime bridge.
 */
function attachComfyUi(window: BrowserWindow): void {
  attachWorldMapV2ExitGuard(window);
  const devServer = process.env['HAIRUIBO_ELECTRON_DEV_SERVER_URL'];
  registerComfyHandlers(
    window,
    {
      overlayPreload: join(__dirname, '..', 'preload', 'comfy-overlay.cjs'),
      loadOverlay: (contents) =>
        devServer
          ? contents.loadURL(`${devServer}/comfy-overlay.html`)
          : contents.loadFile(join(__dirname, '..', 'renderer', 'comfy-overlay.html')),
    },
    (runtime, overlay) => registerExecutionHandlers(window, runtime, overlay),
  );
}

// The reference library serves its package images through its own read-only protocol (declared before ready).
declareReferenceLibraryScheme(protocol);

// Ensure single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) revealMainWindow(win);
});

// Windows groups taskbar buttons by this id: one H button for the workstation, not an Electron one.
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);

void app.whenReady().then(() => {
  // A second instance is quitting (see above): it must not open the database or a window on its way out.
  if (!gotTheLock) return;
  registerReferenceLibraryProtocol(protocol);
  // No application menu: the approved M14 shell is the only visible top-level chrome.
  Menu.setApplicationMenu(null);
  // The real cause of a database that cannot open (wrong native ABI, ...) must be visible in the logs.
  reportNativeDatabase(
    app.getPath('logs'),
    checkNativeDatabase(),
    `Electron ${process.versions.electron} ABI ${process.versions.modules}`,
  );
  registerIpcHandlers();
  registerWindowControls();
  registerAppPreferences();
  registerAppUpdates();
  void registerAgentEntry()
    .then((dispose) =>
      app.on('before-quit', () => {
        void dispose();
      }),
    )
    .catch(() => {
      console.error('[Agent] 入口未能启动，请检查应用设置与安全存储。');
    });
  // Direct entry: with no project registered yet, one default workspace exists before the window asks.
  void ensureDefaultWorkspace(defaultWorkspaceDeps(app.getPath('userData')))
    .then((result) => {
      if (result.status === 'FAILED') console.error('[启动] 默认工作区未创建：', result.reason);
    })
    .finally(() => attachComfyUi(createMainWindow()));
  // The Director Core leaves its unpacked knowledge packages in the temp folder; old ones go, in the background.
  void sweepDirectorCoreTemp();

  app.on('activate', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) revealMainWindow(win);
    else {
      attachComfyUi(createMainWindow());
    }
  });
});

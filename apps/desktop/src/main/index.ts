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
import { registerAssetMediaProtocol } from './ipc/asset-media-protocol';
import { attachWorldMapV2ExitGuard } from './world-map-v2-host/handlers';
import { registerComfyHandlers } from './comfyui/comfy-handlers';
import { registerExecutionHandlers } from './execution/execution-handlers';
import { sweepDirectorCoreTemp } from './director-core-temp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { registerAgentEntry } from './agent/runtime';
import { resolveAppUserDataPath, setActiveStorageLocation } from './storage-location';
const resolvedStorage = resolveAppUserDataPath({
  envUserData: process.env['HAIRUIBO_AGENT_USER_DATA'],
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
declareReferenceLibraryScheme(protocol);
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
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);
void app.whenReady().then(() => {
  if (!gotTheLock) return;
  registerReferenceLibraryProtocol(protocol);
  registerAssetMediaProtocol(protocol);
  Menu.setApplicationMenu(null);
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
      app.once('will-quit', () => {
        void dispose();
      }),
    )
    .catch(() => {
      console.error('[Agent] 入口未能启动，请检查应用设置与安全存储。');
    });
  void ensureDefaultWorkspace(defaultWorkspaceDeps(app.getPath('userData')))
    .then((result) => {
      if (result.status === 'FAILED') console.error('[启动] 默认工作区未创建：', result.reason);
    })
    .finally(() => attachComfyUi(createMainWindow()));
  void sweepDirectorCoreTemp();
  app.on('activate', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) revealMainWindow(win);
    else {
      attachComfyUi(createMainWindow());
    }
  });
});

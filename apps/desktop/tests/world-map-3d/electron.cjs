// TEST_ONLY process; no production main/preload, IPC or database.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const output = path.resolve(
  __dirname,
  '../../../../.tmp/3d-worldmap/wm-r02b-2b-production-binding/renderer-regression',
);
fs.mkdirSync(path.join(output, 'electron-user-data'), { recursive: true });
app.setPath('userData', path.join(output, 'electron-user-data'));
app.setAppLogsPath(path.join(output, 'logs'));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    show: process.argv.includes('--manual'),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  await win.loadFile(path.join(output, 'harness/index.html'));
});
app.on('window-all-closed', () => app.quit());

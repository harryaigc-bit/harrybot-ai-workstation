import { app, BrowserWindow, ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { resolve, relative, isAbsolute } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import { WorldMapStorageRouter } from './storage-router';
import { PortabilityService } from './portability-service';
import { PagingService } from './paging-service';
import type { TerrainSessionToken } from '@hairuibo/shared-types';
function validToken(input: unknown): input is TerrainSessionToken {
  return (
    typeof input === 'object' &&
    input !== null &&
    ['projectId', 'worldMapId', 'documentId', 'sessionEpoch'].every(
      (key) =>
        key in input &&
        typeof (input as Record<string, unknown>)[key] === 'string' &&
        /^[a-f0-9-]{36}$/i.test((input as Record<string, string>)[key] ?? ''),
    )
  );
}
// Isolated entry only. Never imported by the production Main entry.
const workspace = resolve(__dirname, '../../..');
const profile = process.env['WMV2_PROFILE'] ?? 'workbench';
if (!/^[a-zA-Z0-9-]{1,64}$/.test(profile)) throw new Error('Invalid isolated profile');
const data = resolve(workspace, '.tmp/full/electron-user-data', profile);
mkdirSync(data, { recursive: true });
app.setPath('userData', data);
let window: BrowserWindow | null = null,
  permit = false,
  quitting = false;
const router = new WorldMapStorageRouter();
let database: ReturnType<typeof openStandaloneWorldMapDatabase> | null = null;
/** Isolated acceptance fault only: abrupt Main exit after real durable IO, before IPC ack. */
function crashAfterPaging(input: unknown, result: unknown): void {
  const point = process.env['WMV2_SAFETY_CRASH_AT'];
  if (!point || typeof input !== 'object' || input === null) return;
  const request = input as Record<string, unknown>;
  const value = request['value'] as { state?: string } | undefined;
  const manifest = result as { metadata?: { initialized?: boolean }; pages?: unknown[] } | null;
  const matches =
    (point === 'checkpointReady' &&
      request['kind'] === 'JOURNAL_COMMIT' &&
      value?.state === 'SOURCE_CHECKPOINT_READY') ||
    (point === 'firstResource' && request['kind'] === 'RESOURCE_PUT') ||
    (point === 'firstSeedPage' &&
      request['kind'] === 'COMMIT' &&
      manifest?.metadata?.initialized === false &&
      manifest.pages?.length === 1) ||
    (point === 'seedCommitted' &&
      request['kind'] === 'COMMIT' &&
      manifest?.metadata?.initialized === true);
  if (!matches) return;
  const evidence = resolve(workspace, '.tmp/safety/runtime', profile);
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    resolve(evidence, 'fault.json'),
    JSON.stringify({ point, kind: request['kind'], state: value?.state, exitCode: 86 }),
  );
  // No graceful app.quit(), close hook, rollback or mocked storage response runs.
  process.exit(86);
}
void app.whenReady().then(() => {
  const dbdir = resolve(data, 'project');
  mkdirSync(dbdir, { recursive: true });
  database = openStandaloneWorldMapDatabase(
    resolve(dbdir, 'world-map-v2.sqlite'),
    resolve(dbdir, 'resources'),
    resolve(workspace, '.tmp/full/electron-native/build/Release/better_sqlite3.node'),
  );
  const store = database.store;
  const paging = new PagingService(
    resolve(data, 'temporary-draft-pages'),
    () => window !== null && !window.isDestroyed(),
  );
  const portability = new PortabilityService(
    {
      filename: resolve(dbdir, 'world-map-v2.sqlite'),
      resources: resolve(dbdir, 'resources'),
      libraryRoot: resolve(data, 'global-templates'),
      artifactRoot: resolve(workspace, '.tmp/full/artifacts', profile),
      workerFile: resolve(__dirname, 'portability-worker.cjs'),
      nativeBinding: resolve(
        workspace,
        '.tmp/full/electron-native/build/Release/better_sqlite3.node',
      ),
    },
    (value) => window?.webContents.send('wmv2:portability-progress', value),
  );
  window = new BrowserWindow({
    width: 1380,
    height: 1000,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: resolve(__dirname, 'preload.cjs'),
    },
  });
  const trusted = (event: IpcMainInvokeEvent): boolean =>
    window !== null &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame;
  ipcMain.handle('wmv2:connect', (event, token: unknown) => {
    if (!trusted(event) || !validToken(token)) throw new Error('Invalid standalone session');
    const authority = {
      projectId: token.projectId,
      worldMapId: token.worldMapId,
      documentId: token.documentId,
      sessionEpoch: token.sessionEpoch,
      writable: true,
      active: () => window !== null && !window.isDestroyed(),
    };
    router.grant(event.sender.id, authority, store);
    portability.grant(authority);
    paging.grant({
      projectId: token.projectId,
      worldMapId: token.worldMapId,
      documentId: token.documentId,
      sessionEpoch: token.sessionEpoch,
    });
    return true;
  });
  ipcMain.handle('wmv2:portability', (event, input: unknown) => {
    if (!trusted(event)) throw new Error('Revoked sender');
    return portability.dispatch(input);
  });
  ipcMain.handle('wmv2:storage', (event, input: unknown) => {
    if (!trusted(event)) throw new Error('Revoked sender');
    return router.dispatch({ id: event.sender.id, mainFrame: true, trustedOrigin: true }, input);
  });
  ipcMain.handle('wmv2:paging', async (event, input: unknown) => {
    if (!trusted(event)) throw new Error('Revoked sender');
    const result = await paging.dispatch(input);
    crashAfterPaging(input, result);
    return result;
  });
  ipcMain.handle('wmv2:close-decision', (event, allow: unknown) => {
    if (!trusted(event) || allow !== true) return false;
    permit = true;
    if (quitting) app.quit();
    else window?.close();
    return true;
  });
  window.on('close', (event) => {
    if (permit) {
      permit = false;
      return;
    }
    event.preventDefault();
    window?.webContents.send('wmv2:exit-request', quitting ? 'APP_QUIT' : 'WINDOW_CLOSE');
  });
  window.on('closed', () => {
    portability.cancel();
    paging.close();
    window = null;
    database?.close();
    database = null;
  });
  const entry = resolve(workspace, '.tmp/phase2b/harness-build/index.html'),
    rel = relative(workspace, entry);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe standalone path');
  void window.loadFile(entry);
});
app.on('before-quit', (event) => {
  if (window && !permit) {
    event.preventDefault();
    quitting = true;
    window.webContents.send('wmv2:exit-request', 'APP_QUIT');
  }
});
app.on('window-all-closed', () => app.quit());

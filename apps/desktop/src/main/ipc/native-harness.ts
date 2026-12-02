/**
 * Shared harness for Pre-M14 native IPC suites.
 *
 * Only Electron is faked: an ipcMain registry, one trusted BrowserWindow sender, the native
 * dialog's return value, and app paths under the worktree's .tmp/. Everything behind the
 * handlers is production code (real migrations, repositories, services, files).
 *
 * Usage in a test file (vi.mock calls are hoisted, so the factory imports lazily):
 *   vi.mock('electron', async () => (await import('./native-harness')).electronMock);
 */

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, vi } from 'vitest';
import { PROJECT_CHANNELS, decodeIpcError, type IpcErrorPayload } from '@hairuibo/ipc-contracts';

type Handler = (...args: any[]) => any;

export const harness = {
  handlers: new Map<string, Handler>(),
  paths: {} as Record<string, string>,
  dialogQueue: [] as Array<{ canceled: boolean; filePaths: string[] }>,
  dialogCalls: 0,
  sender: { id: 'main-window-webcontents', mainFrame: { id: 'main-frame' } },
  untrusted: { id: 'foreign-frame' },
  messages: [] as string[],
  safeStorageAvailable: true,
};

export const electronMock = {
  net: { fetch: (input: string, init?: RequestInit) => globalThis.fetch(input, init) },
  ipcMain: {
    handle: (channel: string, fn: Handler): void => {
      harness.handlers.set(channel, fn);
    },
    removeHandler: (channel: string): void => {
      harness.handlers.delete(channel);
    },
    on: vi.fn(),
  },
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: harness.sender }],
    fromWebContents: () => null,
  },
  dialog: {
    showOpenDialog: async () => {
      harness.dialogCalls += 1;
      return harness.dialogQueue.shift() ?? { canceled: true, filePaths: [] };
    },
  },
  // A reversible transform that is NOT plaintext on disk (stands in for DPAPI/Keychain).
  safeStorage: {
    isEncryptionAvailable: () => harness.safeStorageAvailable,
    encryptString: (text: string) => Buffer.from(Buffer.from(text, 'utf8').map((b) => b ^ 0x5a)),
    decryptString: (buffer: Buffer) =>
      Buffer.from(Buffer.from(buffer).map((b) => b ^ 0x5a)).toString('utf8'),
  },
  app: {
    getPath: (name: string) => harness.paths[name] ?? harness.paths['userData'],
    getVersion: () => '0.0.0-test',
    on: vi.fn(),
  },
};

/** A fresh isolated base folder under <worktree>/.tmp/pre-m14-complete/native. */
export function newBase(label: string): string {
  const base = resolve(
    '../../.tmp/pre-m14-complete/native',
    `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  );
  mkdirSync(base, { recursive: true });
  return base;
}

/** Point the faked Electron app paths at an isolated base folder. */
export function usePaths(base: string): { userData: string; documents: string; parent: string } {
  const paths = {
    userData: join(base, 'userData'),
    documents: join(base, 'documents'),
    parent: join(base, 'chosen-parent'),
  };
  for (const dir of Object.values(paths)) mkdirSync(dir, { recursive: true });
  harness.paths['userData'] = paths.userData;
  harness.paths['documents'] = paths.documents;
  return paths;
}

export function call(channel: string, ...args: unknown[]): Promise<any> {
  const handler = harness.handlers.get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return Promise.resolve(handler({ sender: harness.sender, senderFrame: harness.sender.mainFrame }, ...args));
}

export function callAs(sender: unknown, channel: string, ...args: unknown[]): Promise<any> {
  const handler = harness.handlers.get(channel);
  if (!handler) throw new Error(`no handler registered for ${channel}`);
  return Promise.resolve(handler({ sender, senderFrame: sender === harness.sender ? harness.sender.mainFrame : undefined }, ...args));
}

/** Await a rejection and return what the Renderer sees (Electron wire string → decode). */
export async function fail(channel: string, promise: Promise<unknown>): Promise<IpcErrorPayload> {
  let thrown: unknown;
  try {
    await promise;
  } catch (error) {
    thrown = error;
  }
  if (thrown === undefined) throw new Error(`${channel}: expected a rejection`);
  expect(thrown).toBeInstanceOf(Error);
  const wire = `Error invoking remote method '${channel}': ${String(thrown)}`;
  expect(wire).not.toContain('[object Object]');
  const decoded = decodeIpcError(new Error(wire));
  harness.messages.push(decoded.message, JSON.stringify(decoded));
  return decoded;
}

/** Assert nothing a user could read contains internal detail. */
export function expectNoLeaks(base: string): void {
  for (const text of harness.messages) {
    expect(text).not.toContain('[object Object]');
    expect(text).not.toMatch(/[A-Za-z]:\\|\/Users\/|\bat \w+ \(|SELECT |INSERT |constraint failed/);
    expect(text).not.toContain(base);
  }
}

export function chooseFolder(folder: string): void {
  harness.dialogQueue.push({ canceled: false, filePaths: [folder] });
}

export function chooseFile(file: string): void {
  harness.dialogQueue.push({ canceled: false, filePaths: [file] });
}

/** Create a project through the secure create-with-dialog flow and open it. */
export async function createProject(
  parent: string,
  name: string,
  type: 'MOVIE' | 'SHORT_DRAMA' | 'SERIES' = 'MOVIE',
): Promise<{ projectId: string; root: string }> {
  chooseFolder(parent);
  const created = await call(PROJECT_CHANNELS.CREATE_WITH_DIALOG, { name, type });
  if (created.status !== 'CREATED') throw new Error('project was not created');
  const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, {
    projectId: created.project.projectId,
  })) as string;
  return { projectId: created.project.projectId as string, root };
}

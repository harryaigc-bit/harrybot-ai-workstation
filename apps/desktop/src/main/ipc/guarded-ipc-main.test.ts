import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      handlers.set(channel, listener);
    },
    removeHandler: (channel: string) => handlers.delete(channel),
  },
}));

import { configureLegacyIpcGuard, guardedIpcMain, legacyIpcMain } from './legacy-ipc-boundary';

const TRUSTED = { id: 'app' };
const call = (channel: string, sender: unknown, request?: unknown): Promise<unknown> => {
  const handler = handlers.get(channel);
  if (!handler) throw new Error('not registered');
  return Promise.resolve(handler({ sender }, request));
};

describe('guardedIpcMain (sender and named-project rules only)', () => {
  beforeEach(() => {
    handlers.clear();
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === TRUSTED,
      getActiveProjectId: () => 'open-project',
    });
  });

  it('refuses a sender that is not the application window, readably', async () => {
    guardedIpcMain.handle('hairuibo:x:y', () => ({ ok: true }));
    await expect(call('hairuibo:x:y', { id: 'other' })).rejects.toThrow(/HAIRUIBO_PROJECT_E_0017/);
  });

  it('refuses a request that names a project other than the open one', async () => {
    guardedIpcMain.handle('hairuibo:x:y', () => ({ ok: true }));
    await expect(call('hairuibo:x:y', TRUSTED, { projectId: 'someone-else' })).rejects.toThrow();
    await expect(call('hairuibo:x:y', TRUSTED, { projectId: 'open-project' })).resolves.toEqual({
      ok: true,
    });
  });

  it('leaves request shape and response envelope to the handler', async () => {
    guardedIpcMain.handle('hairuibo:x:y', (_event, request: never) => ({
      ok: false,
      echoed: request,
    }));
    await expect(call('hairuibo:x:y', TRUSTED, 'not an object')).resolves.toEqual({
      ok: false,
      echoed: 'not an object',
    });
  });

  it('applies no rule when no guard is configured (single-handler unit tests)', async () => {
    configureLegacyIpcGuard(null);
    guardedIpcMain.handle('hairuibo:x:y', () => 'fine');
    await expect(call('hairuibo:x:y', { id: 'anyone' })).resolves.toBe('fine');
  });

  it('refuses a sub-frame of the trusted window, for both wrappers', async () => {
    const window = { id: 'app', mainFrame: { id: 'main' } };
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === window,
      getActiveProjectId: () => null,
    });
    guardedIpcMain.handle('hairuibo:x:guarded', () => 'ok');
    legacyIpcMain.handle('hairuibo:x:legacy', () => 'ok');
    for (const channel of ['hairuibo:x:guarded', 'hairuibo:x:legacy']) {
      const handler = handlers.get(channel)!;
      await expect(
        Promise.resolve(handler({ sender: window, senderFrame: { id: 'iframe' } }, undefined)),
      ).rejects.toThrow(/HAIRUIBO_PROJECT_E_0017/);
      await expect(
        Promise.resolve(handler({ sender: window, senderFrame: window.mainFrame }, undefined)),
      ).resolves.toBe('ok');
    }
  });

  it('turns an unexpected throw of a handler into a readable rejection without the raw message', async () => {
    guardedIpcMain.handle('hairuibo:x:y', () => {
      throw new Error(String.raw`SQLITE_ERROR C:\Users\secret\project.db`);
    });
    const error = await call('hairuibo:x:y', TRUSTED).catch((reason: unknown) => reason);
    expect(String((error as Error).message)).not.toContain('secret');
    expect(String((error as Error).message)).toMatch(/[一-鿿]/u);
  });
});

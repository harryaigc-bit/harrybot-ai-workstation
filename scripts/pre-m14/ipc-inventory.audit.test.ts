/**
 * PRE-M14 AUDIT HARNESS (read-only evidence collection, not a product test).
 *
 * Loads the REAL main-process registration (`registerIpcHandlers`) and the REAL preload modules
 * under a mocked Electron, and records:
 *   - every channel registered with ipcMain.handle / ipcMain.on,
 *   - every function exposed through contextBridge (recursively, with its path),
 *   - the channel each exposed function actually invokes (called with an empty object),
 *   - every channel constant/event exported by @hairuibo/ipc-contracts.
 * Output: .tmp/pre-m14/artifacts/ipc-runtime-inventory.json
 */
import { it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const handled: { channel: string; kind: 'handle' | 'on' }[] = [];
const exposed: Record<string, unknown> = {};
const invoked: string[] = [];
const subscribed: string[] = [];
let capture: string[] | null = null;

vi.mock('../../apps/desktop/node_modules/electron/index.js', () => {
  class FakeWebContentsView {}
  return {
    ipcMain: {
      handle: (channel: string) => handled.push({ channel, kind: 'handle' }),
      on: (channel: string) => handled.push({ channel, kind: 'on' }),
      removeHandler: () => undefined,
    },
    app: {
      on: () => undefined,
      getPath: () => tmpdir(),
      getVersion: () => '0.0.0',
      isPackaged: false,
    },
    dialog: {},
    shell: {},
    BrowserWindow: { getAllWindows: () => [] },
    WebContentsView: FakeWebContentsView,
    contextBridge: {
      exposeInMainWorld: (name: string, api: unknown) => {
        exposed[name] = api;
      },
    },
    ipcRenderer: {
      invoke: (channel: string) => {
        invoked.push(channel);
        capture?.push(channel);
        return Promise.resolve({ ok: true, value: {} });
      },
      send: (channel: string) => capture?.push(channel),
      on: (channel: string) => {
        subscribed.push(channel);
        capture?.push(`event:${channel}`);
      },
      removeListener: () => undefined,
    },
  };
});

function walk(
  value: unknown,
  path: string,
  out: { path: string; fn: (...a: unknown[]) => unknown }[],
): void {
  if (typeof value === 'function') out.push({ path, fn: value as (...a: unknown[]) => unknown });
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`, out);
}

it('collects the real IPC/preload surface', async () => {
  const contracts = (await import('../../packages/ipc-contracts/src/index')) as Record<
    string,
    unknown
  >;
  const groups: Record<string, Record<string, string>> = {};
  for (const [name, value] of Object.entries(contracts))
    if (/_(CHANNELS|EVENTS)$/u.test(name) && value && typeof value === 'object')
      groups[name] = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );

  const { registerIpcHandlers } = await import('../../apps/desktop/src/main/ipc/handlers');
  registerIpcHandlers();

  await import('../../apps/desktop/src/preload/index');
  await import('../../apps/desktop/src/preload/comfy-overlay');
  const functions: { path: string; fn: (...a: unknown[]) => unknown }[] = [];
  for (const [name, api] of Object.entries(exposed)) walk(api, name, functions);
  const mapping: { path: string; channels: string[]; error: string | null }[] = [];
  for (const { path, fn } of functions) {
    capture = [];
    let error: string | null = null;
    try {
      const result = fn({}, () => undefined);
      if (result && typeof (result as Promise<unknown>).then === 'function')
        await (result as Promise<unknown>).catch((reason: unknown) => {
          error = reason instanceof Error ? reason.message.slice(0, 160) : String(reason);
        });
    } catch (reason) {
      error = reason instanceof Error ? reason.message.slice(0, 160) : String(reason);
    }
    mapping.push({ path, channels: [...new Set(capture)], error });
    capture = null;
  }

  const out = resolve(__dirname, '../../.tmp/pre-m14/artifacts');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'ipc-runtime-inventory.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        contractGroups: groups,
        handled,
        exposedRoots: Object.keys(exposed),
        preload: mapping,
      },
      null,
      2,
    ),
  );
});

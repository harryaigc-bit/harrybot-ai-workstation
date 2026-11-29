import { afterEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const handles = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      handles.set(channel, handler),
    removeHandler: (channel: string) => handles.delete(channel),
    on: vi.fn(),
  },
  BrowserWindow: { getAllWindows: () => [] },
  app: { getPath: () => tmpdir(), on: vi.fn() },
  dialog: {},
}));

import { REFERENCE_LIBRARY_CHANNELS } from '@hairuibo/ipc-contracts';
import { registerReferenceLibraryHandlers } from './reference-library-handlers';
import { ReferenceLibraryHost } from '../reference-library/host';
import { createTestPackage, type TestPackage } from '../reference-library/test-package';

const sender = { id: 'app-window' };
const event = (from: unknown = sender): { sender: unknown } => ({ sender: from });
const call = async (channel: string, request: unknown, from?: unknown): Promise<unknown> => {
  const handler = handles.get(channel);
  if (!handler) throw new Error(`no handler for ${channel}`);
  return handler(event(from), request);
};

let pkg: TestPackage | null = null;
let userData: string | null = null;
let dispose: (() => void) | null = null;
const hosts: ReferenceLibraryHost[] = [];
afterEach(() => {
  dispose?.();
  for (const host of hosts.splice(0)) host.dispose();
  dispose = null;
  pkg?.cleanup();
  pkg = null;
  if (userData) rmSync(userData, { recursive: true, force: true });
  userData = null;
});

function trackHost(
  deps: ConstructorParameters<typeof ReferenceLibraryHost>[0],
): ReferenceLibraryHost {
  const host = new ReferenceLibraryHost(deps);
  hosts.push(host);
  return host;
}

function setup(picked: string | null = null): ReferenceLibraryHost {
  pkg = createTestPackage();
  userData = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-user-'));
  const host = trackHost({
    userDataDirectory: userData,
    environment: { HAIRUIBO_REFERENCE_LIBRARY_DIR: pkg.directory },
  });
  dispose = registerReferenceLibraryHandlers({
    isTrustedSender: (value) => value === sender,
    host: () => host,
    localEntries: async () => null,
    pickDirectory: async () => picked,
  });
  return host;
}

describe('reference library IPC', () => {
  it('registers every channel and only serves application windows', async () => {
    setup();
    for (const channel of Object.values(REFERENCE_LIBRARY_CHANNELS))
      expect(handles.get(channel), channel).toBeTypeOf('function');
    await expect(call(REFERENCE_LIBRARY_CHANNELS.STATUS, {}, { id: 'other' })).rejects.toBeTruthy();
    const status = (await call(REFERENCE_LIBRARY_CHANNELS.STATUS, {})) as {
      state: string;
      version: string;
    };
    expect(status).toMatchObject({ state: 'ready', version: 'T1' });
  });

  it('answers catalog, facets, list, get and search from the package', async () => {
    setup();
    const catalog = (await call(REFERENCE_LIBRARY_CHANNELS.CATALOG, {})) as {
      libraries: unknown[];
    };
    expect(catalog.libraries).toHaveLength(10);
    const tree = (await call(REFERENCE_LIBRARY_CHANNELS.TREE, {})) as {
      libraries: { id: string; builtinCount: number }[];
    };
    expect(tree.libraries.map((item) => item.id)).toHaveLength(10);
    expect(tree.libraries.find((item) => item.id === 'COSTUME')?.builtinCount).toBe(5);
    const entries = (await call(REFERENCE_LIBRARY_CHANNELS.ENTRIES, {
      library: 'COSTUME',
      category: ['造型参考'],
      pageSize: 10,
    })) as { total: number };
    expect(entries.total).toBe(3);
    await expect(
      call(REFERENCE_LIBRARY_CHANNELS.ENTRIES, { library: 'FACE' }),
    ).rejects.toBeDefined();
    await expect(
      call(REFERENCE_LIBRARY_CHANNELS.ENTRIES, {
        library: 'COSTUME',
        category: ['a', 'b', 'c', 'd'],
      }),
    ).rejects.toBeDefined();
    const list = (await call(REFERENCE_LIBRARY_CHANNELS.LIST, {
      table: 'face_references',
      filters: [{ column: 'section_zh', values: ['纯脸'] }],
      page: 0,
      pageSize: 10,
    })) as { total: number };
    expect(list.total).toBe(2);
    const detail = (await call(REFERENCE_LIBRARY_CHANNELS.GET, { table: 'costumes', id: 1 })) as {
      images: unknown[];
    };
    expect(detail.images).toHaveLength(3);
    expect(await call(REFERENCE_LIBRARY_CHANNELS.GET, { table: 'costumes', id: 999 })).toBeNull();
    const search = (await call(REFERENCE_LIBRARY_CHANNELS.SEARCH, { query: '咏春拳' })) as {
      total: number;
    };
    expect(search.total).toBe(1);
    const facets = (await call(REFERENCE_LIBRARY_CHANNELS.FACETS, { table: 'costumes' })) as {
      facets: { column: string }[];
    };
    expect(facets.facets.map((facet) => facet.column)).toContain('category');
    const verify = (await call(REFERENCE_LIBRARY_CHANNELS.VERIFY, {})) as { ok: boolean };
    expect(verify.ok).toBe(true);
  });

  it('refuses malformed requests before anything runs', async () => {
    setup();
    const bad: [string, unknown][] = [
      [REFERENCE_LIBRARY_CHANNELS.LIST, { table: 'sqlite_master' }],
      [REFERENCE_LIBRARY_CHANNELS.LIST, { table: 'actions', extra: 1 }],
      [REFERENCE_LIBRARY_CHANNELS.LIST, { table: 'actions', pageSize: 5000 }],
      [REFERENCE_LIBRARY_CHANNELS.LIST, { table: 'actions', page: -1 }],
      [
        REFERENCE_LIBRARY_CHANNELS.LIST,
        { table: 'actions', filters: [{ column: 'a; b', values: [] }] },
      ],
      [
        REFERENCE_LIBRARY_CHANNELS.LIST,
        { table: 'actions', filters: [{ column: 'category', values: [1] }] },
      ],
      [
        REFERENCE_LIBRARY_CHANNELS.LIST,
        { table: 'actions', filters: [{ column: 'category', values: [], x: 1 }] },
      ],
      [REFERENCE_LIBRARY_CHANNELS.GET, { table: 'actions', id: 'x' }],
      [REFERENCE_LIBRARY_CHANNELS.GET, { table: 'actions' }],
      [REFERENCE_LIBRARY_CHANNELS.SEARCH, { query: '' }],
      [REFERENCE_LIBRARY_CHANNELS.SEARCH, { query: 'x'.repeat(201) }],
      [REFERENCE_LIBRARY_CHANNELS.SEARCH, { query: 'a', library: 'NOPE' }],
      [REFERENCE_LIBRARY_CHANNELS.STATUS, { directory: 'C:/' }],
    ];
    for (const [channel, request] of bad)
      await expect(call(channel, request), JSON.stringify(request)).rejects.toBeTruthy();
  });

  it('with no package it says so (status) and the data channels refuse in plain words', async () => {
    userData = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-user-'));
    const host = trackHost({ userDataDirectory: userData, environment: {} });
    dispose = registerReferenceLibraryHandlers({
      isTrustedSender: (value) => value === sender,
      host: () => host,
      localEntries: async () => null,
      pickDirectory: async () => null,
    });
    const status = (await call(REFERENCE_LIBRARY_CHANNELS.STATUS, {})) as {
      state: string;
      directorySource: string;
      message: string;
    };
    expect(status).toMatchObject({ state: 'missing', directorySource: 'default' });
    expect(status.message).toContain('reference-library');
    await expect(call(REFERENCE_LIBRARY_CHANNELS.LIST, { table: 'actions' })).rejects.toBeTruthy();
  });

  it('choosing a directory validates it, remembers it in the app data (not in the package), and can be reset', async () => {
    pkg = createTestPackage();
    userData = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-user-'));
    const host = trackHost({ userDataDirectory: userData, environment: {} });
    let pick: string | null = pkg.directory;
    dispose = registerReferenceLibraryHandlers({
      isTrustedSender: (value) => value === sender,
      host: () => host,
      localEntries: async () => null,
      pickDirectory: async () => pick,
    });
    const chosen = (await call(REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY, {})) as {
      state: string;
      directorySource: string;
    };
    expect(chosen).toMatchObject({ state: 'ready', directorySource: 'saved' });
    expect(JSON.parse(readFileSync(join(userData, 'reference-library.json'), 'utf8'))).toEqual({
      directory: pkg.directory,
    });
    pick = null; // the dialog was cancelled
    expect(await call(REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY, {})).toBeNull();
    pick = userData; // a directory without a package is refused and nothing is saved over the good choice
    await expect(call(REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY, {})).rejects.toBeTruthy();
    expect(
      JSON.parse(readFileSync(join(userData, 'reference-library.json'), 'utf8')).directory,
    ).toBe(pkg.directory);
    const reset = (await call(REFERENCE_LIBRARY_CHANNELS.RESET_DIRECTORY, {})) as {
      state: string;
      directorySource: string;
    };
    expect(reset).toMatchObject({ state: 'missing', directorySource: 'default' });
  });

  it('the app’s own database is not accepted as a package', async () => {
    pkg = createTestPackage();
    userData = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-user-'));
    const Database = (await import('better-sqlite3')).default;
    const own = new Database(join(userData, 'database.db'));
    own.exec('CREATE TABLE t_database_entry (id TEXT)');
    own.close();
    const host = trackHost({ userDataDirectory: userData, environment: {} });
    dispose = registerReferenceLibraryHandlers({
      isTrustedSender: (value) => value === sender,
      host: () => host,
      localEntries: async () => null,
      pickDirectory: async () => userData,
    });
    await expect(call(REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY, {})).rejects.toBeTruthy();
    writeFileSync(join(userData, 'noop'), '');
  });
});

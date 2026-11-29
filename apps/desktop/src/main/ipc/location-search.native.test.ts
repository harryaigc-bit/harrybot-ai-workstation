import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  LocationService,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { LOCATION_CHANNELS, type LocationSearchRequest } from '@hairuibo/ipc-contracts';

const state = vi.hoisted(() => ({
  db: null as ReturnType<DatabaseClient['getDb']> | null,
  handlers: new Map<string, (event: unknown, request: LocationSearchRequest) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (
      channel: string,
      handler: (event: unknown, request: LocationSearchRequest) => Promise<unknown>,
    ) => state.handlers.set(channel, handler),
  },
}));
vi.mock('./project-session-access', () => ({
  getSharedProjectSession: () => ({ getDb: () => state.db }),
  getGlobalDatabase: vi.fn(),
  setGlobalDatabaseInitializer: vi.fn(),
}));

import { registerDatabaseEntryHandlers } from './database-entry-handlers';

describe('Location search IPC query parity with public native service', () => {
  const tempBase = resolve('../../.tmp/m09/a02-location-ipc');
  let directory: string;
  let client: DatabaseClient;
  let service: LocationService;

  beforeEach(() => {
    mkdirSync(tempBase, { recursive: true });
    directory = mkdtempSync(join(tempBase, 'case-'));
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: directory });
    client.connect();
    const db = client.getDb();
    state.db = db;
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      "INSERT INTO t_project (id, name, type, storage_path) VALUES ('p', 'P', 'MOVIE', 'unused')",
    ).run();
    service = new LocationService(db);
    state.handlers.clear();
    registerDatabaseEntryHandlers();
  });

  afterEach(() => {
    state.db = null;
    client?.dispose();
    if (directory && resolve(directory).startsWith(tempBase + sep)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function invoke(request: LocationSearchRequest) {
    const handler = state.handlers.get(LOCATION_CHANNELS.LOCATION_SEARCH);
    if (!handler) throw new Error('Location search handler was not registered');
    return handler({}, request);
  }

  it('passes query before pagination through the existing handler', async () => {
    service.createLocation({ projectId: 'p', name: 'unrelated', sortOrder: 0 });
    const match = service.createLocation({
      projectId: 'p',
      name: 'selected',
      sortOrder: 1,
      architectureSummary: 'needle',
    });
    const request = { projectId: 'p', query: 'needle', limit: 1, offset: 0 };
    expect(await invoke(request)).toMatchObject({ records: [{ id: match.id }], total: 1 });
    expect(await invoke(request)).toEqual(service.listLocations('p', request));
  });

  it('preserves literal query and archive selection through IPC', async () => {
    service.createLocation({ projectId: 'p', name: 'broad' });
    const match = service.createLocation({ projectId: 'p', name: '100% literal' });
    service.archiveLocation(match.id, 'p');
    expect(await invoke({ projectId: 'p', query: '%', includeArchived: true })).toMatchObject({
      records: [{ id: match.id }],
      total: 1,
    });
    expect(await invoke({ projectId: 'p', query: '%', includeArchived: false })).toEqual({
      records: [],
      total: 0,
    });
  });
});

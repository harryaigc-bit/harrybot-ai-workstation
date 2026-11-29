/**
 * Canonical FACS production chain through the real FACS IPC handlers:
 * first IPC call opens a clean database.db → GLOBAL migrations → canonical
 * version check → FACS list. The renderer's isBuiltIn is never honoured.
 *
 * Uses a temporary userData directory; only this isolated test database is seeded.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DATABASE_ENTRY_CHANNELS } from '@hairuibo/ipc-contracts';

const userDataPath = mkdtempSync(join(tmpdir(), 'facs-ipc-userdata-'));
const handlerMap = new Map<string, (...args: unknown[]) => unknown>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerMap.set(channel, handler);
    },
    on: vi.fn(),
  },
  app: {
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    getPath: vi.fn(() => userDataPath),
  },
}));

interface FacsUnitDto {
  readonly id: string;
  readonly auNumber: string;
  readonly isBuiltIn: number;
}

async function invoke<TResult>(channel: string, request: unknown): Promise<TResult> {
  const handler = handlerMap.get(channel);
  if (handler === undefined) {
    throw new Error(`No handler for ${channel}`);
  }
  return (await handler({}, request)) as TResult;
}

beforeAll(async () => {
  const { registerDatabaseEntryHandlers } = await import('./database-entry-handlers');
  registerDatabaseEntryHandlers();
  await invoke(DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST, {});
});

afterAll(() => {
  try {
    rmSync(userDataPath, { recursive: true, force: true });
  } catch {
    // Windows keeps database.db locked while the handler singleton holds it open.
  }
});

describe('FACS IPC on a clean GLOBAL database', () => {
  it('the first FACS IPC call initializes database.db and lists 31 canonical AUs', async () => {
    const units = await invoke<FacsUnitDto[]>(DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST, {});
    expect(units.filter((u) => u.isBuiltIn === 1)).toHaveLength(31);
  });

  it('a renderer request with isBuiltIn=1 creates only a custom unit', async () => {
    const created = await invoke<FacsUnitDto>(DATABASE_ENTRY_CHANNELS.FACS_UNIT_CREATE, {
      auNumber: 'AU_IPC_USER',
      name: 'renderer-created',
      isBuiltIn: 1,
    });
    expect(created.isBuiltIn).toBe(0);

    const updated = await invoke<FacsUnitDto>(DATABASE_ENTRY_CHANNELS.FACS_UNIT_UPDATE, {
      id: created.id,
      name: 'renamed',
      isBuiltIn: 1,
    });
    expect(updated.isBuiltIn).toBe(0);

    const units = await invoke<FacsUnitDto[]>(DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST, {});
    expect(units.filter((u) => u.isBuiltIn === 0).map((u) => [u.auNumber, u.isBuiltIn])).toEqual([
      ['AU_IPC_USER', 0],
    ]);

    await invoke(DATABASE_ENTRY_CHANNELS.FACS_UNIT_DELETE, { id: created.id });
    expect(await invoke<FacsUnitDto[]>(DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST, {})).toHaveLength(
      31,
    );
  });
});

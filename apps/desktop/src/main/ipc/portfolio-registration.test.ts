import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PORTFOLIO_CHANNELS } from '@hairuibo/ipc-contracts';
const mocked = vi.hoisted(() => ({
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  run: vi.fn(),
  factory: vi.fn(),
  window: { isDestroyed: () => false, webContents: { mainFrame: {} } },
}));
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      mocked.handles.set(channel, handler),
    removeHandler: (channel: string) => mocked.handles.delete(channel),
    on: vi.fn(),
  },
  app: { getVersion: () => '0.0.0', on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [mocked.window] },
}));
vi.mock('./portfolio-service-factory', () => ({ getPortfolioMainService: mocked.factory }));
vi.mock('./project-handlers', () => ({ registerProjectHandlers: vi.fn() }));
vi.mock('./asset-handlers', () => ({ registerAssetHandlers: vi.fn() }));
vi.mock('./character-handlers', () => ({ registerCharacterHandlers: vi.fn() }));
vi.mock('./story-handlers', () => ({ registerStoryHandlers: vi.fn() }));
vi.mock('./database-entry-handlers', () => ({
  registerDatabaseEntryHandlers: vi.fn(),
  getSharedGlobalDb: vi.fn(),
}));
vi.mock('./world-map-handlers', () => ({ registerWorldMapHandlers: () => vi.fn() }));
vi.mock('./prompt-handlers', () => ({ registerPromptHandlers: () => vi.fn() }));
import { registerIpcHandlers } from './handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
it('real Main composition registers every typed Portfolio channel and dispatches validated snapshots', async () => {
  mocked.factory.mockResolvedValue({ run: mocked.run });
  mocked.run.mockResolvedValue({ production: null });
  registerIpcHandlers();
  for (const channel of Object.values(PORTFOLIO_CHANNELS))
    expect(mocked.handles.get(channel)).toBeTypeOf('function');
  const handler = mocked.handles.get(PORTFOLIO_CHANNELS.LOAD);
  if (!handler) throw new Error('Main load handler missing.');
  const scope = {
    projectId: randomUUID(),
    sessionId: 'session',
    requestId: randomUUID(),
    revision: 0,
  };
  const event = {
    sender: mocked.window.webContents,
    senderFrame: mocked.window.webContents.mainFrame,
  };
  expect(await handler(event, scope)).toEqual({ production: null });
  expect(mocked.run).toHaveBeenCalledWith(PORTFOLIO_CHANNELS.LOAD, scope);
  mocked.factory.mockClear();
  await expect(handler(event, { ...scope, apiKey: 'forbidden' })).rejects.toBeDefined();
  expect(mocked.factory).not.toHaveBeenCalled();
  mocked.factory.mockRejectedValue(new Error('SQLITE C:/secret token=raw'));
  await expect(handler(event, scope)).rejects.toMatchObject({
    message: 'Portfolio production operation could not be completed.',
  });
  const dispose = registerPortfolioHandlers();
  dispose();
  for (const channel of Object.values(PORTFOLIO_CHANNELS))
    expect(mocked.handles.has(channel)).toBe(false);
});

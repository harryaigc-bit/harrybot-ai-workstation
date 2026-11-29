import { expect, it, vi } from 'vitest';

const handles = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      handles.set(channel, handler),
    removeHandler: (channel: string) => handles.delete(channel),
    on: vi.fn(),
  },
  app: { getVersion: () => '0.0.0', on: vi.fn() },
}));
vi.mock('./project-handlers', () => ({ registerProjectHandlers: vi.fn() }));
vi.mock('./asset-handlers', () => ({ registerAssetHandlers: vi.fn() }));
vi.mock('./character-handlers', () => ({ registerCharacterHandlers: vi.fn() }));
vi.mock('./story-handlers', () => ({ registerStoryHandlers: vi.fn() }));
vi.mock('./database-entry-handlers', () => ({
  registerDatabaseEntryHandlers: vi.fn(),
  getSharedGlobalDb: vi.fn(),
}));
vi.mock('./world-map-handlers', () => ({ registerWorldMapHandlers: () => vi.fn() }));
import { registerIpcHandlers } from './handlers';

it('registers the formal Prompt Workspace public operations in the real Main composition', () => {
  registerIpcHandlers();
  for (const action of [
    'load',
    'build-context',
    'generate',
    'compile',
    'save',
    'set-active',
    'edit',
    'clear-versions',
    'evaluate-stale',
    'build-execution',
    'resolve-provider',
    'model-options',
    'cancel',
  ]) {
    expect(handles.get(`hairuibo:prompt:${action}`), action).toBeTypeOf('function');
  }
});

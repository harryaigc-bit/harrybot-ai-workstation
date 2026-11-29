/**
 * Boundary of the FACS handlers (hairuibo:facsknowledge:*, hairuibo:dbentry:expression-authoring-*,
 * hairuibo:asset:read-model): the three modules register through `guardedIpcMain`, so
 *   - a caller that is not the application window (or a sub-frame of it) is refused before any service runs;
 *   - a request that names a project must name the open one;
 *   - the handler's own response envelope is left alone, and an unexpected throw leaves as a readable rejection.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASSET_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  FACS_KNOWLEDGE_CHANNELS,
} from '@hairuibo/ipc-contracts';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
  app: { getAppPath: () => '', isPackaged: false },
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      handlers.set(channel, listener);
    },
    removeHandler: (channel: string) => handlers.delete(channel),
  },
}));
vi.mock('./database-entry-handlers', () => ({ getSharedGlobalDb: vi.fn() }));

import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { registerFacsKnowledgeHandlers } from './facs-knowledge-handlers';
import { registerExpressionAuthoringHandlers } from './expression-authoring-handlers';
import { registerModelAssetHandler } from './model-asset-handler';

const WINDOW = { id: 'window', mainFrame: { id: 'main' } };
const PROJECT = 'project-open';
const knowledge = { handle: vi.fn(async (channel: string) => ({ ok: true, channel })) };
const authoring = {
  load: vi.fn(async () => ({ ok: true as const, data: 'load' })),
  save: vi.fn(async () => ({ ok: true as const, data: 'save' })),
};
const session = { getCurrentContext: () => null, getDb: vi.fn() };

const CHANNELS = [
  ...Object.values(FACS_KNOWLEDGE_CHANNELS),
  DATABASE_ENTRY_CHANNELS.EXPRESSION_AUTHORING_LOAD,
  DATABASE_ENTRY_CHANNELS.EXPRESSION_AUTHORING_SAVE,
  ASSET_CHANNELS.READ_MODEL,
] as readonly string[];

const call = (
  channel: string,
  request: unknown,
  event: { sender: unknown; senderFrame?: unknown } = {
    sender: WINDOW,
    senderFrame: WINDOW.mainFrame,
  },
): Promise<unknown> => {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`not registered: ${channel}`);
  return Promise.resolve(handler(event, request));
};

describe('FACS handler boundary', () => {
  beforeEach(() => {
    handlers.clear();
    vi.clearAllMocks();
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === WINDOW,
      getActiveProjectId: () => PROJECT,
    });
    registerFacsKnowledgeHandlers(knowledge as never);
    registerExpressionAuthoringHandlers(authoring as never);
    registerModelAssetHandler(session as never);
  });

  it('registers every FACS channel', () => {
    for (const channel of CHANNELS) expect(handlers.has(channel), channel).toBe(true);
  });

  it('refuses a caller that is not the application window before any service runs', async () => {
    for (const channel of CHANNELS) {
      await expect(call(channel, {}, { sender: { id: 'other' } }), channel).rejects.toThrow(
        /HAIRUIBO_PROJECT_E_0017/,
      );
    }
    expect(knowledge.handle).not.toHaveBeenCalled();
    expect(authoring.load).not.toHaveBeenCalled();
    expect(authoring.save).not.toHaveBeenCalled();
    expect(session.getDb).not.toHaveBeenCalled();
  });

  it('refuses a sub-frame of the application window', async () => {
    const subFrame = { id: 'iframe' };
    for (const channel of CHANNELS) {
      await expect(
        call(channel, {}, { sender: WINDOW, senderFrame: subFrame }),
        channel,
      ).rejects.toThrow(/HAIRUIBO_PROJECT_E_0017/);
    }
    expect(knowledge.handle).not.toHaveBeenCalled();
  });

  it('refuses a request that names a project other than the open one', async () => {
    for (const channel of CHANNELS) {
      await expect(call(channel, { projectId: 'someone-else' }), channel).rejects.toThrow();
    }
    expect(knowledge.handle).not.toHaveBeenCalled();
    expect(authoring.save).not.toHaveBeenCalled();
  });

  it('serves the application window and keeps the handler envelope unchanged', async () => {
    await expect(call(FACS_KNOWLEDGE_CHANNELS.GET_STATUS, undefined)).resolves.toEqual({
      ok: true,
      channel: FACS_KNOWLEDGE_CHANNELS.GET_STATUS,
    });
    await expect(
      call(DATABASE_ENTRY_CHANNELS.EXPRESSION_AUTHORING_SAVE, { expressionId: null }),
    ).resolves.toEqual({ ok: true, data: 'save' });
    // the handler decides about the shape of its own request: a non-object is passed on, not pre-judged
    await call(FACS_KNOWLEDGE_CHANNELS.SEARCH, 'not an object');
    expect(knowledge.handle).toHaveBeenLastCalledWith(
      FACS_KNOWLEDGE_CHANNELS.SEARCH,
      'not an object',
    );
  });

  it('turns an unexpected throw into a readable rejection without the raw message', async () => {
    knowledge.handle.mockRejectedValueOnce(new Error('ENOENT C:\\Users\\secret\\pack.json'));
    const error = await call(FACS_KNOWLEDGE_CHANNELS.GET_STATUS, undefined).catch(
      (reason: unknown) => reason,
    );
    expect(String((error as Error).message)).not.toContain('secret');
    expect(String((error as Error).message)).toMatch(/[一-鿿]/u);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_CHANNELS } from '@hairuibo/ipc-contracts';
import { ProjectRestoreService } from '@hairuibo/project-core';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, request: unknown) => Promise<unknown>>(),
  context: null as { projectId: string; projectRoot: string; readOnly: boolean } | null,
  events: [] as string[],
  closeError: null as Error | null,
}));
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, request: unknown) => Promise<unknown>) =>
      h.handlers.set(channel, handler),
  },
  app: { getVersion: () => 'test' },
}));
vi.mock('./project-session-access', () => ({
  getSharedProjectSession: () => ({
    getCurrentContext: () => h.context,
    close: async () => {
      h.events.push('close');
      if (h.closeError) throw h.closeError;
      h.context = null;
    },
  }),
  getRegistryDatabase: async () => ({}),
}));
vi.mock('./project-close-hooks', () => ({ notifyProjectClosed: () => h.events.push('notify') }));

describe('PRECHECK restore closes only its target shared session', () => {
  beforeEach(() => {
    h.context = { projectId: 'p', projectRoot: 'C:/projects/p', readOnly: false };
    h.events = [];
    h.closeError = null;
  });
  async function restore(targetProjectRoot = 'C:/projects/p/.') {
    vi.spyOn(ProjectRestoreService.prototype, 'restore').mockImplementation(async () => {
      h.events.push('restore');
      return { projectRoot: targetProjectRoot, projectId: 'p', durationMs: 1 };
    });
    const { registerProjectHandlers } = await import('./project-handlers');
    registerProjectHandlers();
    return h.handlers.get(PROJECT_CHANNELS.RESTORE)!(
      {},
      { targetProjectRoot, archivePath: 'backup.hrproj' },
    );
  }
  it('closes and releases session consumers before swapping the same canonical target', async () => {
    await restore();
    expect(h.events).toEqual(['close', 'notify', 'restore']);
    expect(h.context).toBeNull();
  });
  it('keeps another project session open while restoring a different target', async () => {
    await restore('C:/projects/another');
    expect(h.events).toEqual(['restore']);
    expect(h.context?.projectId).toBe('p');
  });
  it('rejects replacing an active read-only target without closing or restoring', async () => {
    h.context!.readOnly = true;
    // G-01: the business code is kept and the Renderer-facing message is Chinese.
    await expect(restore()).rejects.toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      userMessage: '当前项目以只读方式打开，不能修改',
    });
    expect(h.events).toEqual([]);
    expect(h.context?.projectId).toBe('p');
  });
  it('aborts restore if the shared session cannot close', async () => {
    h.closeError = new Error('close blocked');
    // The internal failure text stays in the Main process (cause), not in the payload.
    const rejection = await restore().catch((e: unknown) => e);
    expect(rejection).toMatchObject({ code: 'UNKNOWN_ERROR', userMessage: '操作失败，请稍后重试' });
    expect((rejection as Error).message).not.toMatch(/close blocked/);
    expect(((rejection as Error).cause as Error).message).toBe('close blocked');
    expect(h.events).toEqual(['close']);
    expect(h.context?.projectId).toBe('p');
  });
});

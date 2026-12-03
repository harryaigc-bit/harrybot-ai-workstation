import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DraftSave } from './draft-save';
import { resetExitCoordinator } from './exit-coordinator';
import { confirmLeaveProject } from './leave-guards';

describe('DraftSave', () => {
  let dirtyCalls: boolean[] = [];

  beforeEach(() => {
    dirtyCalls = [];
    resetExitCoordinator();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      hairuiboAPI: {
        worldMapV2: {
          setDirty: vi.fn(async ({ dirty }: { dirty: boolean }) => {
            dirtyCalls.push(dirty);
            return dirty;
          }),
          onExit: vi.fn(() => () => undefined),
          decideClose: vi.fn(async () => true),
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps blocking leave while mounted if save fails, then releases guard and dirty state on unmount', async () => {
    const draft = new DraftSave();
    const unmount = draft.mount();
    const write = vi.fn(async () => {
      throw new Error('名称不能为空。');
    });

    draft.queue(write, null);
    expect(dirtyCalls).toEqual([true]);

    // While mounted, a failed write blocks leaving so the user can fix it.
    await expect(confirmLeaveProject('WINDOW_CLOSE')).resolves.toBe(false);
    expect(write).toHaveBeenCalledTimes(1);

    // Unmounting runs a best-effort flush and unconditionally releases the leave guard & dirty flag.
    unmount();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    await expect(confirmLeaveProject('WINDOW_CLOSE')).resolves.toBe(true);
    expect(dirtyCalls).toEqual([true, false]);
  });

  it('does not resurrect a failed in-flight write or re-dirty state after reset()', async () => {
    const draft = new DraftSave();
    const unmount = draft.mount();
    let rejectOld!: (err: Error) => void;
    const oldWrite = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectOld = reject;
        }),
    );

    draft.queue(oldWrite, null);
    const flushing = draft.tryFlush();
    await vi.waitFor(() => expect(oldWrite).toHaveBeenCalledTimes(1));

    // Reset while the old write is in flight, then reject the old write.
    draft.reset();
    rejectOld(new Error('old write failed after reset'));
    await expect(flushing).resolves.toBe(true);

    // Dirty flag must stay false, and oldWrite must not be re-queued on unmount.
    expect(dirtyCalls[dirtyCalls.length - 1]).toBe(false);
    unmount();
    await expect(confirmLeaveProject('WINDOW_CLOSE')).resolves.toBe(true);
    expect(oldWrite).toHaveBeenCalledTimes(1);

    // Also verify a new write queued after reset() is preserved even if the prior in-flight write fails.
    const draft2 = new DraftSave();
    const unmount2 = draft2.mount();
    let rejectOld2!: (err: Error) => void;
    const oldWrite2 = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectOld2 = reject;
        }),
    );
    const newWrite = vi.fn(async () => undefined);
    draft2.queue(oldWrite2, null);
    const flushingOld2 = draft2.tryFlush();
    await vi.waitFor(() => expect(oldWrite2).toHaveBeenCalledTimes(1));
    draft2.reset();
    draft2.queue(newWrite, null);
    const flushingNew = draft2.tryFlush();
    rejectOld2(new Error('old write 2 failed'));
    await expect(flushingOld2).resolves.toBe(true);
    await expect(flushingNew).resolves.toBe(true);
    expect(newWrite).toHaveBeenCalledTimes(1);
    unmount2();
  });

  it('survives StrictMode double-mount cleanup without clearing writes queued on remount', async () => {
    const draft = new DraftSave();
    let resolveCleanupFlush!: () => void;
    const unmountWrite = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCleanupFlush = resolve;
        }),
    );
    const unmount1 = draft.mount();
    draft.queue(unmountWrite, null);
    unmount1();
    await vi.waitFor(() => expect(unmountWrite).toHaveBeenCalledTimes(1));

    // StrictMode immediately remounts the same instance before unmount1's flush resolves.
    const unmount2 = draft.mount();
    const remountWrite = vi.fn(async () => undefined);
    draft.queue(remountWrite, null);

    // Completing unmount1's async cleanup must not clear remountWrite or drop the guard.
    resolveCleanupFlush();
    await Promise.resolve();
    await Promise.resolve();

    await expect(confirmLeaveProject('WINDOW_CLOSE')).resolves.toBe(true);
    expect(remountWrite).toHaveBeenCalledTimes(1);

    unmount2();
    await expect(confirmLeaveProject('WINDOW_CLOSE')).resolves.toBe(true);
  });
});

// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DraftSave } from '../shell/draft-save';
import { useAutosaveText } from './use-autosave-text';

describe('B1/B3 useAutosaveText and DraftSave', () => {
  it('re-queues latest value B on reset() when save A is in-flight, preventing stale A overwrite', async () => {
    let persisted = 'init';
    let releaseFirstSave!: () => void;
    let firstSaveStarted = false;
    const savedHistory: string[] = [];

    const save = (next: string): Promise<void> => {
      if (!firstSaveStarted) {
        firstSaveStarted = true;
        return new Promise<void>((resolve) => {
          releaseFirstSave = () => {
            persisted = next;
            savedHistory.push(next);
            resolve();
          };
        });
      }
      persisted = next;
      savedHistory.push(next);
      return Promise.resolve();
    };

    const { result } = renderHook(() => useAutosaveText('init', save, 5));

    await act(async () => {
      result.current.onChange('A');
      result.current.flush();
      await Promise.resolve();
    });
    expect(firstSaveStarted).toBe(true);

    // While 'A' save is still in-flight, reset to 'B'
    act(() => {
      result.current.reset('B');
    });
    expect(result.current.value).toBe('B');

    // Now finish in-flight write 'A' and wait for re-queued 'B' write to flush
    await act(async () => {
      releaseFirstSave();
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(persisted).toBe('B');
    expect(savedHistory[savedHistory.length - 1]).toBe('B');

    // Subsequent edit 'C' must still save normally
    await act(async () => {
      result.current.onChange('C');
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(persisted).toBe('C');
  });

  it('preserves failed pending write flag when DraftSave unmounts (B3)', async () => {
    const queue = new DraftSave();
    const unmount = queue.mount();
    queue.queue(async () => {
      throw new Error('save failed');
    }, null);
    unmount();
    await new Promise((r) => setTimeout(r, 20));
    // Re-mounting & queuing a succeeding write flushes cleanly without throwing
    const unmount2 = queue.mount();
    let retried = false;
    queue.queue(async () => {
      retried = true;
    }, null);
    expect(await queue.tryFlush()).toBe(true);
    expect(retried).toBe(true);
    unmount2();
  });
});

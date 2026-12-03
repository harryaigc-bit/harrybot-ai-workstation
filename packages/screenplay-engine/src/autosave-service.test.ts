/**
 * Autosave Service Tests (M07-16)
 *
 * Tests for:
 * - State machine: CLEAN → DIRTY → SAVING → CLEAN / SAVE_FAILED
 * - markDirty triggers debounce
 * - save success → CLEAN
 * - save failure → SAVE_FAILED, dirty remains
 * - Retry logic (max 3 retries)
 * - flush immediate save
 * - dispose cleanup
 * - contentVersion conflict detection
 * - Lifecycle flush contract
 * - Does not create ScriptVersion
 * - State change callbacks
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AutosaveService } from './autosave-service';
import type {
  AutosaveSaveTarget,
  AutosaveState,
  AutosaveStateChangeCallback,
} from './autosave-service';

// ============================================================================
// Mock Save Target
// ============================================================================

function createMockSaveTarget(): AutosaveSaveTarget & {
  saveCount: number;
  shouldFail: boolean;
  lastContentVersion: number;
} {
  const target = {
    saveCount: 0,
    shouldFail: false,
    lastContentVersion: 0,
    saveCurrent: vi.fn(async function (
      this: typeof target,
      _documentId: string,
      _projectId: string,
      contentVersion: number,
    ) {
      this.saveCount++;
      this.lastContentVersion = contentVersion;
      if (this.shouldFail) {
        throw new Error('Save failed');
      }
    }),
  };
  return target;
}

// ============================================================================
// Tests
// ============================================================================

describe('AutosaveService', () => {
  let saveTarget: ReturnType<typeof createMockSaveTarget>;
  let service: AutosaveService;

  beforeEach(() => {
    vi.useFakeTimers();
    saveTarget = createMockSaveTarget();
    service = new AutosaveService(saveTarget, undefined, {
      debounceMs: 100,
      maxRetries: 3,
      retryDelayMs: 200,
    });
    service.setDocument('doc-1', 'proj-1', 1);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ========================================================================
  // Initial State
  // ========================================================================

  describe('initial state', () => {
    it('should start in CLEAN state', () => {
      expect(service.getState()).toBe('CLEAN');
    });

    it('should not be dirty initially', () => {
      expect(service.isDirty()).toBe(false);
    });

    it('should have contentVersion from setDocument', () => {
      expect(service.getContentVersion()).toBe(1);
    });
  });

  // ========================================================================
  // markDirty
  // ========================================================================

  describe('markDirty', () => {
    it('should transition to DIRTY state', () => {
      service.markDirty();
      expect(service.getState()).toBe('DIRTY');
    });

    it('should set dirty flag', () => {
      service.markDirty();
      expect(service.isDirty()).toBe(true);
    });

    it('should increment contentVersion', () => {
      const before = service.getContentVersion();
      service.markDirty();
      expect(service.getContentVersion()).toBe(before + 1);
    });

    it('should start debounce timer that triggers save', () => {
      service.markDirty();
      expect(saveTarget.saveCount).toBe(0);

      vi.advanceTimersByTime(100);
      expect(saveTarget.saveCount).toBe(1);
    });

    it('should reset debounce timer on subsequent markDirty', () => {
      service.markDirty();
      vi.advanceTimersByTime(50); // half of debounce

      service.markDirty();
      vi.advanceTimersByTime(50); // should NOT trigger yet
      expect(saveTarget.saveCount).toBe(0);

      vi.advanceTimersByTime(50); // total 100ms after last markDirty
      expect(saveTarget.saveCount).toBe(1);
    });

    it('should not create ScriptVersion (saveTarget is generic, no version creation)', () => {
      service.markDirty();
      vi.advanceTimersByTime(100);
      // The saveTarget just calls saveCurrent, not createVersion
      expect(saveTarget.saveCount).toBe(1);
      // No version-specific calls are made
    });
  });

  // ========================================================================
  // save success
  // ========================================================================

  describe('save success', () => {
    it('should transition DIRTY → SAVING → CLEAN on success', async () => {
      const states: AutosaveState[] = [];
      service.onStateChange((newState) => states.push(newState));

      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);

      expect(states).toContain('DIRTY');
      expect(states).toContain('SAVING');
      expect(states).toContain('CLEAN');
      expect(service.getState()).toBe('CLEAN');
    });

    it('should clear dirty flag on success', async () => {
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      expect(service.isDirty()).toBe(false);
    });

    it('should update savedContentVersion on success', async () => {
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      expect(service.getSavedContentVersion()).toBe(service.getContentVersion());
    });
  });

  // ========================================================================
  // save failure
  // ========================================================================

  describe('save failure', () => {
    it('should transition to SAVE_FAILED on failure', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      expect(service.getState()).toBe('SAVE_FAILED');
    });

    it('should NOT clear dirty flag on failure', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      expect(service.isDirty()).toBe(true);
    });

    it('should schedule retry on failure', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100); // initial save
      expect(saveTarget.saveCount).toBe(1);

      await vi.advanceTimersByTimeAsync(200); // first retry
      expect(saveTarget.saveCount).toBe(2);
    });

    it('should stop retrying after max retries', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100); // initial save (1)
      expect(saveTarget.saveCount).toBe(1);

      await vi.advanceTimersByTimeAsync(200); // retry 1 (2)
      expect(saveTarget.saveCount).toBe(2);

      await vi.advanceTimersByTimeAsync(200); // retry 2 (3)
      expect(saveTarget.saveCount).toBe(3);

      await vi.advanceTimersByTimeAsync(200); // retry 3 (4)
      expect(saveTarget.saveCount).toBe(4);

      // No more retries
      await vi.advanceTimersByTimeAsync(200);
      expect(saveTarget.saveCount).toBe(4);
      expect(service.getState()).toBe('SAVE_FAILED');
    });

    it('should recover from SAVE_FAILED on successful retry', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100); // initial save fails
      expect(service.getState()).toBe('SAVE_FAILED');

      // Make subsequent saves succeed
      saveTarget.shouldFail = false;
      await vi.advanceTimersByTimeAsync(200); // retry succeeds
      expect(service.getState()).toBe('CLEAN');
      expect(service.isDirty()).toBe(false);
    });
  });

  // ========================================================================
  // flush
  // ========================================================================

  describe('flush', () => {
    it('drains edits made during a write before switching document', async () => {
      let finish!: () => void;
      const writes = vi.spyOn(saveTarget, 'saveCurrent');
      writes.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
      service.markDirty();
      const first = service.save();
      service.markDirty();
      const switching = service.setDocument('next', 'project', 7);
      await vi.advanceTimersByTimeAsync(100);
      expect(writes).toHaveBeenCalledTimes(1);
      finish();
      await Promise.all([first, switching]);
      expect(writes.mock.calls).toEqual([['doc-1', 'proj-1', 2], ['doc-1', 'proj-1', 3]]);
      expect(service.getSavedContentVersion()).toBe(7);
    });

    it('keeps the failing document available for retry', async () => {
      saveTarget.shouldFail = true;
      service.markDirty();
      await expect(service.setDocument('next', 'project', 7)).rejects.toThrow();
      expect(service.isDirty()).toBe(true);
      saveTarget.shouldFail = false;
      await service.dispose();
      expect(saveTarget.saveCurrent).toHaveBeenLastCalledWith('doc-1', 'proj-1', 2);
    });

    it('should immediately save pending changes', async () => {
      service.markDirty();
      // Don't advance debounce timer
      expect(saveTarget.saveCount).toBe(0);

      await service.flush();
      expect(saveTarget.saveCount).toBe(1);
      expect(service.getState()).toBe('CLEAN');
    });

    it('should cancel debounce timer and save immediately', async () => {
      service.markDirty();
      await service.flush();
      expect(saveTarget.saveCount).toBe(1);

      // Advance original debounce timer — should NOT trigger another save
      vi.advanceTimersByTime(100);
      expect(saveTarget.saveCount).toBe(1);
    });

    it('should do nothing if not dirty', async () => {
      await service.flush();
      expect(saveTarget.saveCount).toBe(0);
    });
  });

  // ========================================================================
  // dispose
  // ========================================================================

  describe('dispose', () => {
    it('should flush before disposal', async () => {
      service.markDirty();
      await service.dispose();
      expect(saveTarget.saveCount).toBe(1);
    });

    it('should ignore markDirty after disposal', async () => {
      await service.dispose();
      service.markDirty();
      expect(service.getState()).toBe('CLEAN');
      expect(service.isDirty()).toBe(false);
    });

    it('should ignore save after disposal', async () => {
      service.markDirty();
      await service.dispose();
      saveTarget.saveCount = 0;
      await service.save();
      expect(saveTarget.saveCount).toBe(0);
    });

    it('should clear timers on disposal', async () => {
      service.markDirty();
      await service.dispose();
      // Advance timers — should not trigger any save
      vi.advanceTimersByTime(200);
      expect(saveTarget.saveCount).toBe(1); // only the flush save
    });
  });

  // ========================================================================
  // contentVersion conflict
  // ========================================================================

  describe('contentVersion conflict', () => {
    it('should skip save if contentVersion has not changed', async () => {
      // Manually set dirty without incrementing contentVersion
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100); // first save succeeds
      expect(saveTarget.saveCount).toBe(1);
      expect(service.getState()).toBe('CLEAN');

      // Calling save() when not dirty is a no-op
      await service.save();
      expect(saveTarget.saveCount).toBe(1);
    });
  });

  // ========================================================================
  // Lifecycle flush contract
  // ========================================================================

  describe('lifecycle flush contract', () => {
    it('should flush pending changes before component is destroyed', async () => {
      service.markDirty();
      // Simulate component destruction
      await service.dispose();

      // Data was saved
      expect(saveTarget.saveCount).toBe(1);
      expect(service.isDirty()).toBe(false);
    });

    it('should ensure no data loss on dispose even with pending debounce', async () => {
      service.markDirty();
      // debounce timer is pending, but dispose should flush
      await service.dispose();
      expect(saveTarget.saveCount).toBe(1);
    });
  });

  // ========================================================================
  // State change callbacks
  // ========================================================================

  describe('onStateChange', () => {
    it('should notify on state transitions', async () => {
      const transitions: Array<{ from: AutosaveState; to: AutosaveState }> = [];
      service.onStateChange((newState, previousState) => {
        transitions.push({ from: previousState, to: newState });
      });

      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);

      expect(transitions.length).toBeGreaterThanOrEqual(2);
      expect(transitions[0]).toEqual({ from: 'CLEAN', to: 'DIRTY' });
    });

    it('should support removing callbacks', async () => {
      let callCount = 0;
      const callback: AutosaveStateChangeCallback = () => {
        callCount++;
      };

      service.onStateChange(callback);
      service.markDirty();
      expect(callCount).toBe(1);

      service.offStateChange(callback);
      service.markClean();
      expect(callCount).toBe(1); // not called again
    });
  });

  // ========================================================================
  // markClean
  // ========================================================================

  describe('markClean', () => {
    it('should transition to CLEAN and clear dirty', () => {
      service.markDirty();
      expect(service.isDirty()).toBe(true);

      service.markClean();
      expect(service.getState()).toBe('CLEAN');
      expect(service.isDirty()).toBe(false);
    });

    it('should cancel pending debounce timer', () => {
      service.markDirty();
      service.markClean();
      vi.advanceTimersByTime(100);
      expect(saveTarget.saveCount).toBe(0);
    });
  });

  // ========================================================================
  // No document set
  // ========================================================================

  describe('no document set', () => {
    it('should skip save when no document is set', async () => {
      const noDocService = new AutosaveService(saveTarget);
      noDocService.markDirty();
      await noDocService.save();
      expect(saveTarget.saveCount).toBe(0);
    });
  });

  // ========================================================================
  // Does not create ScriptVersion
  // ========================================================================

  describe('version creation', () => {
    it('should not create ScriptVersion on every save (no version API called)', async () => {
      service.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      // The saveTarget only receives saveCurrent — no version creation
      expect(saveTarget.saveCount).toBe(1);
      // Verify the saveTarget interface doesn't have version methods
      expect((saveTarget as unknown as Record<string, unknown>)['createVersion']).toBeUndefined();
    });
  });
});

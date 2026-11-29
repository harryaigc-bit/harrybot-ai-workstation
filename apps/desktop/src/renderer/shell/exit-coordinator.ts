/**
 * Window close / quit protection for the whole shell. Main holds a close or a quit while the renderer
 * reports unsaved work (one flag per window); the renderer then asks every registered leave guard with the
 * reason `WINDOW_CLOSE` — the world map and the FACS authoring workspace each show their own
 * 保存 / 不保存 / 取消 dialog — and answers main once. A single owner makes sure that one module's "clean"
 * cannot hide another module's unsaved work from main.
 */
import { useEffect } from 'react';
import { confirmLeaveProject } from './leave-guards';

interface ExitBridge {
  readonly setDirty: (request: { dirty: boolean }) => Promise<boolean>;
  readonly onExit: (handler: () => void) => () => void;
  readonly decideClose: (request: { allow: boolean }) => Promise<boolean>;
}

function bridge(): ExitBridge | null {
  try {
    const api = (window as unknown as { hairuiboAPI?: { worldMapV2?: ExitBridge } }).hairuiboAPI
      ?.worldMapV2;
    return api ?? null;
  } catch {
    return null;
  }
}

const dirtySources = new Set<symbol>();
let mirrored = false;

function publish(): void {
  const dirty = dirtySources.size > 0;
  if (dirty === mirrored) return;
  mirrored = dirty;
  const api = bridge();
  if (!api) return;
  void api.setDirty({ dirty }).catch(() => undefined);
}

/**
 * A module with unsaved work owns one source. `setDirty(true)` makes main hold a window close / quit;
 * `release()` (on unmount) clears it.
 */
export function createUnsavedSource(): {
  readonly setDirty: (dirty: boolean) => void;
  readonly release: () => void;
} {
  const id = Symbol('unsaved-source');
  return {
    setDirty: (dirty) => {
      if (dirty) dirtySources.add(id);
      else dirtySources.delete(id);
      publish();
    },
    release: () => {
      dirtySources.delete(id);
      publish();
    },
  };
}

/** Test seam: forget every source and the mirrored flag. */
export function resetExitCoordinator(): void {
  dirtySources.clear();
  mirrored = false;
}

/** Answers main's close / quit request through the leave guards. Mounted once by the shell. */
export function useExitCoordinator(): void {
  useEffect(() => {
    const api = bridge();
    if (!api) return undefined;
    return api.onExit(() => {
      void confirmLeaveProject('WINDOW_CLOSE')
        .then((allow) => api.decideClose({ allow }))
        .catch(() => api.decideClose({ allow: false }).catch(() => undefined));
    });
  }, []);
}

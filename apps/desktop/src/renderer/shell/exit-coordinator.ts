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
export function resetExitCoordinator(): void {
  dirtySources.clear();
  mirrored = false;
}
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

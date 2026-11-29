/**
 * Focus mode of a module: hides U1 and U2 so U3 has the whole width. It is view state only (nothing
 * of the module is re-rendered or remounted). A module turns it on while it is visible and off again
 * when it is left.
 */
import { useSyncExternalStore } from 'react';

let focused = false;
const listeners = new Set<() => void>();

export const shellFocus = {
  get: (): boolean => focused,
  set(next: boolean): void {
    if (next === focused) return;
    focused = next;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useShellFocus(): boolean {
  return useSyncExternalStore(shellFocus.subscribe, shellFocus.get);
}

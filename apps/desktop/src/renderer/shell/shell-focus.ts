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

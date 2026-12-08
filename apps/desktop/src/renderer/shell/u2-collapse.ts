import { useSyncExternalStore } from 'react';
import type { ShellModuleId } from './shell-types';
export const U2_COLLAPSIBLE: ReadonlySet<ShellModuleId> = new Set<ShellModuleId>([
  'prompts',
  'characters',
  'portfolio',
  'database',
  'workflow',
]);
export const isU2Collapsible = (id: ShellModuleId | null): boolean =>
  id !== null && U2_COLLAPSIBLE.has(id);
const STORAGE_KEY = 'hairuibo.shell.u2Collapsed';
function readStored(): ReadonlySet<ShellModuleId> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter(
        (id): id is ShellModuleId =>
          typeof id === 'string' && U2_COLLAPSIBLE.has(id as ShellModuleId),
      ),
    );
  } catch {
    return new Set();
  }
}
let collapsed: ReadonlySet<ShellModuleId> = readStored();
const listeners = new Set<() => void>();
export const u2Collapse = {
  snapshot: (): ReadonlySet<ShellModuleId> => collapsed,
  isCollapsed: (id: ShellModuleId): boolean => collapsed.has(id),
  toggle(id: ShellModuleId): void {
    if (!U2_COLLAPSIBLE.has(id)) return;
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    collapsed = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // a convenience only: the in-memory state stays authoritative
    }
    listeners.forEach((listener) => listener());
  },
  expandAll(): void {
    if (collapsed.size === 0) return;
    collapsed = new Set();
    try {
      window.localStorage.setItem(STORAGE_KEY, '[]');
    } catch {
      // a convenience only: the in-memory state stays authoritative
    }
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  reset(): void {
    collapsed = readStored();
    listeners.forEach((listener) => listener());
  },
};
export function useU2Collapsed(): ReadonlySet<ShellModuleId> {
  return useSyncExternalStore(u2Collapse.subscribe, u2Collapse.snapshot);
}

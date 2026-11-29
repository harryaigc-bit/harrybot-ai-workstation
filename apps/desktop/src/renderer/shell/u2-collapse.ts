/**
 * Per-module collapse of U2 (the second sidebar). Every module has its own state, initially expanded, so
 * collapsing 提示词 never touches 角色库 or any other module. It is view state only: a collapsed U2 stays
 * mounted (nothing is re-rendered or reset) and U3 simply takes the freed width. Only modules that really
 * have a U2 and no controller of their own are collapsible: 写作台 has its own sidebar control (focus
 * mode), ComfyUI and 总设置 have no U2.
 */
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
  /** Collapses / expands one module's U2; a module that is not collapsible is left alone. */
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
  /** Test support: forget everything (all modules expanded) and re-read storage. */
  reset(): void {
    collapsed = readStored();
    listeners.forEach((listener) => listener());
  },
};

export function useU2Collapsed(): ReadonlySet<ShellModuleId> {
  return useSyncExternalStore(u2Collapse.subscribe, u2Collapse.snapshot);
}

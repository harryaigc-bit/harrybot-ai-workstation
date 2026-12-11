import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { SeriesPlatform } from '@hairuibo/ipc-contracts';

export type ActiveWorkViewMode = 'SERIES_BIBLE' | 'WORK';

export interface ActiveWorkContextState {
  readonly platform: SeriesPlatform;
  readonly activePackName: string | null;
  readonly activeWorkId: string | null;
  readonly viewMode: ActiveWorkViewMode;
}

const DEFAULT_CONTEXT: ActiveWorkContextState = {
  platform: 'MOVIE',
  activePackName: null,
  activeWorkId: null,
  viewMode: 'WORK',
};

const STORAGE_PREFIX = 'hairuibo.shell.activeWorkContext.';
const SERIES_BIBLE_CHANGED_EVENT = 'hairuibo:series-bible-changed';
const listeners = new Set<() => void>();
const memoryCache = new Map<string, ActiveWorkContextState>();

export function emitSeriesBibleChanged(projectId?: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(SERIES_BIBLE_CHANGED_EVENT, { detail: { projectId: projectId ?? null } }),
  );
}

export function onSeriesBibleChanged(listener: (projectId: string | null) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event): void => {
    const detail = (event as CustomEvent<{ projectId?: string | null } | undefined>).detail;
    listener(detail?.projectId ?? null);
  };
  window.addEventListener(SERIES_BIBLE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(SERIES_BIBLE_CHANGED_EVENT, handler);
}

function storageKey(projectId: string): string {
  return `${STORAGE_PREFIX}${projectId}`;
}

function normalizeState(raw: unknown): ActiveWorkContextState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_CONTEXT;
  const rec = raw as Record<string, unknown>;
  const platform: SeriesPlatform = rec['platform'] === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const activePackName =
    typeof rec['activePackName'] === 'string' && rec['activePackName'].trim()
      ? rec['activePackName'].trim()
      : null;
  const activeWorkId =
    typeof rec['activeWorkId'] === 'string' && rec['activeWorkId'].trim()
      ? rec['activeWorkId'].trim()
      : null;
  const viewMode: ActiveWorkViewMode =
    rec['viewMode'] === 'SERIES_BIBLE' && activePackName !== null && activeWorkId === null
      ? 'SERIES_BIBLE'
      : 'WORK';
  return { platform, activePackName, activeWorkId, viewMode };
}

export function getActiveWorkContext(projectId: string | null | undefined): ActiveWorkContextState {
  if (!projectId) return DEFAULT_CONTEXT;
  const cached = memoryCache.get(projectId);
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(storageKey(projectId));
    if (!raw) {
      memoryCache.set(projectId, DEFAULT_CONTEXT);
      return DEFAULT_CONTEXT;
    }
    const parsed = normalizeState(JSON.parse(raw));
    memoryCache.set(projectId, parsed);
    return parsed;
  } catch {
    return DEFAULT_CONTEXT;
  }
}

export function setActiveWorkContext(
  projectId: string | null | undefined,
  patch: Partial<ActiveWorkContextState>,
): ActiveWorkContextState {
  if (!projectId) return DEFAULT_CONTEXT;
  const prev = getActiveWorkContext(projectId);
  const next = normalizeState({ ...prev, ...patch });
  if (
    prev.platform === next.platform &&
    prev.activePackName === next.activePackName &&
    prev.activeWorkId === next.activeWorkId &&
    prev.viewMode === next.viewMode
  ) {
    return prev;
  }
  memoryCache.set(projectId, next);
  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(next));
  } catch {
    // Best-effort persistence.
  }
  for (const listener of listeners) listener();
  return next;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActiveWorkContext(
  projectId: string | null | undefined,
): readonly [
  ActiveWorkContextState,
  (patch: Partial<ActiveWorkContextState>) => ActiveWorkContextState,
] {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => getActiveWorkContext(projectId),
    () => DEFAULT_CONTEXT,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !projectId) return;
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== storageKey(projectId)) return;
      memoryCache.delete(projectId);
      for (const listener of listeners) listener();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [projectId]);

  const update = useCallback(
    (patch: Partial<ActiveWorkContextState>) => setActiveWorkContext(projectId, patch),
    [projectId],
  );

  return [snapshot, update] as const;
}

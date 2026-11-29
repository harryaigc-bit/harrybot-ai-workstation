import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

let dockTarget: HTMLElement | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): HTMLElement | null {
  return dockTarget;
}

/** Register (or clear) the fixed AI assistant dock container inside 工作流. */
export function registerAssistantDock(element: HTMLElement | null): void {
  if (dockTarget === element) return;
  dockTarget = element;
  notify();
}

export function useAssistantDockTarget(): HTMLElement | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/* ── Avoidance Zones (other modules register right-edge controls so the orb auto-dodges) ── */

export interface AvoidZone {
  readonly id: string;
  readonly rect: DOMRect;
}

const avoidElements = new Map<string, HTMLElement>();
const avoidListeners = new Set<() => void>();
let avoidSnapshot: readonly AvoidZone[] = [];

function recomputeAvoidRects(): void {
  const next: AvoidZone[] = [];
  for (const [id, el] of avoidElements) {
    if (!el.isConnected) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    next.push({ id, rect });
  }
  avoidSnapshot = next;
  for (const listener of avoidListeners) listener();
}

let scheduled = false;
function scheduleAvoidRecompute(): void {
  if (scheduled) return;
  scheduled = true;
  window.requestAnimationFrame(() => {
    scheduled = false;
    recomputeAvoidRects();
  });
}

let resizeObserver: ResizeObserver | null = null;
function ensureObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === 'undefined') return null;
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver(() => scheduleAvoidRecompute());
  }
  return resizeObserver;
}

export function registerAssistantAvoidElement(id: string, element: HTMLElement | null): void {
  const prev = avoidElements.get(id);
  if (prev === element) return;
  if (prev) {
    ensureObserver()?.unobserve(prev);
    avoidElements.delete(id);
  }
  if (element) {
    avoidElements.set(id, element);
    ensureObserver()?.observe(element);
  }
  scheduleAvoidRecompute();
}

export function useAvoidZoneRef(id: string): (element: HTMLElement | null) => void {
  return useCallback(
    (element: HTMLElement | null) => {
      registerAssistantAvoidElement(id, element);
    },
    [id],
  );
}

function subscribeAvoid(listener: () => void): () => void {
  avoidListeners.add(listener);
  return () => {
    avoidListeners.delete(listener);
  };
}

function getAvoidSnapshot(): readonly AvoidZone[] {
  return avoidSnapshot;
}

export function useAssistantAvoidZones(): readonly AvoidZone[] {
  useEffect(() => {
    const onResize = (): void => scheduleAvoidRecompute();
    window.addEventListener('resize', onResize);
    scheduleAvoidRecompute();
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return useSyncExternalStore(subscribeAvoid, getAvoidSnapshot, getAvoidSnapshot);
}

/** Observes `document.body` for open modal `.backdrop.open` dialogs so the orb fades out during modals. */
export function useHasOpenModalDialog(): boolean {
  const [hasDialog, setHasDialog] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.querySelector('.backdrop.open')) : false,
  );
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const check = (): void => setHasDialog(Boolean(document.querySelector('.backdrop.open')));
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => obs.disconnect();
  }, []);
  return hasDialog;
}

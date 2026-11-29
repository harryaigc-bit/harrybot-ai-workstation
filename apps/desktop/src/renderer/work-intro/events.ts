/**
 * The 作品简介 is one page with two entrances (the 写作台 and the 作品集), and every module stays mounted. What one
 * entrance saves is announced here so the other re-reads the stored data at once: the page's fields (`fields`) and
 * the work's poster (`poster`, also read by the work covers of the 写作台). The event carries no data — the stored
 * Story, its profile and the poster Asset are the only truth.
 */
export interface IntroChange {
  readonly kind: 'fields' | 'poster';
  readonly projectId: string;
  readonly storyId: string;
  /** Who made the change, so it does not re-read its own write (a page or cover instance). */
  readonly source?: unknown;
}

type Listener = (change: IntroChange) => void;
const listeners = new Set<Listener>();

export function emitIntroChanged(change: IntroChange): void {
  for (const listener of [...listeners]) listener(change);
}

export function onIntroChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

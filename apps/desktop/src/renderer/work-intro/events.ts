export interface IntroChange {
  readonly kind: 'fields' | 'poster';
  readonly projectId: string;
  readonly storyId: string;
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

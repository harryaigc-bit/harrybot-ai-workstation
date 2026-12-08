export interface StructureChange {
  readonly projectId: string;
  readonly storyId?: string;
  readonly source?: 'writing' | 'portfolio' | 'characters' | 'database' | 'prompts' | 'creative-pack';
  readonly scope?: 'work' | 'unit';
}
type Listener = (change: StructureChange) => void;
const listeners = new Set<Listener>();
export function emitStructureChanged(change: StructureChange): void {
  for (const listener of [...listeners]) listener(change);
}
export function onStructureChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

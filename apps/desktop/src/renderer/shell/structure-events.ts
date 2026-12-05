/**
 * The 写作台, the 作品集 and the 角色库 share one work-owned hierarchy (the Story's acts / episodes and scenes).
 * Every module stays mounted, so a structural change made in one (a unit created, renamed, reordered or
 * removed) is announced here and the others re-read the stored structure at once. The event carries no
 * data — the stored structure is the only truth.
 */
export interface StructureChange {
  readonly projectId: string;
  /** The work (story) whose structure changed, when known. */
  readonly storyId?: string;
  /** Which module made the change, so it does not re-read its own write. */
  readonly source?: 'writing' | 'portfolio' | 'characters' | 'database' | 'prompts' | 'creative-pack';
  /**
   * `work`: a work was created / renamed / completed (its identity: Story + 角色库 collection + 作品集 work);
   * every module re-reads its list of works. Default `unit`: the 幕 / 集 of one work changed.
   */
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

/**
 * Works that live in another internal project. The 作品集 lists them next to the open project's own works
 * (there is no project selector) and opening one activates the project that owns it. The shell does the
 * switch (leave guards first, then the project IPC with the same read-only choice); this file only carries
 * the user's choice across the session change, because the 作品集 starts again from a fresh store.
 */
import type { ProjectWorkEntry } from '@hairuibo/ipc-contracts';

export interface PendingWorkOpen {
  readonly projectId: string;
  readonly workId: string;
  readonly kind: 'MOVIE' | 'SHORT_DRAMA';
}

/** The shell's side of opening a work of another project. */
export interface PortfolioHost {
  /** Resolves null when the other project is now open, otherwise the reason it stayed where it was. */
  switchToProject(projectId: string): Promise<string | null>;
}

let pending: PendingWorkOpen | null = null;

export function requestWorkOpen(entry: ProjectWorkEntry): void {
  pending = { projectId: entry.projectId, workId: entry.workId, kind: entry.kind };
}

export function cancelWorkOpen(): void {
  pending = null;
}

/** Returns (and forgets) the pending choice when it belongs to the project that just opened. */
export function takeWorkOpen(projectId: string): PendingWorkOpen | null {
  const found = pending !== null && pending.projectId === projectId ? pending : null;
  pending = null;
  return found;
}

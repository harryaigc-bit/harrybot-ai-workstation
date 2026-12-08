import type { ProjectWorkEntry } from '@hairuibo/ipc-contracts';
export interface PendingWorkOpen {
  readonly projectId: string;
  readonly workId: string;
  readonly kind: 'MOVIE' | 'SHORT_DRAMA';
}
export interface PortfolioHost {
  switchToProject(projectId: string): Promise<string | null>;
}
let pending: PendingWorkOpen | null = null;
export function requestWorkOpen(entry: ProjectWorkEntry): void {
  pending = { projectId: entry.projectId, workId: entry.workId, kind: entry.kind };
}
export function cancelWorkOpen(): void {
  pending = null;
}
export function takeWorkOpen(projectId: string): PendingWorkOpen | null {
  const found = pending !== null && pending.projectId === projectId ? pending : null;
  pending = null;
  return found;
}

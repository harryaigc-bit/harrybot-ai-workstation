/**
 * Leave guards: a module that holds unsaved work registers a guard, and the shell asks every guard
 * before it replaces or closes the open project, and before the window closes or the application quits
 * (`WINDOW_CLOSE`, see exit-coordinator). A guard returns false to keep the user where they are
 * (they chose Cancel, or a Save failed). Nothing is discarded unless every guard agrees.
 */
export type LeaveReason = 'PROJECT_SWITCH' | 'PROJECT_CLOSE' | 'WINDOW_CLOSE';

export type LeaveGuard = (reason: LeaveReason) => Promise<boolean>;

const guards = new Set<LeaveGuard>();

export function registerLeaveGuard(guard: LeaveGuard): () => void {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}

/** Resolves true when the project may be left. Guards run one after another. */
export async function confirmLeaveProject(reason: LeaveReason): Promise<boolean> {
  for (const guard of [...guards]) {
    if (!(await guard(reason))) return false;
  }
  return true;
}

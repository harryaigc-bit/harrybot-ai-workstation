export type LeaveReason = 'PROJECT_SWITCH' | 'PROJECT_CLOSE' | 'WINDOW_CLOSE';
export type LeaveGuard = (reason: LeaveReason) => Promise<boolean>;
const guards = new Set<LeaveGuard>();
export function registerLeaveGuard(guard: LeaveGuard): () => void {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}
export async function confirmLeaveProject(reason: LeaveReason): Promise<boolean> {
  for (const guard of [...guards]) {
    if (!(await guard(reason))) return false;
  }
  return true;
}

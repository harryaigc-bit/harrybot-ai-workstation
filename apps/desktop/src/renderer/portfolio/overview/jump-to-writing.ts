/**
 * 跳转修改: the outline in the 作品总览 is a mirror, so changing it means going to the 写作台. The page
 * the author lands on is the work's 大纲 tab with the chosen node selected (device-local workspace
 * state, exactly what the 写作台 itself remembers); the route names the work. `tab: 'story'` opens the 作品简介
 * (the page both entrances share) instead.
 */
export async function openInWritingDesk(
  projectId: string,
  storyId: string,
  nodeId?: string,
  tab: 'outline' | 'story' | 'script' | 'assets' = 'outline',
): Promise<string> {
  await window.hairuiboAPI.setWritingWorkspaceState({
    projectId,
    storyId,
    state: { tab, ...(nodeId ? { nodeId } : {}) },
  });
  // The trailing stamp makes every jump a new route, so a second jump to the same work still acts.
  return `work/${storyId}/${Date.now()}`;
}

/** The work a `work/<id>/<stamp>` route names, or null. */
export function workOfRoute(subRoute: string | null): string | null {
  const match = /^work\/([^/]+)\//u.exec(subRoute ?? '');
  return match?.[1] ?? null;
}

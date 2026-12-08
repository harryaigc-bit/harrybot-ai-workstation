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
  return `work/${storyId}/${Date.now()}`;
}
export function workOfRoute(subRoute: string | null): string | null {
  const match = /^work\/([^/]+)\//u.exec(subRoute ?? '');
  return match?.[1] ?? null;
}

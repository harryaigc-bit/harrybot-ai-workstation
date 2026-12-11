type ProjectCloseHook = () => void;
const hooks = new Set<ProjectCloseHook>();
export function registerProjectCloseHook(hook: ProjectCloseHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}
export function notifyProjectClosed(): void {
  for (const hook of [...hooks]) {
    try {
      hook();
    } catch (error) {
      console.error('[project-close] a close hook failed:', error);
    }
  }
}

type ProjectOpenHook = (projectId: string) => void;
const openHooks = new Set<ProjectOpenHook>();
export function registerProjectOpenHook(hook: ProjectOpenHook): () => void {
  openHooks.add(hook);
  return () => {
    openHooks.delete(hook);
  };
}
export function notifyProjectOpened(projectId: string): void {
  for (const hook of [...openHooks]) {
    try {
      hook(projectId);
    } catch (error) {
      console.error('[project-open] a project open hook failed:', error);
    }
  }
}

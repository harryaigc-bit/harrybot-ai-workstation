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

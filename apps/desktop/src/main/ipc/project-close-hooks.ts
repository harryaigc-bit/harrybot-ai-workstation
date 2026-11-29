/**
 * Project-close lifecycle hooks — M08-CLEAN C05.
 *
 * Closing the shared {@link ProjectSessionService} (the `project:close` handler) must also
 * release per-session RUNTIME state owned by other modules — today the cached
 * `WorldMapAppService` (edit-session registries, undo history, staged imports, listeners).
 *
 * This is a decoupled notification bus so the Project handler does not have to import the
 * World Map handler graph: runtime owners register a hook at IPC registration time, and
 * `project:close` fans the notification out once the session is closed. A new project open
 * then builds a clean service.
 *
 * Hooks run synchronously and are isolated from one another: a throwing hook is logged but
 * does not prevent the remaining hooks (or the close response) from completing.
 */

type ProjectCloseHook = () => void;

const hooks = new Set<ProjectCloseHook>();

/**
 * Register a hook to run when the open project is closed.
 *
 * @returns An unsubscribe function (also used by the registration's teardown/cleanup).
 */
export function registerProjectCloseHook(hook: ProjectCloseHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

/** Notify every registered runtime owner that the project session has been closed. */
export function notifyProjectClosed(): void {
  for (const hook of [...hooks]) {
    try {
      hook();
    } catch (error) {
      console.error('[project-close] a close hook failed:', error);
    }
  }
}

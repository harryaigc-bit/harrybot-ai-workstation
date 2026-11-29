/**
 * Open-project state of the shell. The main process owns the project session; this provider only
 * mirrors it (name, type, read-only, session id) for the title bar and for module slots.
 *
 * Direct entry: when the application starts with no project open, the provider restores the
 * workspace that was used last (`restoreWorkspace`) before it reports ready, so the workstation
 * appears with its modules and the user never has to open or create a project. If that workspace
 * cannot be opened the next works are tried and the skipped one is reported once in a toast; only when
 * no work opens at all the shell gets a `recovery` with the real reason instead. There is no workspace
 * control anywhere in the UI: this provider is internal state only.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useFeedback } from './FeedbackProvider';
import { readLastWorkspace, writeLastWorkspace } from './shell-preferences';
import { restoreWorkspace } from './startup-restore';
import type { Recovery } from './startup-restore';
import type { ShellProject } from './shell-types';

export interface ProjectContextValue {
  readonly project: ShellProject | null;
  /** False until the first read (and, when needed, the restoration) of the session has finished. */
  readonly isReady: boolean;
  /** Why no workspace is open after startup, or null. */
  readonly recovery: Recovery | null;
  /** Re-reads the main-process session (after a switch or close). */
  readonly refresh: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

/** Reads the open project; the name and type come from the project registry listing. */
export async function readOpenProject(): Promise<ShellProject | null> {
  const api = window.hairuiboAPI;
  const context = await api.getCurrentProjectContext();
  if (!context) return null;
  const entry = await api
    .listProjects({ limit: 200 })
    .then((list) => list.projects.find((item) => item.projectId === context.projectId) ?? null)
    .catch(() => null);
  return {
    projectId: context.projectId,
    name: entry?.name ?? null,
    type: entry?.type ?? null,
    readOnly: context.readOnly,
    sessionId: context.sessionId,
  };
}

export function ProjectProvider({
  children,
}: {
  readonly children: ReactNode;
}): React.ReactElement {
  const [project, setProject] = useState<ShellProject | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const { toast } = useFeedback();
  const generation = useRef(0);

  const apply = useCallback((next: ShellProject | null, why: Recovery | null): void => {
    if (next) writeLastWorkspace({ projectId: next.projectId, readOnly: next.readOnly });
    setProject(next);
    setRecovery(next ? null : why);
    setIsReady(true);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const ticket = ++generation.current;
    const next = await readOpenProject().catch(() => null);
    // A newer refresh started while this one was reading: drop the stale result.
    if (ticket !== generation.current) return;
    apply(next, null);
  }, [apply]);

  useEffect(() => {
    const ticket = ++generation.current;
    void (async () => {
      let next = await readOpenProject().catch(() => null);
      let why: Recovery | null = null;
      if (!next) {
        const outcome = await restoreWorkspace(window.hairuiboAPI, readLastWorkspace());
        if (outcome.kind === 'recovery') why = outcome.recovery;
        else next = await readOpenProject().catch(() => null);
        if (
          outcome.kind === 'restored' &&
          outcome.skipped.length > 0 &&
          ticket === generation.current
        ) {
          // said once, in words — there is no workspace UI to show it in (and nothing was changed)
          toast(
            `上次使用的数据无法打开：${outcome.skipped[0]?.message ?? '原因未知'}。原数据没有被改动，已改为打开其他可用的数据。`,
          );
        }
      }
      if (ticket === generation.current) apply(next, why);
    })();
  }, [apply, toast]);

  const value = useMemo(
    () => ({ project, isReady, recovery, refresh }),
    [project, isReady, recovery, refresh],
  );
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

/** The shell's project state, or null for a module rendered outside the shell (component tests). */
export function useOptionalShellProject(): ProjectContextValue | null {
  return useContext(ProjectContext);
}

export function useShellProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useShellProject must be used inside ProjectProvider');
  return value;
}

import { useCallback, useEffect, useReducer, useState } from 'react';
import type { VideoPreparationView } from '@hairuibo/ipc-contracts';
import type { ShellProject } from '../shell/shell-types';
import { onStructureChanged } from '../shell/structure-events';
import { onWorkflowTasks } from '../shell/workflow-task-events';

type Result = {
  sessionId: string;
  workId: string | undefined;
  data: VideoPreparationView | null;
  error: boolean;
  updatedAt: number | null;
};

export function useVideoPreparation(project: ShellProject | null, active: boolean) {
  const projectId = project?.projectId;
  const sessionId = project?.sessionId;
  const [selection, setSelection] = useState<{ sessionId: string; workId?: string }>();
  const workId = selection?.sessionId === sessionId ? selection?.workId : undefined;
  const [result, setResult] = useState<Result | null>(null);
  const [revision, refresh] = useReducer((previous: number) => previous + 1, 0);
  const current = result?.sessionId === sessionId ? result : null;
  const matches = current !== null && current.workId === workId;
  const api = window.hairuiboAPI?.portfolio;
  const available = typeof api?.PREPARATION === 'function';

  const selectWork = useCallback(
    (id: string) => {
      if (sessionId) setSelection({ sessionId, workId: id || undefined });
    },
    [sessionId],
  );

  useEffect(() => {
    if (!active || !projectId || !sessionId || !available) return;
    let currentRequest = 0;
    let timer: number | undefined;
    const read = async (): Promise<void> => {
      const request = ++currentRequest;
      try {
        const data = await api.PREPARATION({
          projectId,
          sessionId,
          workId,
          requestId: crypto.randomUUID(),
          revision: 0,
        });
        if (request === currentRequest)
          setResult({ sessionId, workId, data, error: false, updatedAt: Date.now() });
      } catch {
        if (request === currentRequest) {
          setResult((previous) => ({
            sessionId,
            workId,
            data: previous?.sessionId === sessionId ? previous.data : null,
            error: true,
            updatedAt: previous?.sessionId === sessionId ? previous.updatedAt : null,
          }));
        }
      }
    };
    const schedule = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void read(), 230);
    };
    const changed = (change: { projectId: string }): void => {
      if (change.projectId === projectId) schedule();
    };
    void read();
    const stopStructure = onStructureChanged(changed);
    const stopTasks = onWorkflowTasks(projectId, schedule);
    const stopAssets = window.hairuiboAgent?.onAssetsChanged?.(schedule);
    const stopCreative = window.hairuiboAgent?.onCreativeChanged?.(changed);
    const stopWriting = window.hairuiboAgent?.onWritingChanged?.(changed);
    window.addEventListener('focus', schedule);
    return () => {
      currentRequest += 1;
      window.clearTimeout(timer);
      stopStructure();
      stopTasks();
      stopAssets?.();
      stopCreative?.();
      stopWriting?.();
      window.removeEventListener('focus', schedule);
    };
  }, [active, api, available, projectId, revision, sessionId, workId]);

  return {
    works: current?.data?.works ?? [],
    work: matches && !current.error ? (current.data?.work ?? null) : null,
    selectedWorkId: workId,
    available,
    loading: Boolean(project && available && !matches),
    error: matches && current.error,
    updatedAt: current?.updatedAt ?? null,
    selectWork,
    refresh,
  };
}

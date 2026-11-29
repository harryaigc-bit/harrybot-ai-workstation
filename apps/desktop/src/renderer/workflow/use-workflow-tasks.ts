import { useEffect, useMemo, useReducer, useState } from 'react';
import type { ExecutionTaskView } from '@hairuibo/ipc-contracts';
import type { WorkflowImageTask } from '../../shared/workflow-image-task';
import type { ShellProject } from '../shell/shell-types';
import { onWorkflowTasks } from '../shell/workflow-task-events';
import { executionRow, imageRow, readLocalTasks } from './workflow-tasks';

export function useWorkflowTasks(project: ShellProject | null, active: boolean) {
  const projectId = project?.projectId;
  const sessionId = project?.sessionId;
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [localRevision, refreshLocal] = useReducer((n: number) => n + 1, 0);
  const [execution, setExecution] = useState<ExecutionTaskView[]>([]);
  const [images, setImages] = useState<WorkflowImageTask[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [errors, setErrors] = useState({ execution: false, images: false });
  const [reading, setReading] = useState(false);
  const [pages, more] = useReducer((n: number) => n + 1, 1);

  useEffect(() => {
    if (!active || !projectId) return;
    refreshLocal();
    const storageChanged = (event: StorageEvent): void => {
      if (event.key === null || event.key.includes(`.${projectId}.`)) refreshLocal();
    };
    window.addEventListener('storage', storageChanged);
    const stop = onWorkflowTasks(projectId, refreshLocal);
    return () => {
      stop();
      window.removeEventListener('storage', storageChanged);
    };
  }, [active, projectId]);

  useEffect(() => {
    if (!active || !projectId || !sessionId) return;
    const agent = window.hairuiboAgent;
    const api = window.hairuiboAPI?.execution;
    const scope = { projectId, sessionId };
    let live = true;
    let executionRequest = 0;
    let imageRequest = 0;
    const readExecution = async (): Promise<void> => {
      if (!api) return;
      const request = ++executionRequest;
      setReading(true);
      try {
        const tasks: ExecutionTaskView[] = [];
        let offset = 0;
        let next = false;
        for (let page = 0; page < pages; page += 1) {
          const result = await api.LIST({ ...scope, offset });
          if (!live || request !== executionRequest) return;
          tasks.push(...result.tasks);
          offset += result.tasks.length;
          next = result.hasMore && result.tasks.length > 0;
          if (!next) break;
        }
        setExecution(tasks);
        setHasMore(next);
        setErrors((previous) => ({ ...previous, execution: false }));
      } catch {
        if (live && request === executionRequest)
          setErrors((previous) => ({ ...previous, execution: true }));
      } finally {
        if (live && request === executionRequest) setReading(false);
      }
    };
    const readImages = async (): Promise<void> => {
      if (!agent?.imageTasks) return;
      const request = ++imageRequest;
      try {
        const items = await agent.imageTasks(projectId);
        if (!live || request !== imageRequest) return;
        setImages(items);
        setErrors((previous) => ({ ...previous, images: false }));
      } catch {
        if (live && request === imageRequest)
          setErrors((previous) => ({ ...previous, images: true }));
      }
    };
    void readExecution();
    void readImages();
    const offExecution = api?.onChanged((event) => {
      if (event.projectId === projectId) void readExecution();
    });
    const offImages = agent?.onImageTasksChanged?.((owner) => {
      if (owner === projectId) void readImages();
    });
    return () => {
      live = false;
      offExecution?.();
      offImages?.();
    };
  }, [active, pages, projectId, sessionId, revision]);

  const local = useMemo(() => {
    // Use live queues only for the active project's task center.
    void localRevision;
    void revision;
    return active && projectId ? readLocalTasks(projectId) : [];
  }, [active, projectId, localRevision, revision]);
  const rows = useMemo(
    () =>
      [...local, ...execution.map(executionRow), ...images.map(imageRow)].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    [local, execution, images],
  );
  return { rows, errors, refresh, reading, hasMore, more };
}

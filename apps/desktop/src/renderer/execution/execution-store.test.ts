import { describe, expect, it, vi } from 'vitest';
import type {
  ExecutionDetailView,
  ExecutionSourcesView,
  ExecutionTaskView,
} from '@hairuibo/ipc-contracts';
import { ExecutionStore, executionMessage } from './execution-store';
import type { ExecutionPageApi } from './execution-store';
import { fakeTask } from '../comfy-overlay/testing/fake-overlay-api';

const ID = (n: number): string => `0000000${n}-0000-4000-8000-00000000000${n}`;
const project = { projectId: ID(9), sessionId: 's-1', readOnly: false };
const sources: ExecutionSourcesView = {
  groups: [],
  runtime: { available: true, endpoint: 'http://127.0.0.1:8188' },
  readOnly: false,
};

function rig(options: { pages?: ExecutionTaskView[][]; project?: typeof project | null } = {}) {
  const pages = options.pages ?? [[fakeTask(ID(1), 'RUNNING')]];
  let current: typeof project | null = options.project === undefined ? project : options.project;
  let tasks = pages.flat();
  const execution = {
    SOURCES: vi.fn(async () => sources),
    LIST: vi.fn(async (request: { offset?: number }) => {
      const index = Math.floor((request.offset ?? 0) / 50);
      return { tasks: pages[index] ?? [], hasMore: index < pages.length - 1 };
    }),
    DETAIL: vi.fn(async (request: { taskId: string }): Promise<ExecutionDetailView> => ({
      task: tasks.find((task) => task.id === request.taskId) ?? fakeTask(request.taskId, 'RUNNING'),
      transitions: [],
      results: [],
    })),
    CREATE: vi.fn(async () => fakeTask(ID(2), 'CREATED')),
    CANCEL: vi.fn(async (request: { taskId: string }) => {
      const task =
        tasks.find((item) => item.id === request.taskId) ?? fakeTask(request.taskId, 'RUNNING');
      return task.status === 'RUNNING' ? task : { ...task, status: 'CANCELLED' as const };
    }),
    RETRY: vi.fn(async () => fakeTask(ID(3), 'CREATED', { attempt: 2 })),
    OPEN_RESULT: vi.fn(async () => ({ opened: true as const })),
    onChanged: vi.fn(() => () => undefined),
  };
  const api: ExecutionPageApi = {
    execution,
    getCurrentProjectContext: async () => current,
  };
  return {
    store: new ExecutionStore(api),
    execution,
    setProject: (next: typeof project | null) => {
      current = next;
    },
    setTasks: (next: ExecutionTaskView[]) => {
      tasks = next;
      pages[0] = next;
    },
  };
}

describe('ExecutionStore', () => {
  it('reads the tasks, the sources and the runtime of the open project', async () => {
    const { store, execution } = rig();
    await store.refresh();
    const state = store.getState();
    expect(state.loaded).toBe(true);
    expect(state.project).toEqual(project);
    expect(state.tasks).toHaveLength(1);
    expect(state.sources?.runtime.available).toBe(true);
    expect(execution.LIST).toHaveBeenCalledWith({
      projectId: project.projectId,
      sessionId: 's-1',
      offset: 0,
    });
  });

  it('knows there is no project and does not call the service', async () => {
    const { store, execution } = rig({ project: null });
    await store.refresh();
    expect(store.getState()).toMatchObject({ project: null, loaded: true, tasks: [] });
    expect(execution.LIST).not.toHaveBeenCalled();
    await store.generate(ID(7), ID(6));
    expect(store.getState().error).toBe('数据尚未就绪，请重新启动应用。');
    expect(execution.CREATE).not.toHaveBeenCalled();
  });

  it('keeps the pages already shown across refreshes and appends the next one on request', async () => {
    const page = (start: number): ExecutionTaskView[] =>
      Array.from({ length: 2 }, (_, index) =>
        fakeTask(`${start + index}0000000-0000-4000-8000-000000000001`, 'COMPLETED'),
      );
    const { store, execution } = rig({ pages: [page(1), page(3), page(5)] });
    await store.refresh();
    expect(store.getState()).toMatchObject({ hasMore: true });
    await store.loadMore();
    expect(store.getState().tasks).toHaveLength(4);
    expect(execution.LIST).toHaveBeenLastCalledWith({
      projectId: project.projectId,
      sessionId: 's-1',
      offset: 50,
    });
    await store.refresh();
    // the refresh re-reads both pages, it does not collapse the list back to the first
    expect(store.getState().tasks).toHaveLength(4);
    await store.loadMore();
    expect(store.getState()).toMatchObject({ hasMore: false });
    expect(store.getState().tasks).toHaveLength(6);
  });

  it('starts again from the first page when another project session opens', async () => {
    const { store, setProject } = rig({
      pages: [[fakeTask(ID(1), 'COMPLETED')], [fakeTask(ID(2), 'COMPLETED')]],
    });
    await store.refresh();
    await store.loadMore();
    expect(store.getState().tasks).toHaveLength(2);
    setProject({ ...project, sessionId: 's-2' });
    await store.refresh();
    expect(store.getState().tasks).toHaveLength(1);
  });

  it('marks a requested stop as waiting while the task is still running, and clears it when the task leaves RUNNING', async () => {
    const { store, setTasks } = rig();
    await store.refresh();
    await store.cancel(ID(1));
    expect(store.getState().notice).toBe('已请求 ComfyUI 停止此任务，正在等待确认。');
    expect(store.getState().awaiting).toEqual({ [ID(1)]: true });
    expect(store.getState().pending).toEqual({});
    setTasks([fakeTask(ID(1), 'CANCELLED')]);
    await store.refresh();
    expect(store.getState().awaiting).toEqual({});
  });

  it('says a task is cancelled only when the service returns it cancelled', async () => {
    const { store, setTasks } = rig();
    setTasks([fakeTask(ID(1), 'CREATED')]);
    await store.refresh();
    await store.cancel(ID(1));
    expect(store.getState().notice).toBe('任务已取消。');
    expect(store.getState().awaiting).toEqual({});
  });

  it('marks the task while a cancel or retry is in flight and reports the new task of a retry', async () => {
    const { store, execution } = rig();
    await store.refresh();
    const hold: { release: (() => void) | null } = { release: null };
    execution.RETRY.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          hold.release = () => resolve(fakeTask(ID(3), 'CREATED', { attempt: 2 }));
        }),
    );
    const running = store.retry(ID(1));
    expect(store.getState()).toMatchObject({ busy: true, pending: { [ID(1)]: 'retry' } });
    hold.release?.();
    await running;
    expect(store.getState()).toMatchObject({ busy: false, pending: {} });
    expect(store.getState().notice).toContain('第 2 次');
    expect(store.getState().notice).toContain('原任务和它的记录保持不变');
  });

  it('shows a Chinese failure and ends the busy state when a request fails', async () => {
    const { store, execution } = rig();
    await store.refresh();
    execution.CREATE.mockRejectedValueOnce(new Error('生成需要已连接的 ComfyUI。'));
    await store.generate(ID(7), ID(6));
    expect(store.getState()).toMatchObject({ busy: false, error: '生成需要已连接的 ComfyUI。' });
    execution.CREATE.mockRejectedValueOnce(new Error('SQLITE_ERROR at C:\\secret\\x.db'));
    await store.generate(ID(7), ID(6));
    expect(store.getState().error).toBe('生成任务操作未完成，请稍后重试。');
    store.dismiss('error');
    expect(store.getState().error).toBeNull();
  });

  it('reports a failed first read as such, but keeps an earlier list when a later read fails', async () => {
    const first = rig();
    first.execution.LIST.mockRejectedValueOnce(new Error('读取任务失败，请重试。'));
    await first.store.refresh();
    expect(first.store.getState()).toMatchObject({
      loaded: true,
      loadFailed: '读取任务失败，请重试。',
      project,
    });
    const later = rig();
    await later.store.refresh();
    later.execution.LIST.mockRejectedValueOnce(new Error('读取任务失败，请重试。'));
    await later.store.refresh();
    expect(later.store.getState()).toMatchObject({
      loadFailed: null,
      error: '读取任务失败，请重试。',
    });
    expect(later.store.getState().tasks).toHaveLength(1);
  });

  it('opens a detail, refreshes it with the list and closes it', async () => {
    const { store, execution } = rig();
    await store.refresh();
    await store.view(ID(1));
    expect(store.getState().detail?.task.id).toBe(ID(1));
    await store.refresh();
    expect(execution.DETAIL).toHaveBeenCalledTimes(2);
    store.closeDetail();
    expect(store.getState().detail).toBeNull();
  });

  it('keeps Chinese service messages and hides anything that could carry a path or a secret', () => {
    expect(executionMessage(new Error('当前项目以只读方式打开，不能修改'))).toBe(
      '当前项目以只读方式打开，不能修改',
    );
    expect(executionMessage(new Error('读取 C:\\Users\\a\\b.db 失败'))).toBe(
      '生成任务操作未完成，请稍后重试。',
    );
    expect(executionMessage(new Error('Bearer abc'))).toBe('生成任务操作未完成，请稍后重试。');
  });
});

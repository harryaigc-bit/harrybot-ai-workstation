import type {
  ExecutionApi,
  ExecutionDetailView,
  ExecutionRequestScope,
  ExecutionSourcesView,
  ExecutionTaskView,
  ProjectContextResponse,
} from '@hairuibo/ipc-contracts';

/** What the task views need to know about the open project (no paths). */
export type ExecutionProject = Pick<ProjectContextResponse, 'projectId' | 'sessionId' | 'readOnly'>;

export interface ExecutionPageApi {
  execution: ExecutionApi;
  getCurrentProjectContext(): Promise<ExecutionProject | null>;
}

export interface ExecutionUiState {
  project: ExecutionProject | null;
  sources: ExecutionSourcesView | null;
  tasks: ExecutionTaskView[];
  hasMore: boolean;
  detail: ExecutionDetailView | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
  /** True after the first read finished (successfully or not). */
  loaded: boolean;
  /** The last read failed and nothing has been loaded since. */
  loadFailed: string | null;
  loadingMore: boolean;
  moreError: string | null;
  /** Tasks with a cancel / retry request in flight. */
  pending: Readonly<Record<string, 'cancel' | 'retry'>>;
  /** Cancel requested, ComfyUI has not confirmed the stop yet (the task is still RUNNING). */
  awaiting: Readonly<Record<string, true>>;
}

const PAGE_SIZE = 50;

/** Chinese, path-free message for the user; anything else becomes a generic hint. */
export function executionMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string' &&
    /[㐀-鿿]/u.test(error.message) &&
    !/SELECT|INSERT|sqlite|apiKey|Bearer|[A-Z]:[\\/]/iu.test(error.message)
  )
    return error.message;
  return '生成任务操作未完成，请稍后重试。';
}

/** Ephemeral view state over Preload. All task facts live in the project database. */
export class ExecutionStore {
  private state: ExecutionUiState = {
    project: null,
    sources: null,
    tasks: [],
    hasMore: false,
    detail: null,
    busy: false,
    error: null,
    notice: null,
    loaded: false,
    loadFailed: null,
    loadingMore: false,
    moreError: null,
    pending: {},
    awaiting: {},
  };
  private readonly listeners = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** How many pages the list shows (a refresh re-reads all of them). */
  private pages = 1;
  private refreshVersion = 0;
  private detailVersion = 0;
  private pageVersion = 0;

  constructor(private readonly api: ExecutionPageApi) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): ExecutionUiState => this.state;

  async init(): Promise<void> {
    this.unsubscribe ??= this.api.execution.onChanged((event) => {
      if (event.projectId === this.state.project?.projectId) void this.refresh();
    });
    this.timer ??= setInterval(() => void this.refresh(), 5000);
    await this.refresh();
  }

  dispose(): void {
    this.refreshVersion++;
    this.detailVersion++;
    this.pageVersion++;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Re-read tasks, sources and ComfyUI availability (the connection can change at any time). */
  async refresh(): Promise<void> {
    const request = ++this.refreshVersion;
    try {
      const project = await this.api.getCurrentProjectContext();
      if (request !== this.refreshVersion) return;
      if (!project) {
        this.pageVersion++;
        this.detailVersion++;
        this.pages = 1;
        this.update({
          project: null,
          loadingMore: false,
          moreError: null,
          awaiting: {},
          sources: null,
          tasks: [],
          hasMore: false,
          detail: null,
          error: null,
          loaded: true,
          loadFailed: null,
        });
        return;
      }
      const changed = project.sessionId !== this.state.project?.sessionId;
      if (changed) {
        this.pages = 1;
        this.pageVersion++;
        this.detailVersion++;
      }
      // Known from here on, so a failed read below is not reported as "no project open".
      if (this.state.project?.projectId !== project.projectId || changed)
        this.update({ project, ...(changed ? { sources: null, tasks: [], detail: null, loadingMore: false, moreError: null, awaiting: {}, hasMore: false } : {}) });
      const scope = this.scope(project);
      const pages = this.pages;
      const detailVersion = this.detailVersion;
      const openId = this.state.detail?.task.id;
      const [first, sources] = await Promise.all([
        this.api.execution.LIST({ ...scope, offset: 0 }),
        this.api.execution.SOURCES(scope),
      ]);
      const read = [first];
      for (let page = 1; page < pages && read[read.length - 1]?.hasMore === true; page += 1)
        read.push(await this.api.execution.LIST({ ...scope, offset: page * PAGE_SIZE }));
      if (request !== this.refreshVersion) return;
      const detail = openId && detailVersion === this.detailVersion ? await this.api.execution.DETAIL({ ...scope, taskId: openId }) : null;
      if (request !== this.refreshVersion) return;
      if (pages !== this.pages) return this.refresh();
      const tasks = read.flatMap((page) => page.tasks);
      // A requested stop stays "awaiting" only while the task is still running.
      const awaiting: Record<string, true> = {};
      for (const task of tasks)
        if (this.state.awaiting[task.id] === true && task.status === 'RUNNING')
          awaiting[task.id] = true;
      this.update({
        project,
        sources,
        tasks,
        hasMore: read[read.length - 1]?.hasMore ?? false,
        ...(detailVersion === this.detailVersion && openId === this.state.detail?.task.id ? { detail } : {}),
        awaiting,
        error: null,
        loaded: true,
        loadFailed: null,
      });
    } catch (error) {
      if (request !== this.refreshVersion) return;
      const message = executionMessage(error);
      this.update({
        error: message,
        loaded: true,
        // Nothing read yet for this project: the page says so; otherwise the earlier list stays with a notice.
        loadFailed: this.state.sources === null ? message : null,
      });
    }
  }

  /** Appends the next page of the list. */
  async loadMore(): Promise<void> {
    const project = this.state.project;
    if (!project || this.state.loadingMore || !this.state.hasMore) return;
    const request = ++this.pageVersion;
    this.update({ loadingMore: true, moreError: null });
    try {
      const page = await this.api.execution.LIST({
        ...this.scope(project),
        offset: this.pages * PAGE_SIZE,
      });
      if (request !== this.pageVersion) return;
      this.pages += 1;
      this.update({
        tasks: [...this.state.tasks, ...page.tasks],
        hasMore: page.hasMore,
        loadingMore: false,
      });
    } catch (error) {
      if (request !== this.pageVersion) return;
      this.update({ loadingMore: false, moreError: executionMessage(error) });
    }
  }

  generate(workflowRecordId: string, generationSegmentId: string): Promise<void> {
    return this.act(async (scope) => {
      const task = await this.api.execution.CREATE({
        ...scope,
        workflowRecordId,
        generationSegmentId,
      });
      this.update({ notice: `已创建生成任务：${task.name}` });
    });
  }

  cancel(taskId: string): Promise<void> {
    return this.act(
      async (scope) => {
        const task = await this.api.execution.CANCEL({ ...scope, taskId });
        if (task.status === 'CANCELLED') {
          this.update({ notice: '任务已取消。' });
        } else {
          this.update({
            notice: '已请求 ComfyUI 停止此任务，正在等待确认。',
            awaiting: { ...this.state.awaiting, [taskId]: true },
          });
        }
      },
      true,
      { taskId, kind: 'cancel' },
    );
  }

  retry(taskId: string): Promise<void> {
    return this.act(
      async (scope) => {
        const task = await this.api.execution.RETRY({ ...scope, taskId });
        this.update({
          notice: `已重新执行，新任务：${task.name}（第 ${task.attempt} 次）。原任务和它的记录保持不变。`,
        });
      },
      true,
      { taskId, kind: 'retry' },
    );
  }

  view(taskId: string): Promise<void> {
    const request = ++this.detailVersion;
    return this.act(async (scope) => {
      try {
        const detail = await this.api.execution.DETAIL({ ...scope, taskId });
        if (request === this.detailVersion) this.update({ detail });
      } catch (error) {
        if (request === this.detailVersion) throw error;
      }
    }, false);
  }

  closeDetail(): void {
    this.detailVersion++;
    this.update({ detail: null });
  }

  openResult(taskId: string, resultId: string): Promise<void> {
    return this.act(async (scope) => {
      await this.api.execution.OPEN_RESULT({ ...scope, taskId, resultId });
    }, false);
  }

  dismiss(which: 'error' | 'notice'): void {
    this.update(which === 'error' ? { error: null } : { notice: null });
  }

  private async act(
    work: (scope: ExecutionRequestScope) => Promise<void>,
    reload = true,
    mark?: { taskId: string; kind: 'cancel' | 'retry' },
  ): Promise<void> {
    const project = this.state.project;
    if (!project) {
      this.update({ error: '数据尚未就绪，请重新启动应用。' });
      return;
    }
    this.update({
      busy: true,
      error: null,
      notice: null,
      ...(mark ? { pending: { ...this.state.pending, [mark.taskId]: mark.kind } } : {}),
    });
    try {
      await work(this.scope(project));
      if (reload) await this.refresh();
    } catch (error) {
      this.update({ error: executionMessage(error) });
    } finally {
      const pending = { ...this.state.pending };
      if (mark) delete pending[mark.taskId];
      this.update({ busy: false, pending });
    }
  }

  private scope(project: ExecutionProject): ExecutionRequestScope {
    return { projectId: project.projectId, sessionId: project.sessionId };
  }

  private update(patch: Partial<ExecutionUiState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}

/**
 * Main-process owner of M13 execution for the open project session.
 *
 * It follows the shared ProjectSession: when a project is opened (or reopened after an application
 * restart) it builds the session's ExecutionService, runs recovery and then drives active tasks on a
 * timer; when the session closes or switches, everything for the old session stops. Read-only
 * sessions are listed but never written to. All state lives in the Project database.
 */
import type { DatabaseClient } from '@hairuibo/database';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import type { ExecutionTask, RuntimeAdapter } from '@hairuibo/execution-domain';
import { ExecutionAssetCollector, ExecutionService } from '@hairuibo/execution-production';
import { EXECUTION_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  ExecutionChangedEvent,
  ExecutionIpcRequestMap,
  ExecutionViewMap,
} from '@hairuibo/ipc-contracts';
import { validateExecutionRequest } from './execution-boundary';
import { detailView, resultPath, taskView } from './execution-views';

type ProjectDb = ReturnType<DatabaseClient['getDb']>;

export interface ExecutionActiveSession {
  projectId: string;
  sessionId: string;
  projectRoot: string;
  readOnly: boolean;
}

export interface ExecutionMainDependencies {
  current: () => ExecutionActiveSession | null;
  db: () => ProjectDb;
  runtime: RuntimeAdapter;
  openPath: (path: string) => Promise<string>;
  notify: (event: ExecutionChangedEvent) => void;
  onError?: (error: unknown) => void;
  intervalMs?: number;
}

interface OwnedSession {
  context: ExecutionActiveSession;
  db: ProjectDb;
  service: ExecutionService;
  ticking: boolean;
}

const WRITES: readonly string[] = [
  EXECUTION_CHANNELS.CREATE,
  EXECUTION_CHANNELS.CANCEL,
  EXECUTION_CHANNELS.RETRY,
];

function staleSession(): never {
  throw new HairuiboError(
    EXECUTION_ERROR_CODES.EXECUTION_STALE_SESSION,
    '项目已关闭或已切换，请重新打开项目。',
  );
}

export class ExecutionMainService {
  private owned: OwnedSession | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: ExecutionMainDependencies) {}

  /** Start following the project session (idempotent). */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.heartbeat(), this.deps.intervalMs ?? 2000);
    void this.heartbeat();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.release();
  }

  /** Session check + one runner step. Exposed for tests and for an immediate kick after Generate. */
  async heartbeat(): Promise<void> {
    const owned = this.sync();
    if (!owned || owned.context.readOnly || owned.ticking) return;
    owned.ticking = true;
    try {
      await owned.service.tick(owned.context.projectId);
    } catch (error) {
      this.deps.onError?.(error);
    } finally {
      owned.ticking = false;
    }
  }

  async run<T extends keyof ExecutionIpcRequestMap>(
    channel: T,
    value: unknown,
  ): Promise<ExecutionViewMap[T]> {
    const request = validateExecutionRequest(channel, globalThis.structuredClone(value));
    const owned = this.sync();
    if (
      !owned ||
      owned.context.projectId !== request.projectId ||
      owned.context.sessionId !== request.sessionId
    )
      staleSession();
    if (WRITES.includes(channel) && owned.context.readOnly)
      throw new HairuiboError(
        EXECUTION_ERROR_CODES.EXECUTION_READ_ONLY,
        '项目为只读模式，不能执行生成任务。',
      );
    const result = await this.dispatch(channel, request, owned.service, owned.context);
    // Generate/retry: start the new task now instead of waiting for the next timer step.
    if (channel === EXECUTION_CHANNELS.CREATE || channel === EXECUTION_CHANNELS.RETRY)
      setTimeout(() => void this.heartbeat(), 0);
    return result;
  }

  private async dispatch<T extends keyof ExecutionIpcRequestMap>(
    channel: T,
    request: ExecutionIpcRequestMap[T],
    service: ExecutionService,
    context: ExecutionActiveSession,
  ): Promise<ExecutionViewMap[T]> {
    const projectId = context.projectId;
    const value = request as ExecutionIpcRequestMap[T] & {
      taskId?: string;
      resultId?: string;
      offset?: number;
      workflowRecordId?: string;
      generationSegmentId?: string;
    };
    let view: unknown;
    switch (channel) {
      case EXECUTION_CHANNELS.SOURCES: {
        const availability = this.deps.runtime.availability();
        view = {
          groups: service.listSources(projectId).map((group) => ({
            workflowRecordId: group.workflowRecordId,
            workflowPackageId: group.workflowPackageId,
            createdAt: group.createdAt,
            workKind: group.workKind,
            units: group.units.map((unit) => ({
              generationSegmentId: unit.generationSegmentId,
              segmentOrder: unit.segmentOrder,
              unitOrder: unit.unitOrder,
              targetModel: unit.targetModel,
              modelVersion: unit.modelVersion,
              generationMode: unit.generationMode,
              durationSeconds: unit.durationSeconds,
              promptPreview: unit.promptPreview,
            })),
          })),
          runtime: { available: availability.available, endpoint: availability.endpoint },
          readOnly: context.readOnly,
        };
        break;
      }
      case EXECUTION_CHANNELS.LIST: {
        const tasks = service.list(projectId, value.offset ?? 0, 51);
        view = { tasks: tasks.slice(0, 50).map(taskView), hasMore: tasks.length > 50 };
        break;
      }
      case EXECUTION_CHANNELS.DETAIL:
        view = detailView(context.projectRoot, service.detail(projectId, value.taskId as string));
        break;
      case EXECUTION_CHANNELS.CREATE:
        view = taskView(
          await service.create(projectId, {
            workflowRecordId: value.workflowRecordId as string,
            generationSegmentId: value.generationSegmentId as string,
          }),
        );
        break;
      case EXECUTION_CHANNELS.CANCEL:
        view = taskView(await service.cancel(projectId, value.taskId as string));
        break;
      case EXECUTION_CHANNELS.RETRY:
        view = taskView(await service.retry(projectId, value.taskId as string));
        break;
      case EXECUTION_CHANNELS.OPEN_RESULT: {
        const result = service.repository
          .results(projectId, value.taskId as string)
          .find((item) => item.id === value.resultId);
        const path = result ? resultPath(context.projectRoot, result) : null;
        if (!path)
          throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_NOT_FOUND, '结果文件不存在。');
        const failure = await this.deps.openPath(path);
        if (failure)
          throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_NOT_FOUND, '结果文件无法打开。');
        view = { opened: true };
        break;
      }
      default:
        throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_CONTRACT, '生成任务请求无效。');
    }
    return view as ExecutionViewMap[T];
  }

  /** Follow the shared session; build/recover on open or switch, release on close. */
  private sync(): OwnedSession | null {
    const context = this.deps.current();
    if (!context) {
      this.release();
      return null;
    }
    if (this.owned?.context.sessionId === context.sessionId && this.owned.db.open)
      return this.owned;
    this.release();
    const db = this.deps.db();
    const sessionId = context.sessionId;
    const guard = (): void => {
      if (this.deps.current()?.sessionId !== sessionId || !db.open) staleSession();
    };
    const service = new ExecutionService({
      db,
      runtime: this.deps.runtime,
      collector: new ExecutionAssetCollector({ db, projectRoot: context.projectRoot, guard }),
      guard,
      onChange: (task: ExecutionTask) =>
        this.deps.notify({
          projectId: task.source.projectId,
          taskId: task.id,
          status: task.status,
        }),
      ...(this.deps.onError ? { onError: this.deps.onError } : {}),
    });
    const owned: OwnedSession = { context: { ...context }, db, service, ticking: false };
    this.owned = owned;
    if (!context.readOnly) {
      owned.ticking = true;
      void service
        .recover(context.projectId)
        .catch((error: unknown) => this.deps.onError?.(error))
        .finally(() => {
          owned.ticking = false;
        });
    }
    return owned;
  }

  private release(): void {
    this.owned?.service.dispose();
    this.owned = null;
  }
}

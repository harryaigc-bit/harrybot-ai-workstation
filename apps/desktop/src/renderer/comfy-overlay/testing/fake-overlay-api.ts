/**
 * Stateful stand-in for the overlay's Preload bridge: the import channels, the frame, and the task
 * channel over a small in-memory task set that keeps the rules the panel relies on (cancel of a
 * running task is not confirmed at once, retry makes a new task, a read-only project refuses writes).
 * No file is read or written. Test support only.
 */
import { vi } from 'vitest';
import { DEFAULT_COLAB_CONFIG } from '@hairuibo/ipc-contracts';
import type {
  ColabStateView,
  ComfyOverlayColabRequest,
  ComfyOverlayContext,
  ComfyOverlayTasksRequest,
  ComfyOverlayTasksView,
  ExecutionChangedEvent,
  ExecutionDetailView,
  ExecutionSourcesView,
  ExecutionTaskView,
} from '@hairuibo/ipc-contracts';
import type { ComfyImportOutcome, ComfyImportProgress } from '@hairuibo/workflow-domain';

export function overlayContext(
  status: 'CONNECTED' | 'UNREACHABLE' = 'CONNECTED',
  theme: 'light' | 'dark' = 'light',
): ComfyOverlayContext {
  return {
    u3: { width: 1166, height: 704 },
    importing: false,
    theme,
    connection: {
      status,
      endpoint: '127.0.0.1:8188',
      source: 'SESSION',
      revision: 1,
      frontendReady: status === 'CONNECTED',
      frontendVersion: null,
      message: null,
    },
  };
}

const ID = (n: number): string => `0000000${n}-0000-4000-8000-00000000000${n}`;

export function fakeTask(
  id: string,
  status: ExecutionTaskView['status'],
  overrides: Partial<ExecutionTaskView> = {},
): ExecutionTaskView {
  const labels: Record<string, string> = {
    CREATED: '等待中',
    RUNNING: '运行中',
    COMPLETED: '完成',
    FAILED: '失败',
    CANCELLED: '已取消',
  };
  return {
    id,
    name: `电影 · 第 1 段 · 生成单元 ${id.slice(7, 8)}`,
    status,
    statusLabel: labels[status] ?? status,
    workKind: 'MOVIE',
    model: { targetModel: 'minimax_h3', modelVersion: 'h3', generationMode: 't2v' },
    providerName: 'ComfyUI',
    source: {
      workId: ID(1),
      segmentId: ID(2),
      sceneId: 'scene',
      shotId: ID(3),
      generationPackageId: ID(4),
      workflowPackageId: ID(5),
      promptVersionId: 'version',
    },
    runtime: {
      endpoint: 'http://127.0.0.1:8188',
      executionId: status === 'CREATED' ? null : 'prompt-1',
      phase: status === 'RUNNING' ? 'QUEUED' : 'NOT_SUBMITTED',
      queuePosition: status === 'RUNNING' ? 2 : null,
      workflowName: null,
    },
    attempt: 1,
    retryOfTaskId: null,
    createdAt: '2026-10-11T01:00:00.000Z',
    updatedAt: '2026-10-11T01:00:01.000Z',
    startedAt: null,
    finishedAt: null,
    failure: null,
    outputCount: 0,
    canCancel: status === 'RUNNING' || status === 'CREATED',
    canRetry: status === 'FAILED' || status === 'CANCELLED',
    historical: false,
    ...overrides,
  };
}

export function fakeColabState(overrides: Partial<ColabStateView> = {}): ColabStateView {
  return {
    environment: {
      checked: true,
      cliInstalled: true,
      cliPath: 'colab',
      cliVersion: '0.8.0',
      pythonPath: 'python',
      sshAvailable: true,
      sshPath: 'ssh',
    },
    auth: {
      mode: 'oauth2',
      loggedIn: true,
      email: 'user@example.com',
      expiresIn: '55m',
      awaitingCode: false,
      authUrl: null,
    },
    usage: {
      balance: 98.5,
      usageRatePerHour: 1.96,
      activeAssignments: 1,
      updatedAt: '2026-11-25T10:00:00.000Z',
    },
    sessions: [
      {
        name: 'hairuibo-comfy',
        endpoint: 'm-s-test',
        hardware: 'T4',
        shape: 'Standard',
        variant: 'GPU',
        orphaned: false,
      },
    ],
    config: { ...DEFAULT_COLAB_CONFIG },
    stage: 'IDLE',
    stageLabel: '未连接云端算力',
    busy: false,
    lastError: null,
    errorGuide: null,
    driveAuthUrl: null,
    tunnel: {
      active: false,
      sessionName: null,
      localPort: null,
      remotePort: null,
      mappedUrl: null,
    },
    models: null,
    logs: [],
    ...overrides,
  };
}

export interface FakeOverlayOptions {
  readonly context?: ComfyOverlayContext;
  readonly project?: { projectId: string; sessionId: string; readOnly: boolean } | null;
  readonly runtimeAvailable?: boolean;
  readonly colabState?: ColabStateView;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeOverlayApi(options: FakeOverlayOptions = {}) {
  const project =
    options.project === undefined
      ? { projectId: ID(9), sessionId: 's-1', readOnly: false }
      : options.project;
  const tasks: ExecutionTaskView[] = [];
  const results: Record<string, ExecutionDetailView['results']> = {};
  let progress: ((value: ComfyImportProgress) => void) | null = null;
  let changed: ((event: ExecutionChangedEvent) => void) | null = null;
  let colabChanged: ((state: ColabStateView) => void) | null = null;
  let colabState: ColabStateView = options.colabState ?? fakeColabState();
  const colabCalls: ComfyOverlayColabRequest[] = [];
  let resolveImport: ((outcome: ComfyImportOutcome) => void) | null = null;
  let counter = 0;
  const calls: ComfyOverlayTasksRequest[] = [];
  let listFails: string | null = null;

  const sources = (): ExecutionSourcesView => ({
    groups: [
      {
        workflowRecordId: ID(7),
        workflowPackageId: ID(5),
        createdAt: '2026-10-10T08:00:00.000Z',
        workKind: 'MOVIE',
        units: [
          {
            generationSegmentId: ID(6),
            segmentOrder: 0,
            unitOrder: 0,
            targetModel: 'minimax_h3',
            modelVersion: 'h3',
            generationMode: 't2v',
            durationSeconds: 12.2,
            promptPreview: '清晨雾港，渡轮缓缓靠岸。',
          },
        ],
      },
    ],
    runtime: {
      available: options.runtimeAvailable !== false,
      endpoint: options.runtimeAvailable === false ? null : 'http://127.0.0.1:8188',
    },
    readOnly: project?.readOnly === true,
  });

  const writable = (): void => {
    if (project?.readOnly) throw new Error('当前项目以只读方式打开，不能修改');
  };

  const TASKS = vi.fn(async (request: ComfyOverlayTasksRequest): Promise<ComfyOverlayTasksView> => {
    calls.push(request);
    if (request.op === 'PROJECT') return { op: 'PROJECT', value: project };
    if (!project) throw new Error('请先在作品集中打开项目。');
    switch (request.op) {
      case 'SOURCES':
        return { op: 'SOURCES', value: sources() };
      case 'LIST':
        if (listFails !== null) throw new Error(listFails);
        return { op: 'LIST', value: { tasks: [...tasks], hasMore: false } };
      case 'DETAIL': {
        const task = tasks.find((item) => item.id === request.taskId);
        if (!task) throw new Error('任务不存在。');
        return {
          op: 'DETAIL',
          value: {
            task,
            transitions: [
              {
                seq: 1,
                fromLabel: null,
                toLabel: '等待中',
                at: '2026-10-11T01:00:00.000Z',
                note: null,
                failureCode: null,
              },
            ],
            results: results[task.id] ?? [],
          },
        };
      }
      case 'CREATE': {
        writable();
        counter += 1;
        const task = fakeTask(`1000000${counter}-0000-4000-8000-000000000001`, 'CREATED');
        tasks.unshift(task);
        return { op: 'CREATE', value: task };
      }
      case 'CANCEL': {
        writable();
        const index = tasks.findIndex((item) => item.id === request.taskId);
        const task = tasks[index];
        if (!task) throw new Error('任务不存在。');
        // a running task is stopped by ComfyUI: the answer is not a confirmed cancellation
        const next =
          task.status === 'RUNNING'
            ? task
            : {
                ...task,
                status: 'CANCELLED' as const,
                statusLabel: '已取消',
                canCancel: false,
                canRetry: true,
              };
        tasks[index] = next;
        return { op: 'CANCEL', value: next };
      }
      case 'RETRY': {
        writable();
        counter += 1;
        const task = fakeTask(`2000000${counter}-0000-4000-8000-000000000001`, 'CREATED', {
          attempt: 2,
        });
        tasks.unshift(task);
        return { op: 'RETRY', value: task };
      }
      case 'OPEN_RESULT':
        return { op: 'OPEN_RESULT', value: { opened: true } };
      default:
        throw new Error('生成任务请求无效。');
    }
  });

  const COLAB = vi.fn(async (request: ComfyOverlayColabRequest): Promise<ColabStateView> => {
    colabCalls.push(request);
    switch (request.op) {
      case 'START_LOGIN':
        colabState = {
          ...colabState,
          stage: 'LOGGING_IN',
          stageLabel: '等待 Google 账号授权…',
          auth: {
            ...colabState.auth,
            loggedIn: false,
            awaitingCode: true,
            authUrl: 'https://accounts.google.com/o/oauth2/auth?client_id=test',
          },
        };
        break;
      case 'SUBMIT_AUTH_CODE':
        colabState = {
          ...colabState,
          stage: 'IDLE',
          auth: {
            ...colabState.auth,
            loggedIn: true,
            email: 'user@example.com',
            awaitingCode: false,
            authUrl: null,
          },
          usage:
            colabState.usage.balance !== null
              ? colabState.usage
              : {
                  balance: 98.5,
                  usageRatePerHour: 1.96,
                  activeAssignments: 1,
                  updatedAt: '2026-11-25T10:00:00.000Z',
                },
        };
        break;
      case 'SAVE_CONFIG':
        colabState = { ...colabState, config: { ...colabState.config, ...request.config } };
        break;
      case 'LAUNCH_AND_CONNECT':
        colabState = {
          ...colabState,
          stage: 'CONNECTED',
          stageLabel: '已通过 Colab 隧道连接到 ComfyUI',
          tunnel: {
            active: true,
            sessionName: request.sessionName ?? colabState.config.sessionName,
            localPort: 18188,
            remotePort: colabState.config.remotePort,
            mappedUrl: 'http://127.0.0.1:18188',
          },
        };
        break;
      case 'DISCONNECT_TUNNEL':
        colabState = {
          ...colabState,
          stage: 'IDLE',
          tunnel: {
            active: false,
            sessionName: null,
            localPort: null,
            remotePort: null,
            mappedUrl: null,
          },
        };
        break;
      case 'CONTINUE_DRIVE_AUTH':
        colabState = { ...colabState, stage: 'CONNECTED', driveAuthUrl: null };
        break;
      case 'INSPECT_MODELS':
      case 'PREPARE_MODELS': {
        const synced = request.op === 'PREPARE_MODELS';
        colabState = {
          ...colabState,
          models: {
            preset: colabState.config.videoModelPreset,
            driveModelsDir:
              colabState.config.driveModelsDir || '/content/drive/MyDrive/ComfyUI-Cloud/models',
            localModelsDir: colabState.config.localModelsDir || '/content/local-models',
            driveFreeGb: 1450,
            localFreeGb: 192.5,
            files: [
              {
                category: 'diffusion_models',
                filename: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
                sizeGbHint: 19.53,
                inDrive: true,
                driveBytes: 20_970_000_000,
                inLocalSsd: synced,
                localBytes: synced ? 20_970_000_000 : 0,
                synced,
              },
              {
                category: 'text_encoders',
                filename: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
                sizeGbHint: 14.61,
                inDrive: true,
                driveBytes: 15_680_000_000,
                inLocalSsd: synced,
                localBytes: synced ? 15_680_000_000 : 0,
                synced,
              },
            ],
            readyForVideo: synced,
            checkedAt: new Date().toISOString(),
          },
        };
        break;
      }
      case 'DOWNLOAD_CUSTOM_MODEL': {
        const filename = request.remoteFile.split('/').pop() || request.remoteFile;
        const prevFiles = colabState.models?.files ?? [];
        colabState = {
          ...colabState,
          models: {
            preset: colabState.config.videoModelPreset,
            driveModelsDir:
              colabState.config.driveModelsDir || '/content/drive/MyDrive/ComfyUI-Cloud/models',
            localModelsDir: colabState.config.localModelsDir || '/content/local-models',
            driveFreeGb: 1445,
            localFreeGb: 190,
            files: [
              ...prevFiles,
              {
                category: request.category,
                filename,
                sizeGbHint: 1.5,
                inDrive: true,
                driveBytes: 1_600_000_000,
                inLocalSsd: colabState.config.syncModelsToLocalSsd,
                localBytes: colabState.config.syncModelsToLocalSsd ? 1_600_000_000 : 0,
                synced: colabState.config.syncModelsToLocalSsd,
              },
            ],
            readyForVideo: true,
            checkedAt: new Date().toISOString(),
          },
        };
        break;
      }
      default:
        break;
    }
    colabChanged?.(colabState);
    return colabState;
  });

  const api = {
    CONTEXT: vi.fn(async () => options.context ?? overlayContext()),
    FRAME: vi.fn(async (request: { mode: string; rect?: unknown }) => ({
      frame:
        request.mode === 'EXPANDED'
          ? { x: 0, y: 0, width: 1166, height: 704 }
          : (request.rect as object),
      u3: { width: 1166, height: 704 },
    })),
    IMPORT_JSON: vi.fn(
      () =>
        new Promise<ComfyImportOutcome>((resolve) => {
          resolveImport = resolve;
        }),
    ),
    IMPORT_PACKAGE: vi.fn(
      () =>
        new Promise<ComfyImportOutcome>((resolve) => {
          resolveImport = resolve;
        }),
    ),
    CANCEL_IMPORT: vi.fn(async () => ({ cancelled: true })),
    TASKS,
    COLAB,
    onContextChanged: vi.fn(() => () => undefined),
    onProgress: vi.fn((listener: (value: ComfyImportProgress) => void) => {
      progress = listener;
      return () => undefined;
    }),
    onTasksChanged: vi.fn((listener: (event: ExecutionChangedEvent) => void) => {
      changed = listener;
      return () => {
        changed = null;
      };
    }),
    onColabChanged: vi.fn((listener: (state: ColabStateView) => void) => {
      colabChanged = listener;
      return () => {
        colabChanged = null;
      };
    }),
  };

  return {
    api,
    tasks,
    calls,
    colabCalls,
    project,
    results,
    emitProgress: (value: ComfyImportProgress) => progress?.(value),
    emitChanged: (event: ExecutionChangedEvent) => changed?.(event),
    emitColabChanged: (state: ColabStateView) => {
      colabState = state;
      colabChanged?.(state);
    },
    finishImport: (value: ComfyImportOutcome) => resolveImport?.(value),
    failLists: (message: string | null) => {
      listFails = message;
    },
  };
}

export type OverlayFake = ReturnType<typeof createFakeOverlayApi>;

export function outcome(overrides: Partial<ComfyImportOutcome> = {}): ComfyImportOutcome {
  return {
    kind: 'JSON',
    status: 'SUCCEEDED',
    failureCode: null,
    message: '导入成功 · 已在 ComfyUI 中打开 1 个工作流，请在 ComfyUI 的工作流标签中切换。',
    detail: null,
    units: [],
    openedCount: 1,
    failedCount: 0,
    ...overrides,
  };
}

import type {
  ExecutionFailureCode,
  ExecutionOutputKind,
  ExecutionRuntimePhase,
  ExecutionStatus,
  ExecutionWorkKind,
} from '@hairuibo/execution-domain';

/**
 * M13 generation execution channels (Generation domain). Renderer DTOs carry no file paths, raw
 * graphs, media bytes or credentials; Main owns the runtime, files and the project database.
 */
export const EXECUTION_CHANNELS = {
  SOURCES: 'hairuibo:generation:execution-sources',
  LIST: 'hairuibo:generation:execution-list',
  DETAIL: 'hairuibo:generation:execution-detail',
  CREATE: 'hairuibo:generation:execution-create',
  CANCEL: 'hairuibo:generation:execution-cancel',
  RETRY: 'hairuibo:generation:execution-retry',
  OPEN_RESULT: 'hairuibo:generation:execution-open-result',
} as const;

/** Main → renderer push event (never invokable). */
export const EXECUTION_EVENTS = {
  CHANGED: 'hairuibo:generation:execution-changed',
} as const;

export interface ExecutionRequestScope {
  projectId: string;
  sessionId: string;
}

export interface ExecutionFailureView {
  code: ExecutionFailureCode;
  message: string;
  stage: ExecutionStatus;
  stageLabel: string;
  detail: string | null;
  retryable: boolean;
  attempt: number;
  maxAttempts: number;
}

export interface ExecutionTaskView {
  id: string;
  name: string;
  status: ExecutionStatus;
  statusLabel: string;
  workKind: ExecutionWorkKind;
  model: { targetModel: string; modelVersion: string; generationMode: string };
  providerName: string;
  source: {
    workId: string;
    segmentId: string;
    sceneId: string;
    shotId: string;
    generationPackageId: string;
    workflowPackageId: string;
    promptVersionId: string;
  };
  runtime: {
    endpoint: string | null;
    executionId: string | null;
    phase: ExecutionRuntimePhase;
    queuePosition: number | null;
    workflowName: string | null;
  };
  attempt: number;
  retryOfTaskId: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  failure: ExecutionFailureView | null;
  outputCount: number;
  canCancel: boolean;
  canRetry: boolean;
  /** Copied from another project (history only). */
  historical: boolean;
}

export interface ExecutionTransitionView {
  seq: number;
  fromLabel: string | null;
  toLabel: string;
  at: string;
  note: string | null;
  failureCode: ExecutionFailureCode | null;
}

export interface ExecutionResultView {
  id: string;
  kind: ExecutionOutputKind;
  mimeType: string;
  sizeBytes: number;
  hashSha256: string;
  assetId: string;
  createdAt: string;
  /** File name only (no directory). */
  fileName: string;
  available: boolean;
}

export interface ExecutionDetailView {
  task: ExecutionTaskView;
  transitions: ExecutionTransitionView[];
  results: ExecutionResultView[];
}

export interface ExecutionSourceUnitBrief {
  generationSegmentId: string;
  segmentOrder: number;
  unitOrder: number;
  targetModel: string;
  modelVersion: string;
  generationMode: string;
  durationSeconds: number;
  promptPreview: string;
}

export interface ExecutionSourceGroupBrief {
  workflowRecordId: string;
  workflowPackageId: string;
  createdAt: string;
  workKind: ExecutionWorkKind;
  units: ExecutionSourceUnitBrief[];
}

export interface ExecutionSourcesView {
  groups: ExecutionSourceGroupBrief[];
  runtime: { available: boolean; endpoint: string | null };
  readOnly: boolean;
}

export interface ExecutionChangedEvent {
  projectId: string;
  taskId: string;
  status: ExecutionStatus;
}

export interface ExecutionIpcRequestMap {
  'hairuibo:generation:execution-sources': ExecutionRequestScope;
  'hairuibo:generation:execution-list': ExecutionRequestScope & { offset?: number };
  'hairuibo:generation:execution-detail': ExecutionRequestScope & { taskId: string };
  'hairuibo:generation:execution-create': ExecutionRequestScope & {
    workflowRecordId: string;
    generationSegmentId: string;
  };
  'hairuibo:generation:execution-cancel': ExecutionRequestScope & { taskId: string };
  'hairuibo:generation:execution-retry': ExecutionRequestScope & { taskId: string };
  'hairuibo:generation:execution-open-result': ExecutionRequestScope & {
    taskId: string;
    resultId: string;
  };
}

export interface ExecutionViewMap {
  'hairuibo:generation:execution-sources': ExecutionSourcesView;
  'hairuibo:generation:execution-list': { tasks: ExecutionTaskView[]; hasMore: boolean };
  'hairuibo:generation:execution-detail': ExecutionDetailView;
  'hairuibo:generation:execution-create': ExecutionTaskView;
  'hairuibo:generation:execution-cancel': ExecutionTaskView;
  'hairuibo:generation:execution-retry': ExecutionTaskView;
  'hairuibo:generation:execution-open-result': { opened: true };
}

export type ExecutionIpcResponseMap = {
  [Channel in keyof ExecutionViewMap]:
    | { ok: true; value: ExecutionViewMap[Channel] }
    | { ok: false; error: { code: string; message: string } };
};

export type ExecutionApi = {
  [Key in keyof typeof EXECUTION_CHANNELS]: (
    request: ExecutionIpcRequestMap[(typeof EXECUTION_CHANNELS)[Key]],
  ) => Promise<ExecutionViewMap[(typeof EXECUTION_CHANNELS)[Key]]>;
} & {
  onChanged: (listener: (event: ExecutionChangedEvent) => void) => () => void;
};

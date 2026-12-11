import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { notifyWorkflowTasks, taskStorageScopes } from '../shell/workflow-task-events';
import type { VideoAspectRatio } from './portfolio-video-preview';
export type PortfolioVideoEngine = 'COMFYUI' | 'TELA';
export type PortfolioVideoTaskScope = 'SEGMENT' | 'RANGE' | 'SCENE' | 'SETUP';
export type PortfolioVideoTaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';
export interface PortfolioVideoTask {
  readonly engine?: PortfolioVideoEngine;
  readonly id: string;
  readonly scope: PortfolioVideoTaskScope;
  readonly segmentIds: readonly string[];
  readonly label: string;
  readonly durationSeconds: number;
  readonly promptReadyCount: number;
  readonly totalSegmentCount: number;
  readonly hasStartFrame: boolean;
  readonly hasEndFrame: boolean;
  readonly note: string;
  readonly status: PortfolioVideoTaskStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly errorMessage?: string;
  readonly resultClipId?: string;
  readonly aspectRatio?: VideoAspectRatio;
  readonly jobId?: string;
  readonly shotId?: string;
  readonly workId?: string;
}
export interface PortfolioVideoTaskDraftInput {
  readonly engine?: PortfolioVideoEngine;
  readonly scope: PortfolioVideoTaskScope;
  readonly segmentIds: readonly string[];
  readonly label?: string;
  readonly durationSeconds: number;
  readonly promptReadyCount: number;
  readonly totalSegmentCount: number;
  readonly hasStartFrame: boolean;
  readonly hasEndFrame: boolean;
  readonly note?: string;
  readonly aspectRatio?: VideoAspectRatio;
  readonly shotId?: string;
  readonly workId?: string;
}
export interface EnqueueVideoTasksResult {
  readonly tasks: PortfolioVideoTask[];
  readonly addedCount: number;
  readonly skippedCount: number;
}
const taskPrefix = (projectId: string): string => `hairuibo.portfolio.videoTasks.v1.${projectId}.`;
const storageKey = (projectId: string, divisionId: string): string =>
  `${taskPrefix(projectId)}${divisionId}`;
const runningStages = new Map<string, string>();
const stageKey = (projectId: string, divisionId: string, taskId: string): string =>
  `${storageKey(projectId, divisionId)}:${taskId}`;
export function updateSceneVideoTaskStage(
  projectId: string,
  divisionId: string,
  taskId: string,
  stage: string,
): void {
  const key = stageKey(projectId, divisionId, taskId);
  if (runningStages.get(key) === stage) return;
  runningStages.set(key, stage);
  notifyWorkflowTasks(projectId);
}
export function listProjectVideoTasks(projectId: string) {
  return taskStorageScopes(taskPrefix(projectId)).flatMap((divisionId) =>
    loadSceneVideoTasks(projectId, divisionId).map((task) => ({
      task,
      divisionId,
      stage: runningStages.get(stageKey(projectId, divisionId, task.id)) ??
        (task.status === 'running'
          ? task.jobId ? '正在查询原云端任务…' : '旧版任务缺少恢复编号，请核对原 ComfyUI 队列'
          : undefined),
    })),
  );
}
function createTaskId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vtask_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function isValidTask(value: unknown): value is PortfolioVideoTask {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const scope = rec['scope'];
  const status = rec['status'];
  return (
    typeof rec['id'] === 'string' &&
    (rec['engine'] === undefined || rec['engine'] === 'COMFYUI' || rec['engine'] === 'TELA') &&
    (scope === 'SEGMENT' || scope === 'RANGE' || scope === 'SCENE' || scope === 'SETUP') &&
    Array.isArray(rec['segmentIds']) &&
    rec['segmentIds'].every((id) => typeof id === 'string') &&
    typeof rec['label'] === 'string' &&
    typeof rec['durationSeconds'] === 'number' &&
    typeof rec['promptReadyCount'] === 'number' &&
    typeof rec['totalSegmentCount'] === 'number' &&
    typeof rec['hasStartFrame'] === 'boolean' &&
    typeof rec['hasEndFrame'] === 'boolean' &&
    typeof rec['note'] === 'string' &&
    (status === 'pending' ||
      status === 'running' ||
      status === 'done' ||
      status === 'failed' ||
      status === 'cancelled') &&
    typeof rec['createdAt'] === 'string' &&
    typeof rec['updatedAt'] === 'string'
  );
}
export function videoTaskDedupeKey(
  scope: PortfolioVideoTaskScope,
  segmentIds: readonly string[],
  shotId?: string,
): string {
  if (scope === 'SCENE') return 'SCENE';
  if (scope === 'SETUP') return `SETUP:${segmentIds[0] ?? ''}:${shotId ?? ''}`;
  const normalized = [...segmentIds].sort().join(',');
  return `${scope}:${normalized}`;
}
export function buildVideoTaskLabel(
  scope: PortfolioVideoTaskScope,
  segments: readonly PortfolioSegment[],
  segmentIds: readonly string[],
  customTitle?: string,
): string {
  const trimmed = customTitle?.trim();
  if (trimmed) return trimmed;
  if (scope === 'SCENE') return '本场整场视频';
  const segById = new Map(segments.map((item) => [item.id, item]));
  const picked = segmentIds
    .map((id) => segById.get(id))
    .filter((item): item is PortfolioSegment => Boolean(item))
    .sort((a, b) => a.order - b.order);
  if (scope === 'SETUP') {
    const seg = picked[0];
    return seg ? `第${seg.order + 1}段 · 机位视频` : '机位实拍视频';
  }
  if (scope === 'SEGMENT') {
    const seg = picked[0];
    return seg ? `第${seg.order + 1}段视频` : '单段视频';
  }
  if (picked.length >= 2) {
    return `第${picked[0]!.order + 1}–${picked.at(-1)!.order + 1}段合并视频`;
  }
  if (picked.length === 1) {
    return `第${picked[0]!.order + 1}段视频`;
  }
  return '多段合并视频';
}
export function loadSceneVideoTasks(projectId: string, divisionId: string): PortfolioVideoTask[] {
  if (!projectId || !divisionId || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(projectId, divisionId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTask);
  } catch {
    return [];
  }
}
export function saveSceneVideoTasks(
  projectId: string,
  divisionId: string,
  tasks: readonly PortfolioVideoTask[],
): void {
  if (!projectId || !divisionId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(projectId, divisionId), JSON.stringify(tasks));
    notifyWorkflowTasks(projectId);
  } catch {
    /* Persistence in localStorage is best-effort. */
  }
}
export function enqueueSceneVideoTasks(
  projectId: string,
  divisionId: string,
  inputs: readonly PortfolioVideoTaskDraftInput[],
): EnqueueVideoTasksResult {
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const activeKeys = new Set(
    existing
      .filter((item) => item.status === 'pending' || item.status === 'running')
      .map((item) => videoTaskDedupeKey(item.scope, item.segmentIds, item.shotId)),
  );
  const now = new Date().toISOString();
  const next = [...existing];
  let addedCount = 0;
  let skippedCount = 0;
  for (const input of inputs) {
    const key = videoTaskDedupeKey(input.scope, input.segmentIds, input.shotId);
    if (activeKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    activeKeys.add(key);
    addedCount += 1;
    next.push({
      id: createTaskId(),
      ...(input.engine ? { engine: input.engine } : {}),
      scope: input.scope,
      segmentIds: [...input.segmentIds],
      ...(input.shotId ? { shotId: input.shotId } : {}),
      ...(input.workId ? { workId: input.workId } : {}),
      label:
        input.label?.trim() ||
        (input.scope === 'SCENE'
          ? '本场整场视频'
          : input.scope === 'SETUP'
            ? '机位实拍视频'
            : input.segmentIds.length > 1
              ? `合并 ${input.segmentIds.length} 段视频`
              : '单段视频'),
      durationSeconds: Math.max(0, Math.round(input.durationSeconds * 10) / 10),
      promptReadyCount: Math.max(0, input.promptReadyCount),
      totalSegmentCount: Math.max(0, input.totalSegmentCount),
      hasStartFrame: input.hasStartFrame,
      hasEndFrame: input.hasEndFrame,
      note: input.note?.trim() ?? '',
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
  }
  saveSceneVideoTasks(projectId, divisionId, next);
  return { tasks: next, addedCount, skippedCount };
}
export function removeSceneVideoTask(
  projectId: string,
  divisionId: string,
  taskId: string,
): PortfolioVideoTask[] {
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const next = existing.filter((item) => item.id !== taskId);
  saveSceneVideoTasks(projectId, divisionId, next);
  return next;
}
export function moveSceneVideoTask(
  projectId: string,
  divisionId: string,
  taskId: string,
  direction: 'up' | 'down',
): PortfolioVideoTask[] {
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const pendingIndices: number[] = [];
  existing.forEach((item, index) => {
    if (item.status === 'pending') pendingIndices.push(index);
  });
  const pos = pendingIndices.findIndex((idx) => existing[idx]?.id === taskId);
  if (pos < 0) return existing;
  const swapPos = direction === 'up' ? pos - 1 : pos + 1;
  if (swapPos < 0 || swapPos >= pendingIndices.length) return existing;
  const idxA = pendingIndices[pos]!;
  const idxB = pendingIndices[swapPos]!;
  const next = [...existing];
  const itemA = next[idxA]!;
  const itemB = next[idxB]!;
  next[idxA] = itemB;
  next[idxB] = itemA;
  saveSceneVideoTasks(projectId, divisionId, next);
  return next;
}
export function clearPendingSceneVideoTasks(
  projectId: string,
  divisionId: string,
): PortfolioVideoTask[] {
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const next = existing.filter((item) => item.status === 'running' || item.status === 'done');
  saveSceneVideoTasks(projectId, divisionId, next);
  return next;
}
export function clearDoneSceneVideoTasks(
  projectId: string,
  divisionId: string,
): PortfolioVideoTask[] {
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const next = existing.filter((item) => item.status !== 'done');
  saveSceneVideoTasks(projectId, divisionId, next);
  return next;
}
export function markSceneVideoTaskStatus(
  projectId: string,
  divisionId: string,
  taskId: string,
  status: PortfolioVideoTaskStatus,
  patch: { errorMessage?: string; resultClipId?: string; jobId?: string } = {},
): PortfolioVideoTask[] {
  const now = new Date().toISOString();
  const existing = loadSceneVideoTasks(projectId, divisionId);
  const key = stageKey(projectId, divisionId, taskId);
  if (status === 'running') {
    const engine = existing.find((item) => item.id === taskId)?.engine;
    runningStages.set(key, engine === 'TELA' ? '等待唤醒算力引擎…' : '准备提交至 ComfyUI…');
  } else {
    runningStages.delete(key);
  }
  const next = existing.map((item) => {
    if (item.id !== taskId) return item;
    const updated: PortfolioVideoTask = {
      ...item,
      status,
      updatedAt: now,
      errorMessage: patch.errorMessage,
      resultClipId: patch.resultClipId,
      jobId: patch.jobId ?? item.jobId,
    };
    return updated;
  });
  saveSceneVideoTasks(projectId, divisionId, next);
  return next;
}

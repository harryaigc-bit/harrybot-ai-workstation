import type { ExecutionTaskView } from '@hairuibo/ipc-contracts';
import type { WorkflowImageTask } from '../../shared/workflow-image-task';
import { loadSceneVideoClips } from '../portfolio/portfolio-video-clips';
import { listProjectVideoTasks } from '../portfolio/portfolio-video-tasks';
import {
  listProjectScriptTasks,
  type ScriptConversionTask,
} from '../prompt-workspace/script-task-queue';
import { readPromptActivities, type LocalTaskStatus } from '../shell/workflow-task-events';

export type TaskKind = 'prompt' | 'video' | 'image';

export interface WorkflowTaskRow {
  readonly id: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly origin: string;
  readonly status: LocalTaskStatus;
  readonly detail: string;
  readonly updatedAt: string;
  readonly script?: ScriptConversionTask;
  readonly scene?: { divisionId: string; segmentId?: string };
  readonly media?: { assetId: string; versionId?: string; mimeType?: string };
  readonly imageId?: string;
  readonly imageProvider?: 'codex' | 'ollama';
  readonly executionId?: string;
}

export const taskStatusLabels: Record<LocalTaskStatus, string> = {
  pending: '待生成',
  running: '进行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export function readLocalTasks(projectId: string): WorkflowTaskRow[] {
  const prompts = listProjectScriptTasks(projectId).map<WorkflowTaskRow>((task) => ({
    id: `script:${task.id}`,
    kind: 'prompt',
    title: task.sceneTitle,
    origin: task.scriptTitle || '提示词 · 剧本拆分',
    status: task.status,
    detail:
      task.errorMessage ??
      (task.importedToPortfolio
        ? '已写入作品集'
        : task.generatedSegmentCount !== undefined
          ? `已生成 ${task.generatedSegmentCount} 段`
          : taskStatusLabels[task.status]),
    updatedAt: task.finishedAt ?? task.startedAt ?? task.createdAt,
    script: task,
  }));
  const direct = readPromptActivities(projectId).map<WorkflowTaskRow>((task) => ({
    ...task,
    kind: 'prompt',
    origin: '提示词 · 即时生成',
  }));
  const clips = new Map<string, ReturnType<typeof loadSceneVideoClips>>();
  const videos = listProjectVideoTasks(projectId).map<WorkflowTaskRow>(
    ({ task, divisionId, stage }) => {
      if (task.resultClipId && !clips.has(divisionId))
        clips.set(divisionId, loadSceneVideoClips(projectId, divisionId));
      const clip = clips.get(divisionId)?.find((item) => item.id === task.resultClipId);
      const wasInterrupted = task.status === 'running' && !stage;
      return {
        id: `video:${divisionId}:${task.id}`,
        kind: 'video',
        title: task.label,
        origin: '作品集',
        status: wasInterrupted ? 'failed' : task.status,
        detail:
          task.errorMessage ??
          stage ??
          (wasInterrupted
            ? '上次执行已中断'
            : task.status === 'done'
              ? '成片已入库'
              : `${task.durationSeconds} 秒`),
        updatedAt: task.updatedAt,
        scene: { divisionId, ...(task.segmentIds[0] ? { segmentId: task.segmentIds[0] } : {}) },
        ...(clip
          ? {
              media: {
                assetId: clip.assetId,
                versionId: clip.assetVersionId,
                mimeType: clip.mimeType,
              },
            }
          : {}),
      };
    },
  );
  return [...prompts, ...direct, ...videos];
}

export function executionRow(task: ExecutionTaskView): WorkflowTaskRow {
  const mode = task.model.generationMode.toLowerCase();
  const kind = /^(?:t2i|i2i|text_to_image|image_to_image)$/.test(mode) ? 'image' : 'video';
  const phases: Record<string, string> = {
    NOT_SUBMITTED: task.statusLabel,
    QUEUED:
      task.runtime.queuePosition === null
        ? 'ComfyUI 队列等待中'
        : `队列位置 ${task.runtime.queuePosition}`,
    EXECUTING: 'ComfyUI 正在执行',
    FINISHED: '正在处理输出',
  };
  const statusMap: Record<string, LocalTaskStatus> = {
    CREATED: 'pending',
    VALIDATING: 'running',
    READY: 'pending',
    RUNNING: 'running',
    PROCESSING_OUTPUT: 'running',
    COMPLETED: 'done',
    SUCCEEDED: 'done',
    FAILED: 'failed',
    CANCELLED: 'cancelled',
  };
  const mappedStatus: LocalTaskStatus =
    task.runtime.phase === 'QUEUED' && task.status === 'RUNNING'
      ? 'pending'
      : (statusMap[task.status] ?? 'pending');
  return {
    id: `execution:${task.id}`,
    executionId: task.id,
    kind,
    title: task.name,
    origin: task.providerName || 'ComfyUI',
    status: mappedStatus,
    detail:
      task.failure?.message ??
      (task.status === 'RUNNING'
        ? (phases[task.runtime.phase] ?? task.statusLabel)
        : task.statusLabel || '—'),
    updatedAt: task.updatedAt,
  };
}

export function imageRow(task: WorkflowImageTask): WorkflowTaskRow {
  return {
    id: `image:${task.id}`,
    kind: 'image',
    title: task.title,
    origin: task.provider,
    status: task.status,
    detail: task.assetId ? '图片已入库' : taskStatusLabels[task.status],
    updatedAt: task.updatedAt,
    ...(task.imageId ? {
      imageId: task.imageId,
      imageProvider: /ollama/i.test(task.provider) || task.provider === '本机 ComfyUI' ? 'ollama' : 'codex',
    } : {}),
    ...(task.assetId ? { media: { assetId: task.assetId } } : {}),
  };
}

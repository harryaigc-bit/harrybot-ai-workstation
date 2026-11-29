import { useEffect } from 'react';
import type { ComfyUiApi, ComfyVideoJobView } from '@hairuibo/ipc-contracts';
import { addSceneVideoClip } from './portfolio-video-clips';
import {
  listProjectVideoTasks, loadSceneVideoTasks, markSceneVideoTaskStatus, updateSceneVideoTaskStage,
  type PortfolioVideoTask,
} from './portfolio-video-tasks';

export const portfolioVideoResultsChanged = new EventTarget();
const inFlight = new Map<string, Promise<ComfyVideoJobView | null>>();

export function applyPortfolioVideoStatus(
  projectId: string, divisionId: string, task: PortfolioVideoTask, job: ComfyVideoJobView,
): void {
  const current = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === task.id);
  if (current?.status !== 'running' || current.jobId !== task.jobId) return;
  if (job.status === 'SUCCEEDED' && job.result) {
    const clipId = `video-${task.jobId}`;
    addSceneVideoClip(projectId, divisionId, {
      id: clipId, scope: task.scope, segmentIds: [...task.segmentIds], label: task.label,
      assetId: job.result.assetId, assetVersionId: job.result.assetVersionId,
      mimeType: job.result.mimeType, source: 'GENERATED', createdAt: new Date().toISOString(),
    });
    markSceneVideoTaskStatus(projectId, divisionId, task.id, 'done', { resultClipId: clipId });
  } else if (job.status === 'FAILED' || job.status === 'CANCELLED') {
    markSceneVideoTaskStatus(projectId, divisionId, task.id,
      job.status === 'FAILED' ? 'failed' : 'cancelled',
      job.errorMessage ? { errorMessage: job.errorMessage } : {});
  } else {
    updateSceneVideoTaskStage(projectId, divisionId, task.id, job.stageLabel);
    return;
  }
  portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
}

export function pollPortfolioVideoTask(
  api: Pick<ComfyUiApi, 'VIDEO_STATUS'>, projectId: string, divisionId: string, task: PortfolioVideoTask,
): Promise<ComfyVideoJobView | null> {
  const jobId = task.jobId;
  if (!jobId) return Promise.resolve(null);
  const key = `${projectId}:${jobId}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const read = api.VIDEO_STATUS({ jobId, projectId }).then((job) => {
    applyPortfolioVideoStatus(projectId, divisionId, task, job);
    return job;
  }).catch(() => {
    updateSceneVideoTaskStage(projectId, divisionId, task.id, '连接暂不可用，保留原任务等待恢复…');
    return null;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, read);
  return read;
}

/** Resume every active scene in the open project even when the portfolio is closed. */
export function usePortfolioVideoRecovery(projectId?: string, sessionId?: string): void {
  useEffect(() => {
    const api = window.hairuiboAPI?.comfyui;
    if (!projectId || !sessionId || !api?.VIDEO_STATUS) return;
    const poll = () => {
      for (const { task, divisionId } of listProjectVideoTasks(projectId)) {
        if (task.status === 'running' && task.jobId) void pollPortfolioVideoTask(api, projectId, divisionId, task);
      }
    };
    poll();
    const timer = window.setInterval(poll, 3000);
    return () => window.clearInterval(timer);
  }, [projectId, sessionId]);
}

import { useEffect } from 'react';
import type { ComfyUiApi, ComfyVideoJobView, FilmProductionApi } from '@hairuibo/ipc-contracts';
import { addSceneVideoClip, loadSceneVideoClips } from './portfolio-video-clips';
import {
  listProjectVideoTasks, loadSceneVideoTasks, markSceneVideoTaskStatus, updateSceneVideoTaskStage,
  type PortfolioVideoTask,
} from './portfolio-video-tasks';

export const portfolioVideoResultsChanged = new EventTarget();
const inFlight = new Map<string, Promise<ComfyVideoJobView | null>>();

export function applyPortfolioVideoStatus(
  projectId: string, divisionId: string, task: PortfolioVideoTask, job: ComfyVideoJobView,
): ComfyVideoJobView {
  const current = loadSceneVideoTasks(projectId, divisionId).find((item) => item.id === task.id);
  if (current?.status !== 'running' || current.jobId !== task.jobId) return job;
  if (job.status === 'SUCCEEDED' && job.result) {
    const clipId = `video-${task.jobId}`;
    const { assetId, assetVersionId } = job.result;
    addSceneVideoClip(projectId, divisionId, {
      id: clipId,
      scope: task.scope === 'SETUP' ? 'SEGMENT' : task.scope,
      segmentIds: [...task.segmentIds],
      label: task.label,
      assetId,
      assetVersionId,
      mimeType: job.result.mimeType,
      source: 'GENERATED',
      createdAt: new Date().toISOString(),
    });
    const filmApi = (
      globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } }
    ).hairuiboAPI?.film;
    if (task.workId && typeof filmApi?.createDailiesTake === 'function') {
      void filmApi
        .createDailiesTake({
          projectId,
          workId: task.workId,
          divisionId,
          segmentId: task.segmentIds[0] ?? null,
          segmentIds: [...task.segmentIds],
          shotId: task.shotId ?? null,
          scope: task.scope,
          assetId,
          assetVersionId,
          label: task.label,
          sourceKind: 'GENERATED',
          mimeType: job.result.mimeType,
          autoCircleIfFirst: true,
        })
        .then(() => {
          portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
        })
        .catch(() => undefined);
    }
    const saved = loadSceneVideoClips(projectId, divisionId).some(
      (clip) =>
        clip.id === clipId && clip.assetId === assetId && clip.assetVersionId === assetVersionId,
    );
    if (!saved) {
      const stageLabel = '云端已生成，成片列表保存失败，等待重试入库…';
      updateSceneVideoTaskStage(projectId, divisionId, task.id, stageLabel);
      return { ...job, status: 'COLLECTING', stageLabel, result: null };
    }
    markSceneVideoTaskStatus(projectId, divisionId, task.id, 'done', { resultClipId: clipId });
  } else if (job.status === 'FAILED' || job.status === 'CANCELLED') {
    markSceneVideoTaskStatus(projectId, divisionId, task.id,
      job.status === 'FAILED' ? 'failed' : 'cancelled',
      job.errorMessage ? { errorMessage: job.errorMessage } : {});
  } else {
    updateSceneVideoTaskStage(projectId, divisionId, task.id, job.stageLabel);
    return job;
  }
  portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
  return job;
}

export function pollPortfolioVideoTask(
  api: Pick<ComfyUiApi, 'VIDEO_STATUS'>, projectId: string, divisionId: string, task: PortfolioVideoTask,
): Promise<ComfyVideoJobView | null> {
  const jobId = task.jobId;
  if (!jobId) return Promise.resolve(null);
  const key = `${projectId}:${jobId}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const read = api
    .VIDEO_STATUS({ jobId, projectId })
    .then((job) => applyPortfolioVideoStatus(projectId, divisionId, task, job))
    .catch(() => {
      updateSceneVideoTaskStage(projectId, divisionId, task.id, '连接暂不可用，保留原任务等待恢复…');
      return null;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, read);
  return read;
}

/** Resume every active scene in the open project even when the portfolio is closed. */
export function usePortfolioVideoRecovery(projectId?: string, sessionId?: string): void {
  useEffect(() => {
    const api = (
      globalThis as unknown as { hairuiboAPI?: { comfyui?: ComfyUiApi } }
    ).hairuiboAPI?.comfyui;
    if (!projectId || !sessionId || typeof api?.VIDEO_STATUS !== 'function') return;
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

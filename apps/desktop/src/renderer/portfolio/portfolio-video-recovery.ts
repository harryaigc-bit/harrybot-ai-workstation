import { useEffect } from 'react';
import type {
  ComfyUiApi,
  ComfyVideoJobView,
  FilmProductionApi,
  TelaApi,
  TelaJobRequest,
  TelaJobView,
} from '@hairuibo/ipc-contracts';
import { addSceneVideoClip, loadSceneVideoClips } from './portfolio-video-clips';
import {
  listProjectVideoTasks,
  loadSceneVideoTasks,
  markSceneVideoTaskStatus,
  saveSceneVideoTasks,
  updateSceneVideoTaskStage,
  type PortfolioVideoTask,
} from './portfolio-video-tasks';
export const portfolioVideoResultsChanged = new EventTarget();
const inFlight = new Map<string, Promise<ComfyVideoJobView | null>>();
export function applyPortfolioVideoStatus(
  projectId: string,
  divisionId: string,
  task: PortfolioVideoTask,
  job: ComfyVideoJobView,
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
      ...(task.shotId ? { shotId: task.shotId } : {}),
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
    if (
      current.engine !== 'TELA' &&
      task.workId &&
      typeof filmApi?.createDailiesTake === 'function'
    ) {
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
    markSceneVideoTaskStatus(
      projectId,
      divisionId,
      task.id,
      job.status === 'FAILED' ? 'failed' : 'cancelled',
      job.errorMessage ? { errorMessage: job.errorMessage } : {},
    );
  } else {
    updateSceneVideoTaskStage(projectId, divisionId, task.id, job.stageLabel);
    return job;
  }
  portfolioVideoResultsChanged.dispatchEvent(new Event('change'));
  return job;
}
export function pollPortfolioVideoTask(
  api: Pick<ComfyUiApi, 'VIDEO_STATUS'> | undefined,
  projectId: string,
  divisionId: string,
  task: PortfolioVideoTask,
  tela?: { JOB_STATUS(request: TelaJobRequest): Promise<ComfyVideoJobView> },
): Promise<ComfyVideoJobView | null> {
  const jobId = task.jobId;
  const readStatus = task.engine === 'TELA' ? tela?.JOB_STATUS : api?.VIDEO_STATUS;
  if (!jobId || !readStatus) {
    return Promise.resolve(null);
  }
  const key = `${task.engine ?? 'COMFYUI'}:${projectId}:${jobId}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const read = readStatus({ jobId, projectId })
    .then((job) => applyPortfolioVideoStatus(projectId, divisionId, task, job))
    .catch(() => {
      updateSceneVideoTaskStage(
        projectId,
        divisionId,
        task.id,
        '连接暂不可用，保留原任务等待恢复…',
      );
      return null;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, read);
  return read;
}
// Native Dailies are already committed when this event arrives. The renderer
// links the same asset version to the existing scene playlist exactly once.
export function applyTelaPortfolioJob(job: TelaJobView): void {
  const { projectId, divisionId, workId, jobId } = job;
  if (!divisionId || !workId) {
    return;
  }
  const tasks = loadSceneVideoTasks(projectId, divisionId);
  let task = tasks.find((item) => item.engine === 'TELA' && item.jobId === jobId);
  if (!task) {
    if (
      job.status === 'SUCCEEDED' &&
      loadSceneVideoClips(projectId, divisionId).some((clip) => clip.id === `video-${job.jobId}`)
    ) {
      return;
    }
    const segmentIds = job.segmentIds ?? [];
    task = {
      id: `tela:${jobId}`,
      jobId,
      workId,
      segmentIds,
      ...(job.shotId ? { shotId: job.shotId } : {}),
      engine: 'TELA',
      scope:
        job.scope ?? (segmentIds.length > 1 ? 'RANGE' : segmentIds.length ? 'SEGMENT' : 'SCENE'),
      label: job.label,
      durationSeconds: job.frames / 24,
      promptReadyCount: segmentIds.length,
      totalSegmentCount: segmentIds.length,
      hasStartFrame: job.mode === 'fl2v',
      hasEndFrame: job.mode === 'fl2v',
      note: '',
      status: 'running',
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
    saveSceneVideoTasks(projectId, divisionId, [...tasks, task]);
  } else if (task.status === 'failed' || task.status === 'cancelled') {
    if (job.status === 'FAILED' || job.status === 'CANCELLED') {
      return;
    }
    markSceneVideoTaskStatus(projectId, divisionId, task.id, 'running', { jobId });
  }
  applyPortfolioVideoStatus(projectId, divisionId, task, job);
}

export function usePortfolioVideoRecovery(projectId?: string, sessionId?: string): void {
  useEffect(() => {
    const api = (
      globalThis as unknown as { hairuiboAPI?: { comfyui?: ComfyUiApi; tela?: TelaApi } }
    ).hairuiboAPI;
    if (!projectId || !sessionId || (!api?.comfyui && !api?.tela)) {
      return undefined;
    }
    const poll = (): void => {
      for (const { task, divisionId } of listProjectVideoTasks(projectId)) {
        if (task.status === 'running' && task.jobId) {
          void pollPortfolioVideoTask(api.comfyui, projectId, divisionId, task, api.tela);
        }
      }
    };
    let alive = true;
    const observed = new Set<string>();
    const off = api.tela?.onJobsChanged((job) => {
      if (job.projectId === projectId) {
        observed.add(job.jobId);
        applyTelaPortfolioJob(job);
      }
    });
    if (api.tela) {
      void api.tela
        .LIST_JOBS({ projectId })
        .then((jobs) => {
          if (alive) {
            jobs.filter((job) => !observed.has(job.jobId)).forEach(applyTelaPortfolioJob);
          }
        })
        .catch(() => undefined);
    }
    poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      alive = false;
      off?.();
      window.clearInterval(timer);
    };
  }, [projectId, sessionId]);
}

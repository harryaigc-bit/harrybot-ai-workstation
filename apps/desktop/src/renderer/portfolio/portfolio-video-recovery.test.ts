// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { loadSceneVideoClips } from './portfolio-video-clips';
import { applyPortfolioVideoStatus, pollPortfolioVideoTask } from './portfolio-video-recovery';
import {
  loadSceneVideoTasks,
  saveSceneVideoTasks,
  type PortfolioVideoTask,
} from './portfolio-video-tasks';

it('recovers a Tela task through Tela and only links the result once', async () => {
  const task: PortfolioVideoTask = {
    id: 'local-id',
    jobId: 'tela-id',
    engine: 'TELA',
    workId: 'work',
    scope: 'SEGMENT',
    segmentIds: ['segment'],
    label: '镜头 01',
    durationSeconds: 3,
    promptReadyCount: 1,
    totalSegmentCount: 1,
    hasStartFrame: false,
    hasEndFrame: false,
    note: '',
    status: 'running',
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:00.000Z',
  };
  const job = {
    jobId: 'tela-id',
    status: 'SUCCEEDED' as const,
    stageLabel: '已入库',
    promptId: null,
    errorMessage: null,
    result: {
      assetId: 'asset',
      assetVersionId: 'version',
      mimeType: 'video/mp4',
      fileName: 'video.mp4',
      sizeBytes: 100,
    },
  };
  const createDailiesTake = vi.fn(async () => ({}));
  const VIDEO_STATUS = vi.fn(async () => job);
  const JOB_STATUS = vi.fn(async () => job);
  vi.stubGlobal('hairuiboAPI', { film: { createDailiesTake } });
  try {
    saveSceneVideoTasks('project', 'division', [task]);
    await pollPortfolioVideoTask({ VIDEO_STATUS }, 'project', 'division', task, { JOB_STATUS });
    applyPortfolioVideoStatus('project', 'division', task, job);
    expect(JOB_STATUS).toHaveBeenCalledWith({ projectId: 'project', jobId: 'tela-id' });
    expect(VIDEO_STATUS).not.toHaveBeenCalled();
    expect(createDailiesTake).not.toHaveBeenCalled();
    expect(loadSceneVideoClips('project', 'division')).toMatchObject([
      { assetVersionId: 'version' },
    ]);
    expect(loadSceneVideoTasks('project', 'division')[0]?.status).toBe('done');
  } finally {
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

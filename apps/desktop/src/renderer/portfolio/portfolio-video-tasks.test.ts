// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComfyVideoJobView } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import { loadSceneVideoClips } from './portfolio-video-clips';
import { pollPortfolioVideoTask } from './portfolio-video-recovery';
import {
  buildVideoTaskLabel,
  clearDoneSceneVideoTasks,
  clearPendingSceneVideoTasks,
  enqueueSceneVideoTasks,
  loadSceneVideoTasks,
  markSceneVideoTaskStatus,
  moveSceneVideoTask,
  removeSceneVideoTask,
  videoTaskDedupeKey,
  type PortfolioVideoTaskDraftInput,
} from './portfolio-video-tasks';

const baseSeg = productionFixture().segments[0]!;
const seg = (id: string, order: number, durationSeconds = 10): PortfolioSegment => ({
  ...baseSeg,
  id,
  startNodeId: `n-${order}`,
  endNodeId: `n-${order + 1}`,
  order,
  durationSeconds,
});

const draft = (
  overrides: Partial<PortfolioVideoTaskDraftInput> = {},
): PortfolioVideoTaskDraftInput => ({
  scope: 'SEGMENT',
  segmentIds: ['seg-1'],
  label: '第1段视频',
  durationSeconds: 10,
  promptReadyCount: 1,
  totalSegmentCount: 1,
  hasStartFrame: true,
  hasEndFrame: false,
  note: '',
  ...overrides,
});

describe('portfolio-video-tasks', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('builds consistent labels and order-independent dedupe keys for single, range, and scene scopes', () => {
    const segments = [seg('seg-1', 0), seg('seg-2', 1), seg('seg-3', 2)];

    expect(buildVideoTaskLabel('SEGMENT', segments, ['seg-2'])).toBe('第2段视频');
    expect(buildVideoTaskLabel('RANGE', segments, ['seg-3', 'seg-1'])).toBe('第1–3段合并视频');
    expect(buildVideoTaskLabel('SCENE', segments, ['seg-1', 'seg-2', 'seg-3'])).toBe('本场整场视频');
    expect(buildVideoTaskLabel('RANGE', segments, ['seg-1', 'seg-2'], ' 序幕连续镜头 ')).toBe(
      '序幕连续镜头',
    );

    expect(videoTaskDedupeKey('RANGE', ['seg-3', 'seg-1'])).toBe(
      videoTaskDedupeKey('RANGE', ['seg-1', 'seg-3']),
    );
    expect(videoTaskDedupeKey('SCENE', ['seg-1'])).toBe('SCENE');
  });

  it('enqueues tasks with deduplication against active pending/running entries and reloads cleanly', () => {
    const first = enqueueSceneVideoTasks('p-1', 'div-1', [
      draft({ scope: 'SEGMENT', segmentIds: ['seg-1'], label: '第1段视频' }),
      draft({
        scope: 'RANGE',
        segmentIds: ['seg-1', 'seg-2', 'seg-3'],
        label: '第1–3段合并视频',
        durationSeconds: 30,
        totalSegmentCount: 3,
      }),
    ]);
    expect(first.addedCount).toBe(2);
    expect(first.skippedCount).toBe(0);
    expect(first.tasks).toHaveLength(2);

    const dup = enqueueSceneVideoTasks('p-1', 'div-1', [
      draft({ scope: 'SEGMENT', segmentIds: ['seg-1'], label: '重复单段' }),
      draft({ scope: 'SCENE', segmentIds: ['seg-1', 'seg-2', 'seg-3'], label: '本场整场视频' }),
    ]);
    expect(dup.addedCount).toBe(1);
    expect(dup.skippedCount).toBe(1);
    expect(dup.tasks.map((t) => t.label)).toEqual([
      '第1段视频',
      '第1–3段合并视频',
      '本场整场视频',
    ]);

    const reloaded = loadSceneVideoTasks('p-1', 'div-1');
    expect(reloaded).toHaveLength(3);
  });

  it('retries saving a generated clip on the original job until it can mark the task done', async () => {
    const projectId = 'p-1';
    const divisionId = 'div-1';
    const jobId = 'cloud-job-1';
    const { tasks } = enqueueSceneVideoTasks(projectId, divisionId, [draft()]);
    const [running] = markSceneVideoTaskStatus(projectId, divisionId, tasks[0]!.id, 'running', {
      jobId,
    });
    const completed: ComfyVideoJobView = {
      jobId,
      status: 'SUCCEEDED',
      stageLabel: '视频已生成',
      promptId: 'prompt-1',
      errorMessage: null,
      result: {
        assetId: 'asset-1',
        assetVersionId: 'version-1',
        mimeType: 'video/mp4',
        fileName: 'test.mp4',
        sizeBytes: 12,
      },
    };
    const api = { VIDEO_STATUS: vi.fn().mockResolvedValue(completed) };
    const setItem = Storage.prototype.setItem;
    const save = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key.startsWith('hairuibo.portfolio.videoClips.v1.')) {
          throw new DOMException('quota', 'QuotaExceededError');
        }
        setItem.call(this, key, value);
      });

    const pending = await pollPortfolioVideoTask(api, projectId, divisionId, running!);
    expect(pending).toMatchObject({ status: 'COLLECTING', result: null });
    expect(pending?.stageLabel).toContain('成片列表保存失败');
    expect(loadSceneVideoTasks(projectId, divisionId)[0]).toMatchObject({ status: 'running', jobId });
    expect(loadSceneVideoTasks(projectId, divisionId)[0]?.resultClipId).toBeUndefined();
    expect(loadSceneVideoClips(projectId, divisionId)).toEqual([]);

    save.mockRestore();
    expect(await pollPortfolioVideoTask(api, projectId, divisionId, running!)).toEqual(completed);
    await pollPortfolioVideoTask(api, projectId, divisionId, running!);
    expect(api.VIDEO_STATUS.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ projectId, jobId }]));
    expect(loadSceneVideoTasks(projectId, divisionId)[0]).toMatchObject({
      status: 'done',
      resultClipId: 'video-cloud-job-1',
    });
    expect(loadSceneVideoClips(projectId, divisionId)).toEqual([
      expect.objectContaining({ id: 'video-cloud-job-1', assetId: 'asset-1', assetVersionId: 'version-1' }),
    ]);
  });

  it('reorders pending tasks without displacing done/running tasks and clears pending/done cleanly', () => {
    const initial = enqueueSceneVideoTasks('p-1', 'div-1', [
      draft({ segmentIds: ['seg-1'], label: '任务A' }),
      draft({ segmentIds: ['seg-2'], label: '任务B' }),
      draft({ segmentIds: ['seg-3'], label: '任务C' }),
    ]).tasks;

    markSceneVideoTaskStatus('p-1', 'div-1', initial[0]!.id, 'done', { resultClipId: 'clip-1' });
    const moved = moveSceneVideoTask('p-1', 'div-1', initial[2]!.id, 'up');
    expect(moved.map((t) => `${t.label}:${t.status}`)).toEqual([
      '任务A:done',
      '任务C:pending',
      '任务B:pending',
    ]);

    const removed = removeSceneVideoTask('p-1', 'div-1', initial[1]!.id);
    expect(removed.map((t) => t.label)).toEqual(['任务A', '任务C']);

    const afterClearPending = clearPendingSceneVideoTasks('p-1', 'div-1');
    expect(afterClearPending.map((t) => t.label)).toEqual(['任务A']);

    const afterClearDone = clearDoneSceneVideoTasks('p-1', 'div-1');
    expect(afterClearDone).toHaveLength(0);
  });
});

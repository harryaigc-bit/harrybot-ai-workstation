// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type {
  TelaApi,
  TelaEnqueueJobRequest,
  TelaJobView,
  TelaRuntimeStateView,
} from '@hairuibo/ipc-contracts';
import { TelaStudioPage } from './TelaStudioPage';

const runtime: TelaRuntimeStateView = {
  config: {
    backend: 'COLAB',
    colabGpu: 'L4',
    colabSessionName: 'tela',
    colabDriveRoot: 'Hairuibo-Tela',
    reuseExistingComfyDriveModels: true,
    autoStopColabOnIdle: true,
    enableSpark: true,
    localBinaryPath: '',
    localModelsDir: '',
    localPort: 8765,
    localVramBudgetGb: null,
    defaultRecipe: 'quality_25s',
    defaultAudio: 'generate',
  },
  stage: 'IDLE',
  stageLabel: '未启动',
  busy: false,
  activeFamily: null,
  endpointUrl: null,
  gpuName: null,
  smArch: null,
  vramUsedMb: null,
  vramTotalMb: null,
  driveAuthUrl: null,
  autoStopCountdownSec: null,
  repoFiles: [],
  lastError: null,
  logs: [],
};
const project = {
  projectId: 'p',
  sessionId: 's',
  readOnly: false,
  name: '测试项目',
  type: 'MOVIE',
};
const response = (request: TelaEnqueueJobRequest): TelaJobView => ({
  jobId: request.jobId ?? 'queue-job',
  projectId: request.projectId,
  label: request.label,
  status: 'QUEUED',
  stageLabel: '等待唤醒算力引擎…',
  promptId: null,
  remoteJobId: null,
  errorMessage: null,
  result: null,
  backend: 'COLAB',
  mode: request.mode,
  frames: 73,
  width: 864,
  height: 480,
  audioPolicy: 'generate',
  cancelRequested: false,
  progressPercent: null,
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
});

it('queues a cold Ref2VA job with the reordered asset versions and plays the committed MP4', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const version = (name: string) => ({
    id: name,
    type: 'IMAGE',
    label: name,
    versionId: `${name}-v2`,
    versionIds: [`${name}-v2`],
  });
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({
        production: null,
        sources: { works: [], divisions: [], assets: [version('a'), version('b')] },
      }),
    },
    readAssetVersionBytes: async () => ({ bytes: new Uint8Array([0]), mimeType: 'image/png' }),
  });
  const enqueue = vi.fn(async (request: TelaEnqueueJobRequest) => response(request));
  const listeners = new Set<(job: TelaJobView) => void>();
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: unavailable,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [],
    ENQUEUE_JOB: enqueue,
    onStateChanged: () => () => undefined,
    onJobsChanged: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  const click = async (text: string): Promise<void> => {
    const button = [...node.querySelectorAll('button')].find(
      (item) => item.textContent?.includes(text) || item.getAttribute('aria-label') === text,
    );
    expect(button).toBeDefined();
    await act(async () => button?.click());
  };
  const choose = async (value: string): Promise<void> => {
    const placeholder = node.querySelector<HTMLButtonElement>(
      '[data-testid="tela-ref-add-placeholder"]',
    );
    expect(placeholder).not.toBeNull();
    await act(async () => {
      placeholder?.click();
    });
    const option = node.querySelector<HTMLButtonElement>(
      `[data-testid="tela-ref-option-${value}"]`,
    );
    expect(option).not.toBeNull();
    await act(async () => {
      option?.click();
    });
    const confirm = node.querySelector<HTMLButtonElement>(
      '[data-testid="tela-ref-picker-confirm-btn"]',
    );
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm?.click();
    });
  };
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    await click('参考生视频');
    await choose('a');
    await choose('b');
    await click('将图片 2 前移');
    const input = node.querySelector('textarea');
    expect(input).toBeDefined();
    await act(async () => {
      if (!input) {
        return;
      }
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        input,
        '<Picture 1> 看向 <Picture 2>',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('一键冷启动并生成视频');
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'r2v',
        durationSeconds: 73 / 24,
        projectId: 'p',
        referenceAssets: [
          { assetId: 'b', assetVersionId: 'b-v2', label: 'b' },
          { assetId: 'a', assetVersionId: 'a-v2', label: 'a' },
        ],
      }),
    );
    const request = enqueue.mock.calls[0]?.[0];
    expect(request).toBeDefined();
    if (!request) {
      return;
    }
    await act(async () => {
      for (const listener of listeners) {
        listener({
          ...response(request),
          updatedAt: '2026-12-09T00:00:01.000Z',
          status: 'SUCCEEDED',
          stageLabel: '完成',
          progressPercent: 100,
          result: {
            assetId: 'output',
            assetVersionId: 'output-v1',
            mimeType: 'video/mp4',
            fileName: 'output.mp4',
            sizeBytes: 42,
            hasAudio: true,
          },
        });
      }
    });
    expect(node.querySelector('video')?.getAttribute('src')).toBe(
      'hairuibo-asset://asset/p/output/output-v1',
    );
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('runs upscale post-process from operating page and auto-displays frames after duration tile selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({ production: null, sources: { works: [], divisions: [], assets: [] } }),
    },
  });
  const doneJob: TelaJobView = {
    jobId: 'job-ready-1',
    projectId: 'p',
    status: 'SUCCEEDED',
    backend: 'COLAB',
    mode: 't2v',
    label: '成片镜头',
    stageLabel: '成片已校验并入库',
    promptId: null,
    remoteJobId: null,
    cancelRequested: false,
    progressPercent: 100,
    frames: 73,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    errorMessage: null,
    result: {
      assetId: 'a-1',
      assetVersionId: 'v-1',
      mimeType: 'video/mp4',
      fileName: 'clip.mp4',
      sizeBytes: 128,
      hasAudio: true,
    },
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:05.000Z',
  };
  const postProcess = vi.fn(async () => ({
    ...doneJob,
    jobId: 'job-upscaled-1',
    label: '成片镜头 · AI 超分 2×',
    updatedAt: '2026-12-09T00:00:10.000Z',
  }));
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: postProcess,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [doneJob],
    ENQUEUE_JOB: unavailable,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    const autoFrames = node.querySelector('[data-testid="tela-auto-frames"]');
    expect(autoFrames?.textContent).toContain('73 帧');

    const trigger = node.querySelector<HTMLDivElement>(
      '[data-od-id="tela-duration-picker-trigger"]',
    );
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.click();
    });
    const tile124 = [...document.body.querySelectorAll<HTMLButtonElement>('.seg-tile')].find(
      (btn) => btn.textContent?.includes('5.2s'),
    );
    expect(tile124).toBeDefined();
    await act(async () => {
      tile124?.click();
    });
    expect(node.querySelector('[data-testid="tela-auto-frames"]')?.textContent).toContain('124 帧');

    const upscaleBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-upscale-btn"]');
    expect(upscaleBtn).not.toBeNull();
    await act(async () => upscaleBtn?.click());
    expect(postProcess).toHaveBeenCalledWith({
      projectId: 'p',
      jobId: 'job-ready-1',
      effect: 'upscale',
    });
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('opens runtime drawer and attaches an unbound video job back to a portfolio shot', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const createDailiesTake = vi.fn(async () => ({ take: { id: 'take-new' } }));
  const setCircleTake = vi.fn(async () => ({}));
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({
        production: {
          revision: 1,
          state: {
            works: [{ id: 'w1', kind: 'MOVIE' }],
            divisions: [{ id: 'd1', workId: 'w1', kind: 'SCENE' }],
            segments: [
              {
                id: 'seg1',
                workId: 'w1',
                actOrEpisodeId: 'd1',
                order: 0,
                durationSeconds: 5,
                state: 'ACTIVE',
              },
            ],
            promptBindings: [],
          },
        },
        sources: {
          works: [{ id: 'w1', title: '测试电影', sourceGap: false }],
          divisions: [{ id: 'd1', workId: 'w1', title: '第 1 场', sourceGap: false }],
          assets: [],
        },
      }),
    },
    film: {
      createDailiesTake,
      setCircleTake,
    },
  });
  const doneJob: TelaJobView = {
    jobId: 'free-job-1',
    projectId: 'p',
    label: '自由抽卡神镜头',
    status: 'SUCCEEDED',
    stageLabel: '完成',
    promptId: null,
    remoteJobId: null,
    errorMessage: null,
    result: {
      assetId: 'a-out',
      assetVersionId: 'a-out-v1',
      mimeType: 'video/mp4',
      fileName: 'free.mp4',
      sizeBytes: 128,
      hasAudio: true,
    },
    backend: 'COLAB',
    mode: 't2v',
    frames: 124,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    cancelRequested: false,
    progressPercent: 100,
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:05.000Z',
  };
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: unavailable,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [doneJob],
    ENQUEUE_JOB: unavailable,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    const drawerBtn = node.querySelector<HTMLButtonElement>(
      '[data-testid="tela-runtime-drawer-btn"]',
    );
    expect(drawerBtn).not.toBeNull();
    await act(async () => drawerBtn?.click());
    const drawerEl = node.querySelector('[data-testid="tela-runtime-drawer"]');
    expect(drawerEl).not.toBeNull();
    expect(drawerEl?.textContent).not.toContain('AI 超分 2×');
    expect(drawerEl?.textContent).not.toContain('人脸放大…');
    expect(node.querySelector('[data-testid="tela-upscale-btn"]')).not.toBeNull();
    expect(node.querySelector('[data-testid="tela-face-zoom-btn"]')).not.toBeNull();
    const closeDrawerBtn = node.querySelector<HTMLButtonElement>(
      '[aria-label="关闭算力与云盘抽屉"]',
    );
    await act(async () => closeDrawerBtn?.click());
    expect(node.querySelector('[data-testid="tela-runtime-drawer"]')).toBeNull();

    const attachBtn = node.querySelector<HTMLButtonElement>(
      '[data-testid="tela-attach-to-shot-btn"]',
    );
    expect(attachBtn).not.toBeNull();
    await act(async () => attachBtn?.click());
    expect(node.querySelector('[data-testid="tela-attach-shot-modal"]')).not.toBeNull();
    const confirmBtn = node.querySelector<HTMLButtonElement>(
      '[data-testid="tela-attach-confirm-btn"]',
    );
    await act(async () => confirmBtn?.click());
    expect(createDailiesTake).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p',
        workId: 'w1',
        divisionId: 'd1',
        segmentId: 'seg1',
        assetId: 'a-out',
        assetVersionId: 'a-out-v1',
      }),
    );
    expect(setCircleTake).toHaveBeenCalledWith({ projectId: 'p', takeId: 'take-new' });
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('runs upscale post-process from operating page and auto-displays frames after duration tile selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({ production: null, sources: { works: [], divisions: [], assets: [] } }),
    },
  });
  const doneJob: TelaJobView = {
    jobId: 'job-ready-1',
    projectId: 'p',
    status: 'SUCCEEDED',
    backend: 'COLAB',
    mode: 't2v',
    label: '成片镜头',
    stageLabel: '成片已校验并入库',
    promptId: null,
    remoteJobId: null,
    cancelRequested: false,
    progressPercent: 100,
    frames: 73,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    errorMessage: null,
    result: {
      assetId: 'a-1',
      assetVersionId: 'v-1',
      mimeType: 'video/mp4',
      fileName: 'clip.mp4',
      sizeBytes: 128,
      hasAudio: true,
    },
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:05.000Z',
  };
  const postProcess = vi.fn(async () => ({
    ...doneJob,
    jobId: 'job-upscaled-1',
    label: '成片镜头 · AI 超分 2×',
    updatedAt: '2026-12-09T00:00:10.000Z',
  }));
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: postProcess,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [doneJob],
    ENQUEUE_JOB: unavailable,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    const autoFrames = node.querySelector('[data-testid="tela-auto-frames"]');
    expect(autoFrames?.textContent).toContain('73 帧');

    const trigger = node.querySelector<HTMLDivElement>(
      '[data-od-id="tela-duration-picker-trigger"]',
    );
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.click();
    });
    const tile124 = [...document.body.querySelectorAll<HTMLButtonElement>('.seg-tile')].find(
      (btn) => btn.textContent?.includes('5.2s'),
    );
    expect(tile124).toBeDefined();
    await act(async () => {
      tile124?.click();
    });
    expect(node.querySelector('[data-testid="tela-auto-frames"]')?.textContent).toContain('124 帧');

    const upscaleBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-upscale-btn"]');
    expect(upscaleBtn).not.toBeNull();
    await act(async () => upscaleBtn?.click());
    expect(postProcess).toHaveBeenCalledWith({
      projectId: 'p',
      jobId: 'job-ready-1',
      effect: 'upscale',
    });
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('deletes failed Tela queue jobs from the filmstrip card button', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({ production: null, sources: { works: [], divisions: [], assets: [] } }),
    },
  });
  const localRuntime: TelaRuntimeStateView = {
    ...runtime,
    stage: 'READY',
    stageLabel: '引擎已就绪',
    activeFamily: 'fl2va',
    endpointUrl: 'http://127.0.0.1:8190/',
    gpuName: 'L4',
    smArch: '8.9',
    vramUsedMb: 12000,
    vramTotalMb: 24576,
    colabRemainingCu: 80,
  };
  const failedJob: TelaJobView = {
    jobId: 'job-failed-1',
    projectId: 'p',
    status: 'FAILED',
    backend: 'COLAB',
    mode: 't2v',
    label: '失败镜头',
    stageLabel: 'Tela 任务失败',
    promptId: null,
    remoteJobId: null,
    cancelRequested: false,
    progressPercent: null,
    frames: 124,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    errorMessage: 'OOM',
    result: null,
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:05.000Z',
  };
  const deleteJob = vi.fn(async () => ({ deleted: true as const, jobId: 'job-failed-1' }));
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => localRuntime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: unavailable,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: deleteJob,
    LIST_JOBS: async () => [failedJob],
    ENQUEUE_JOB: unavailable,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    const delBtn = node.querySelector<HTMLButtonElement>('[aria-label="删除任务 失败镜头"]');
    expect(delBtn).not.toBeNull();
    await act(async () => delBtn?.click());
    expect(deleteJob).toHaveBeenCalledWith({ projectId: 'p', jobId: 'job-failed-1' });
    expect(node.querySelector('[aria-label="删除任务 失败镜头"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('runs upscale post-process from operating page and auto-displays frames after duration tile selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({ production: null, sources: { works: [], divisions: [], assets: [] } }),
    },
  });
  const doneJob: TelaJobView = {
    jobId: 'job-ready-1',
    projectId: 'p',
    status: 'SUCCEEDED',
    backend: 'COLAB',
    mode: 't2v',
    label: '成片镜头',
    stageLabel: '成片已校验并入库',
    promptId: null,
    remoteJobId: null,
    cancelRequested: false,
    progressPercent: 100,
    frames: 73,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    errorMessage: null,
    result: {
      assetId: 'a-1',
      assetVersionId: 'v-1',
      mimeType: 'video/mp4',
      fileName: 'clip.mp4',
      sizeBytes: 128,
      hasAudio: true,
    },
    createdAt: '2026-12-09T00:00:00.000Z',
    updatedAt: '2026-12-09T00:00:05.000Z',
  };
  const postProcess = vi.fn(async () => ({
    ...doneJob,
    jobId: 'job-upscaled-1',
    label: '成片镜头 · AI 超分 2×',
    updatedAt: '2026-12-09T00:00:10.000Z',
  }));
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: postProcess,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [doneJob],
    ENQUEUE_JOB: unavailable,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));
    const autoFrames = node.querySelector('[data-testid="tela-auto-frames"]');
    expect(autoFrames?.textContent).toContain('73 帧');

    const trigger = node.querySelector<HTMLDivElement>(
      '[data-od-id="tela-duration-picker-trigger"]',
    );
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.click();
    });
    const tile124 = [...document.body.querySelectorAll<HTMLButtonElement>('.seg-tile')].find(
      (btn) => btn.textContent?.includes('5.2s'),
    );
    expect(tile124).toBeDefined();
    await act(async () => {
      tile124?.click();
    });
    expect(node.querySelector('[data-testid="tela-auto-frames"]')?.textContent).toContain('124 帧');

    const upscaleBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-upscale-btn"]');
    expect(upscaleBtn).not.toBeNull();
    await act(async () => upscaleBtn?.click());
    expect(postProcess).toHaveBeenCalledWith({
      projectId: 'p',
      jobId: 'job-ready-1',
      effect: 'upscale',
    });
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('opens categorized reference picker, binds prop state, and syncs portfolio job prompt/references into right panel', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('hairuiboAPI', {
    portfolio: {
      LOAD: async () => ({
        production: null,
        sources: {
          works: [{ id: 'w1', title: '测试电影', sourceGap: false }],
          divisions: [{ id: 'd1', workId: 'w1', title: '第1场', sourceGap: false }],
          assets: [
            {
              id: 'prop-good',
              type: 'IMAGE',
              label: '青铜剑·完好',
              versionId: 'pg-v1',
              versionIds: ['pg-v1'],
            },
            {
              id: 'prop-broken',
              type: 'IMAGE',
              label: '青铜剑·断刃',
              versionId: 'pb-v1',
              versionIds: ['pb-v1'],
            },
            {
              id: 'char-hero',
              type: 'IMAGE',
              label: '沈默·常服',
              versionId: 'ch-v1',
              versionIds: ['ch-v1'],
            },
          ],
          assetMeta: {
            'prop-good': {
              kind: 'PROP',
              ownerName: '青铜剑',
              stateName: '完好',
              entryId: 'entry-sword',
            },
            'prop-broken': {
              kind: 'PROP',
              ownerName: '青铜剑',
              stateName: '断刃',
              entryId: 'entry-sword',
            },
            'char-hero': {
              kind: 'CHARACTER',
              ownerName: '沈默',
              stateName: '常服',
            },
          },
        },
      }),
    },
    readAssetVersionBytes: async () => ({ bytes: new Uint8Array([0]), mimeType: 'image/png' }),
  });

  const portfolioJob: TelaJobView = {
    jobId: 'pf-job-1',
    projectId: 'p',
    backend: 'COLAB',
    mode: 'r2v',
    label: '镜头 01 · 第1条',
    status: 'EXECUTING',
    stageLabel: 'GPU 渲染中…',
    promptId: null,
    remoteJobId: 'remote-1',
    cancelRequested: false,
    progressPercent: 45,
    frames: 124,
    width: 1280,
    height: 704,
    audioPolicy: 'generate',
    errorMessage: null,
    result: null,
    workId: 'w1',
    divisionId: 'd1',
    segmentIds: ['seg-1'],
    prompt: '<Picture 1> 握着 <Picture 2> 站在暴雨屋檐下',
    aspectRatio: '16:9',
    referenceAssets: [
      { assetId: 'char-hero', assetVersionId: 'ch-v1', label: '沈默（常服）' },
      { assetId: 'prop-broken', assetVersionId: 'pb-v1', label: '青铜剑（断刃）' },
    ],
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:05.000Z',
  };

  const enqueue = vi.fn(async (request: TelaEnqueueJobRequest) => response(request));
  const unavailable = async (): Promise<never> => {
    throw new Error('unexpected request');
  };
  const api: TelaApi = {
    GET_STATE: async () => runtime,
    SAVE_CONFIG: unavailable,
    PICK_LOCAL_PATH: unavailable,
    PROBE_DOCTOR: unavailable,
    INSTALL_LOCAL: unavailable,
    CANCEL_LOCAL_INSTALL: unavailable,
    POST_PROCESS: unavailable,
    PREPARE_DRIVE_REPO: unavailable,
    START_RUNTIME: unavailable,
    STOP_RUNTIME: unavailable,
    FREE_VRAM: unavailable,
    CONTINUE_DRIVE_AUTH: unavailable,
    JOB_STATUS: unavailable,
    CANCEL_JOB: unavailable,
    RETRY_JOB: unavailable,
    DELETE_JOB: unavailable,
    LIST_JOBS: async () => [portfolioJob],
    ENQUEUE_JOB: enqueue,
    onStateChanged: () => () => undefined,
    onJobsChanged: () => () => undefined,
  };

  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<TelaStudioPage api={api} project={project} />));

    // Verify Portfolio-submitted job auto-synced into right-side prompt & references
    const textarea = node.querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea?.value).toBe('<Picture 1> 握着 <Picture 2> 站在暴雨屋檐下');
    expect(node.querySelector('.tela-reference-grid')?.textContent).toContain('沈默');
    expect(node.querySelector('.tela-reference-grid')?.textContent).toContain('断刃');

    // Open placeholder modal, switch to 道具库 category, pick 完好 state of 青铜剑
    const addBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-ref-add-placeholder"]');
    expect(addBtn).not.toBeNull();
    await act(async () => addBtn?.click());

    const propTab = node.querySelector<HTMLButtonElement>('[data-testid="tela-ref-cat-PROP"]');
    expect(propTab).not.toBeNull();
    await act(async () => propTab?.click());

    // Only 1 grouped entity card for 青铜剑 (not 沈默), with 2 states
    expect(node.querySelector('[data-testid="tela-ref-option-char-hero"]')).toBeNull();
    const swordCard = node.querySelector<HTMLButtonElement>('[data-testid="tela-ref-option-prop-good"]');
    expect(swordCard).not.toBeNull();
    await act(async () => swordCard?.click());

    const brokenStateBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-ref-state-prop-broken"]');
    expect(brokenStateBtn).not.toBeNull();
    await act(async () => brokenStateBtn?.click());

    const confirmBtn = node.querySelector<HTMLButtonElement>('[data-testid="tela-ref-picker-confirm-btn"]');
    await act(async () => confirmBtn?.click());

    const submitBtn = [...node.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('一键冷启动并生成视频'),
    );
    await act(async () => submitBtn?.click());

    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'r2v',
        referenceAssets: expect.arrayContaining([
          expect.objectContaining({
            assetId: 'prop-broken',
            assetVersionId: 'pb-v1',
            label: '青铜剑（断刃）',
          }),
        ]),
      }),
    );
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

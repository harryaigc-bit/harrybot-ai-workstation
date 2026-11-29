/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PortfolioVideo } from './portfolio-video';
import { addSceneVideoClip } from './portfolio-video-clips';
import { enqueueSceneVideoTasks, loadSceneVideoTasks } from './portfolio-video-tasks';
import { PortfolioDirectorReference } from './portfolio-director-reference';
import { portfolioUiFixture } from './portfolio-test-fixture';
import { settle } from '../testing/dom-helpers';

let root: ReturnType<typeof createRoot> | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

function buildMultiSegmentFixture() {
  const f = portfolioUiFixture();
  const baseSeg = f.state.production!.state.segments[0]!;
  const seg2 = {
    ...baseSeg,
    id: 'seg-2',
    order: 1,
    durationSeconds: 12,
    adoptedPromptBindingId: 'bind-2',
    startNodeId: baseSeg.endNodeId,
    endNodeId: 'node-3',
  };
  const seg3 = {
    ...baseSeg,
    id: 'seg-3',
    order: 2,
    durationSeconds: 8,
    adoptedPromptBindingId: undefined,
    startNodeId: 'node-3',
    endNodeId: 'node-4',
  };
  f.state.production!.state.segments = [{ ...baseSeg, durationSeconds: 10 }, seg2, seg3];
  return f;
}

describe('PortfolioVideo studio, task queue, and director reference', () => {
  it('removes the old model/scope dropdowns and supports single + multi-segment merge video task queuing', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const f = buildMultiSegmentFixture();
    const projectId = f.state.project!.projectId;
    const divisionId = f.state.navigation!.actOrEpisodeId!;

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(<PortfolioVideo state={f.state} store={f.store} sceneMode />),
    );
    await settle();

    // Removed dropdowns must not exist
    expect(document.querySelector('[aria-label="生成目标配置"]')).toBeNull();
    expect(document.querySelector('[aria-label="视频生成范围"]')).toBeNull();

    // Open Generate Video modal and pick 部分段合并 (seg 1..3)
    const genBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-video-generate-btn"]',
    );
    expect(genBtn).not.toBeNull();
    await act(async () => genBtn!.click());
    await settle();

    expect(document.querySelector('[data-od-id="pf-video-generate-modal"]')).not.toBeNull();
    const rangeBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-gen-scope-range"]');
    await act(async () => rangeBtn!.click());
    await settle();

    const rangeTiles = document.querySelectorAll<HTMLButtonElement>(
      '[data-od-id="pf-gen-range-segments"] .seg-tile',
    );
    await act(async () => rangeTiles[0]?.click());
    await settle();
    await act(async () => rangeTiles[2]?.click());
    await settle();

    const summary = document.querySelector('[data-od-id="pf-gen-readiness-summary"]');
    expect(summary?.textContent).toContain('共 3 段 · 合计 30s');

    const enqueueBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-video-gen-enqueue"]',
    );
    await act(async () => enqueueBtn!.click());
    await settle();

    expect(document.querySelector('[data-od-id="pf-video-pending-list"]')?.textContent).toContain(
      '第1–3段合并视频',
    );
    expect(document.querySelector('[data-od-id="pf-video-tab-pending"]')?.textContent).toContain(
      '待生成 · 1',
    );
    expect(loadSceneVideoTasks(projectId, divisionId)).toHaveLength(1);
  });

  it('supports batch custom tasks, pending reordering/removal, and listing imported clips under 已生成', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const f = buildMultiSegmentFixture();
    const projectId = f.state.project!.projectId;
    const divisionId = f.state.navigation!.actOrEpisodeId!;
    const segs = f.state.production!.state.segments;

    addSceneVideoClip(projectId, divisionId, {
      id: 'clip-1',
      scope: 'RANGE',
      segmentIds: [segs[0]!.id, segs[1]!.id],
      label: '第1–2段实拍粗剪',
      assetId: 'asset-vid-1',
      assetVersionId: 'ver-1',
      mimeType: 'video/mp4',
      source: 'IMPORTED',
      createdAt: '2026-11-25T05:30:00Z',
    });

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(<PortfolioVideo state={f.state} store={f.store} sceneMode />),
    );
    await settle();

    // Open Custom Task modal
    const customBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-video-custom-task-btn"]',
    );
    await act(async () => customBtn!.click());
    await settle();

    expect(document.querySelector('[data-od-id="pf-video-custom-modal"]')).not.toBeNull();
    // Add custom merge task
    const addMergeBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-custom-add-range"]',
    );
    await act(async () => addMergeBtn!.click());
    await settle();
    expect(document.querySelector('[data-od-id="pf-custom-merge-list"]')?.textContent).toContain(
      '合并视频',
    );

    // Enqueue (1 unready single seg-3 + 1 merge task = 2 tasks; let's select all first to check multi)
    const selectAllBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-custom-select-all"]',
    );
    await act(async () => selectAllBtn!.click());
    await settle();

    const confirmCustom = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-video-custom-enqueue"]',
    );
    await act(async () => confirmCustom!.click());
    await settle();

    const pendingItems = document.querySelectorAll('[data-od-id^="pf-vtask-"]');
    expect(pendingItems.length).toBeGreaterThanOrEqual(4);

    // Clicking start shows non-blocking endpoint pending config banner
    const startBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-video-queue-start"]',
    );
    await act(async () => startBtn!.click());
    await settle();
    expect(
      document.querySelector('[data-od-id="pf-video-endpoint-banner"]')?.textContent,
    ).toContain('视频生成入口尚未配置');

    // Switch to 已生成 tab & preview imported clip
    const doneTab = document.querySelector<HTMLButtonElement>('[data-od-id="pf-video-tab-done"]');
    await act(async () => doneTab!.click());
    await settle();
    expect(document.querySelector('[data-od-id="pf-video-done-list"]')?.textContent).toContain(
      '第1–2段实拍粗剪',
    );
  });

  it('renders plain-language full-content EmotionCurveChart and 8-dimension cards with subject switcher', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const f = portfolioUiFixture();
    const seg = f.state.production!.state.segments[0]!;
    const richIR = {
      legacy: {
        subjects: [
          { id: 's1', identity: { name: '林见月' } },
          { id: 's2', identity: { name: '陈默' } },
        ],
        emotionArcs: [
          {
            subjectId: 's1',
            stages: [
              { timeStart: 0, timeEnd: 4, emotion: '极度克制而隐忍的试探', intensity: 3 },
              { timeStart: 4, timeEnd: 10, emotion: '彻底崩溃爆发对峙', intensity: 9 },
            ],
          },
          {
            subjectId: 's2',
            stages: [
              { timeStart: 0, timeEnd: 5, emotion: '冷漠审视', intensity: 6 },
              { timeStart: 5, timeEnd: 10, emotion: '轻微动摇', intensity: 4 },
            ],
          },
        ],
        globalDirection: {
          narrativePriority: { objective: '争夺门钥匙决定去留', conflict: '信任彻底破裂' },
          cinematographyIntent: { shotSizes: ['中近景'], cameraMovements: ['缓慢推进'] },
        },
      },
    };
    f.state.segmentView!.prompt.bindings = [
      {
        binding: {
          id: 'b-1',
          projectId: seg.projectId,
          workId: seg.workId,
          actOrEpisodeId: seg.actOrEpisodeId,
          segmentId: seg.id,
          promptVersionId: 'pv-1',
          state: 'ADOPTED',
          updatedAt: '',
        },
        adopted: true,
        stale: false,
        sourceGap: false,
        version: {
          id: 'pv-1',
          version: 1,
          modelId: 'director',
          prompt: '测试提示词',
          stale: false,
          sourceDirectorIR: richIR,
          legacyVersion: { creation: { userEdited: false } },
        },
      } as unknown as NonNullable<typeof f.state.segmentView>['prompt']['bindings'][number],
    ];

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(
        <PortfolioDirectorReference
          state={f.state}
          segmentId={seg.id}
          segmentLabel="第1段 · 10s"
        />,
      ),
    );
    await settle();

    // Multi-character switcher defaults to 1st character, shows plain trend + full stage text
    expect(document.querySelector('[data-od-id="pf-arc-subject-bar"]')).not.toBeNull();
    expect(host.textContent).toContain('逐步升温');
    expect(host.textContent).toContain('极度克制而隐忍的试探');
    expect(host.textContent).toContain('彻底崩溃爆发对峙');

    // Switch to 八维公式 and check plain-language subtitles & omitted collapsed line
    const dimsBtn = document.querySelector<HTMLButtonElement>(
      '[data-od-id="pf-director-ref-dims"]',
    );
    await act(async () => dimsBtn!.click());
    await settle();

    expect(host.textContent).toContain('讲什么');
    expect(host.textContent).toContain('怎么拍');
    expect(host.textContent).toContain('争夺门钥匙决定去留');
    expect(document.querySelector('[data-od-id="dir-dims-omitted"]')?.textContent).toContain(
      '未单独设定',
    );
  });

  it('places subject switcher in header and marks single-curve mode in wide PortfolioDirectorReference', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const f = portfolioUiFixture();
    const seg = f.state.production!.state.segments[0]!;
    const richIR = {
      legacy: {
        subjects: [
          { id: 's1', identity: { name: '林见月' } },
          { id: 's2', identity: { name: '陈默' } },
        ],
        emotionArcs: [
          {
            subjectId: 's1',
            stages: [{ timeStart: 0, timeEnd: 5, emotion: '紧张试探', intensity: 4 }],
          },
          {
            subjectId: 's2',
            stages: [{ timeStart: 0, timeEnd: 5, emotion: '冷漠克制', intensity: 6 }],
          },
        ],
      },
    };
    f.state.segmentView!.prompt.bindings = [
      {
        binding: {
          id: 'b-1',
          projectId: seg.projectId,
          workId: seg.workId,
          actOrEpisodeId: seg.actOrEpisodeId,
          segmentId: seg.id,
          promptVersionId: 'pv-1',
          state: 'ADOPTED',
          updatedAt: '',
        },
        adopted: true,
        stale: false,
        sourceGap: false,
        version: {
          id: 'pv-1',
          version: 1,
          modelId: 'director',
          prompt: '测试提示词',
          stale: false,
          sourceDirectorIR: richIR,
          legacyVersion: { creation: { userEdited: false } },
        },
      } as unknown as NonNullable<typeof f.state.segmentView>['prompt']['bindings'][number],
    ];

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(
        <PortfolioDirectorReference
          state={f.state}
          segmentId={seg.id}
          segmentLabel="第1段 · 10s"
          wide
        />,
      ),
    );
    await settle();

    const refEl = host.querySelector('[data-od-id="pf-director-reference"]');
    expect(refEl?.classList.contains('is-wide')).toBe(true);
    expect(
      host.querySelector('.pf-director-ref-head [data-od-id="pf-arc-subject-bar"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('.pf-director-ref-body [data-od-id="pf-arc-subject-bar"]'),
    ).toBeNull();
    expect(host.querySelector('.pf-arc-list')?.classList.contains('is-single')).toBe(true);
    expect(host.querySelector('.arc-card-body')).not.toBeNull();

    const allTab = [
      ...host.querySelectorAll<HTMLButtonElement>('[data-od-id="pf-arc-subject-bar"] button'),
    ].find((btn) => btn.textContent?.includes('全部'));
    expect(allTab).toBeDefined();
    await act(async () => allTab!.click());
    await settle();

    expect(host.querySelector('.pf-arc-list')?.classList.contains('is-single')).toBe(false);
    expect(host.querySelectorAll('.arc-card')).toHaveLength(2);
  });

  it('executes a pending video task through connected ComfyUI and records generated clip in done list', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const f = buildMultiSegmentFixture();
    const projectId = f.state.project!.projectId;
    const divisionId = f.state.navigation!.actOrEpisodeId!;
    const seg1 = f.state.production!.state.segments[0]!;
    seg1.linkedAssetIds = ['ref-1'];
    seg1.adoptedPromptBindingId = 'adopted-live-1';
    seg1.plannedCharacters = ['船夫'];
    f.state.production!.state.characterBindings[0]!.selectedAssetIds = ['ref-1'];
    const leftPrompt = [
      '===== 提示词组 1 =====',
      '详细描述:\n[Shot 1] At 00:00.000, 晨雾海港渡轮靠岸的电影感镜头。',
      '整体声景:\n木舷拍水声。',
      '非叙事配乐:\n无配乐。',
    ].join('\n\n');
    const savedPrompt = leftPrompt.replace(
      '详细描述:\n',
      '详细描述:\n[reference generation] 参考关系：<Picture 1>：外观/服装，支持 站务员\n\n',
    );

    f.state.production!.state.promptBindings = [
      {
        id: seg1.adoptedPromptBindingId!,
        projectId,
        workId: seg1.workId,
        actOrEpisodeId: divisionId,
        segmentId: seg1.id,
        promptVersionId: 'pv-live-1',
        state: 'ADOPTED',
        updatedAt: '2026-11-25T00:00:00Z',
      } as unknown as NonNullable<typeof f.state.production>['state']['promptBindings'][number],
    ];
    f.state.sources = {
      ...f.state.sources!,
      assets: [
        {
          id: 'ref-1',
          label: '渡轮参考图',
          type: 'IMAGE',
          mimeType: 'image/png',
          versionIds: ['ref-ver-1'],
          versionId: 'ref-ver-1',
        },
      ],
      promptHistory: {
        core: {
          versions: [
            {
              id: 'pv-live-1',
              version: 1,
              modelId: 'minimax-h3',
              prompt: savedPrompt,
              stale: false,
            },
          ],
        },
      } as unknown as NonNullable<typeof f.state.sources>['promptHistory'],
    };

    enqueueSceneVideoTasks(projectId, divisionId, [
      {
        scope: 'SEGMENT',
        segmentIds: [seg1.id],
        label: '第1段云端直出',
        durationSeconds: 3,
        promptReadyCount: 1,
        totalSegmentCount: 1,
        hasStartFrame: false,
        hasEndFrame: false,
      },
    ]);

    const generateVideo = vi.fn(async () => ({
      jobId: 'job-e2e-1',
      status: 'EXECUTING' as const,
      stageLabel: '正在云端 GPU 生成视频…',
      promptId: 'prompt-e2e-1',
      errorMessage: null,
      result: null,
    }));
    const videoStatus = vi.fn(async () => ({
      jobId: 'job-e2e-1',
      status: 'SUCCEEDED' as const,
      stageLabel: '视频生成完成，已保存并加入成片列表',
      promptId: 'prompt-e2e-1',
      errorMessage: null,
      result: {
        assetId: 'asset-gen-1',
        assetVersionId: 'ver-gen-1',
        mimeType: 'video/mp4',
        fileName: 'hairuibo_gen_00001_.mp4',
        sizeBytes: 1_491_860,
      },
    }));

    vi.stubGlobal('hairuiboAPI', {
      comfyui: {
        COLAB: vi.fn(async () => ({
          tunnel: { active: true },
          config: { videoModelPreset: 'minimax_h3_reference_hd' },
        })),
        STATE: vi.fn(async () => ({
          status: 'CONNECTED',
          endpoint: 'http://127.0.0.1:18188',
          revision: 1,
          frontendReady: true,
          frontendVersion: '1.59.10',
          source: 'SESSION',
          message: null,
        })),
        CONNECT: vi.fn(),
        RECONNECT: vi.fn(),
        LAYOUT: vi.fn(),
        GENERATE_VIDEO: generateVideo,
        VIDEO_STATUS: videoStatus,
        CANCEL_VIDEO: vi.fn(),
        onStateChanged: () => () => undefined,
      },
    });

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(<PortfolioVideo state={f.state} store={f.store} sceneMode />),
    );
    await settle();

    const rtBar = document.querySelector('[data-od-id="pf-video-runtime-bar"]');
    expect(rtBar?.textContent).toContain('已连接云端 ComfyUI');
    expect(rtBar?.classList.contains('is-connected') || rtBar?.classList.contains('on')).toBe(true);

    const generate = host.querySelector<HTMLButtonElement>('[data-od-id="pf-video-generate-btn"]');
    await act(async () => generate!.click());
    const range = host.querySelector<HTMLButtonElement>('[data-od-id="pf-gen-scope-range"]');
    await act(async () => range!.click());
    expect(host.querySelector('[data-od-id="pf-video-request-preview"]')?.textContent)
      .toContain('第 3 段缺已采用的提示词');
    expect(host.querySelector<HTMLButtonElement>('[data-od-id="pf-video-gen-enqueue"]')?.disabled).toBe(true);
    await act(async () => {
      const cancel = [...host.querySelectorAll<HTMLButtonElement>('.dialog .foot button')]
        .find((button) => button.textContent === '取消');
      cancel!.click();
    });

    const itemStart = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-od-id^="pf-vtask-"] button'),
    ].find((btn) => btn.textContent?.trim() === '开始');
    expect(itemStart).toBeDefined();
    await act(async () => itemStart!.click());
    const preview = host.querySelector('[data-od-id="pf-video-request-preview"]');
    expect(preview?.textContent).toContain('云端超分后入库');
    expect(preview?.textContent).toContain('渡轮参考图');
    expect(preview?.querySelector('pre')?.textContent).toBe(leftPrompt);
    expect(generateVideo).not.toHaveBeenCalled();
    const confirm = host.querySelector<HTMLButtonElement>('[data-od-id="pf-video-confirm-queue"]');
    expect(confirm?.disabled).toBe(false);
    await act(async () => confirm!.click());
    await vi.waitFor(
      () => {
        expect(videoStatus).toHaveBeenCalled();
        expect(loadSceneVideoTasks(projectId, divisionId)[0]?.status).toBe('done');
      },
      { timeout: 3500 },
    );

    expect(generateVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId,
        label: '第1段云端直出',
        prompt: leftPrompt,
        referenceAssets: [{ assetId: 'ref-1', assetVersionId: 'ref-ver-1', label: '渡轮参考图' }],

      }),
    );

    const doneTab = document.querySelector<HTMLButtonElement>('[data-od-id="pf-video-tab-done"]');
    await act(async () => doneTab!.click());
    await settle();
    expect(document.querySelector('[data-od-id="pf-video-done-list"]')?.textContent).toContain(
      '第1段云端直出',
    );
  });
});

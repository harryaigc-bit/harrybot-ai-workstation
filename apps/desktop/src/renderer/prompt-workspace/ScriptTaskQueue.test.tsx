/** @vitest-environment jsdom */
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PortfolioLoadView, PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { byText, press, selectOption, settle } from '../testing/dom-helpers';
import { DEFAULT_PROMPT_SEGMENTATION_PREFS } from '../settings/settings-preferences';
import {
  consumePortfolioTargetHandoff,
  emitPortfolioPromptImported,
} from './prompt-handoff';
import {
  buildDraftForScriptTask,
  clearPendingScriptTasks,
  enqueueScriptTasks,
  moveScriptTask,
  moveScriptTaskToTop,
  parseScriptTransferProgress,
  readStoredScriptTasks,
  summarizeScenePortfolioStatus,
  writeStoredScriptTasks,
  type ScriptConversionTask,
  type ScriptTaskDraftInput,
} from './script-task-queue';
import { setupPrompt } from './testing/prompt-harness';

const rig = setupPrompt();
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;

function sampleDraftInput(
  sceneHeadingBlockId: string,
  sceneTitle: string,
  overrides: Partial<ScriptTaskDraftInput> = {},
): ScriptTaskDraftInput {
  return {
    storyId: 'st-1',
    scriptId: 'doc-1',
    scriptTitle: '第一稿',
    sceneHeadingBlockId,
    sceneTitle,
    estimatedSeconds: 30,
    policy: 'smart',
    direction: '',
    ...overrides,
  };
}

function makeBaseDraft(): PromptWorkspaceDraft {
  return {
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    selection: {
      storyId: 'st-1',
      characters: [],
      assets: [],
    },
    input: {
      kind: 'NATURAL_LANGUAGE',
      text: 'legacy text',
    },
    controls: {
      autoImportPortfolio: false,
      smartSegmentation: true,
    },
    assetSelections: [],
    materialPlacements: [],
  };
}

function createPortfolioFixture(): PortfolioLoadView {
  const workId = 'st-1';
  const act1Id = 'act-1';
  const scene1Id = 'sc-1';
  const scene2Id = 'sc-2';
  const scene3Id = 'sc-3';
  return {
    production: {
      id: 'prod-1',
      projectId: 'p-1',
      revision: 4,
      createdAt: '',
      updatedAt: '',
      state: {
        schemaVersion: 'hairuibo-portfolio-production/1',
        projectId: 'p-1',
        works: [{ id: workId, projectId: 'p-1', kind: 'MOVIE' }],
        divisions: [
          { id: act1Id, projectId: 'p-1', workId, kind: 'ACT' },
          { id: scene1Id, projectId: 'p-1', workId, kind: 'SCENE', parentActId: act1Id },
          { id: scene2Id, projectId: 'p-1', workId, kind: 'SCENE', parentActId: act1Id },
          { id: scene3Id, projectId: 'p-1', workId, kind: 'SCENE', parentActId: act1Id },
        ],
        timelines: [],
        nodes: [],
        segments: [
          {
            id: 'seg-1-1',
            projectId: 'p-1',
            workId,
            actOrEpisodeId: scene1Id,
            timelineId: 'tl-1',
            startNodeId: 'n1',
            endNodeId: 'n2',
            order: 0,
            durationSeconds: 15,
            sourceRevision: 1,
            state: 'ACTIVE',
            adoptedPromptBindingId: 'pb-1',
          },
          {
            id: 'seg-1-2',
            projectId: 'p-1',
            workId,
            actOrEpisodeId: scene1Id,
            timelineId: 'tl-1',
            startNodeId: 'n2',
            endNodeId: 'n3',
            order: 1,
            durationSeconds: 15,
            sourceRevision: 1,
            state: 'ACTIVE',
            adoptedPromptBindingId: 'pb-2',
          },
          {
            id: 'seg-2-1',
            projectId: 'p-1',
            workId,
            actOrEpisodeId: scene2Id,
            timelineId: 'tl-2',
            startNodeId: 'n4',
            endNodeId: 'n5',
            order: 0,
            durationSeconds: 12,
            sourceRevision: 1,
            state: 'ACTIVE',
            adoptedPromptBindingId: 'pb-3',
          },
          {
            id: 'seg-2-2',
            projectId: 'p-1',
            workId,
            actOrEpisodeId: scene2Id,
            timelineId: 'tl-2',
            startNodeId: 'n5',
            endNodeId: 'n6',
            order: 1,
            durationSeconds: 13,
            sourceRevision: 1,
            state: 'ACTIVE',
          },
          {
            id: 'seg-3-1',
            projectId: 'p-1',
            workId,
            actOrEpisodeId: scene3Id,
            timelineId: 'tl-3',
            startNodeId: 'n7',
            endNodeId: 'n8',
            order: 0,
            durationSeconds: 20,
            sourceRevision: 1,
            state: 'ACTIVE',
          },
        ],
        promptBindings: [],
        characterBindings: [],
        shots: [],
        shotPromptBindings: [],
        generationSegments: [],
        packageBindings: [],
        results: [],
      },
    },
    sources: {
      works: [{ id: workId, title: '长街灯火', sourceGap: false }],
      divisions: [
        { id: act1Id, workId, title: '第一幕', sourceGap: false },
        { id: scene1Id, workId, title: '第1场 港口夜雨', sourceGap: false },
        { id: scene2Id, workId, title: '第2场 渡轮站', sourceGap: false },
        { id: scene3Id, workId, title: '第3场 老巷灯笼', sourceGap: false },
      ],
      characters: [],
      assets: [],
    },
  } as unknown as PortfolioLoadView;
}

describe('script-task-queue pure helpers', () => {
  it('deduplicates active pending/running tasks while preserving done history', () => {
    const first = enqueueScriptTasks([], [
      sampleDraftInput('hd-1', '第1场'),
      sampleDraftInput('hd-1', '第1场'),
      sampleDraftInput('hd-2', '第2场'),
    ]);
    expect(first.addedCount).toBe(2);
    expect(first.skippedCount).toBe(1);
    expect(first.tasks.map((t) => t.sceneHeadingBlockId)).toEqual(['hd-1', 'hd-2']);

    const withDone: ScriptConversionTask[] = first.tasks.map((t) =>
      t.sceneHeadingBlockId === 'hd-1' ? { ...t, status: 'done' } : t,
    );
    const second = enqueueScriptTasks(withDone, [
      sampleDraftInput('hd-1', '第1场'),
      sampleDraftInput('hd-2', '第2场'),
    ]);
    expect(second.addedCount).toBe(1);
    expect(second.skippedCount).toBe(1);
    expect(second.tasks).toHaveLength(3);
  });

  it('reorders pending tasks (up/down/top) and clears non-done/non-running items cleanly', () => {
    const mk = (id: string, status: ScriptConversionTask['status']): ScriptConversionTask => ({
      ...sampleDraftInput(id, id),
      id,
      status,
      createdAt: '2026-01-01',
    });
    const list = [mk('id-0', 'running'), mk('id-1', 'pending'), mk('id-2', 'pending'), mk('id-3', 'pending')];

    expect(moveScriptTask(list, 'id-1', 'up').map((t) => t.id)).toEqual(['id-0', 'id-1', 'id-2', 'id-3']);
    expect(moveScriptTask(list, 'id-2', 'up').map((t) => t.id)).toEqual(['id-0', 'id-2', 'id-1', 'id-3']);
    expect(moveScriptTaskToTop(list, 'id-3').map((t) => t.id)).toEqual(['id-0', 'id-3', 'id-1', 'id-2']);

    const mixed = [mk('r', 'running'), mk('p', 'pending'), mk('f', 'failed'), mk('d', 'done')];
    expect(clearPendingScriptTasks(mixed).map((t) => t.id)).toEqual(['r', 'd']);
  });

  it('parses monotonic transfer progress percentages and batch import status from call log lines', () => {
    expect(parseScriptTransferProgress([]).percent).toBe(5);

    const mid = parseScriptTransferProgress([
      { at: '2026-01-01T00:00:00Z', level: 'info', text: '已提交：生成提示词' },
      { at: '2026-01-01T00:00:01Z', level: 'info', text: '开始导演规划：导演引擎会依次调用规划模型' },
      { at: '2026-01-01T00:00:02Z', level: 'info', text: '正在规划第 1/2 批（0s–30s / 共 60s，本批 2 段）' },
      {
        at: '2026-01-01T00:00:05Z',
        level: 'ok',
        text: '第 1/2 批已实时编译并入库作品集（累计 2/4 段）',
      },
    ]);
    expect(mid.percent).toBe(60);
    expect(mid.stageText).toContain('累计 2/4 段');
    expect(mid.importedSegments).toBe(2);
    expect(mid.totalSegments).toBe(4);

    const done = parseScriptTransferProgress([
      { at: '2026-01-01T00:00:09Z', level: 'ok', text: '全部完成：提示词已实时编译并导入作品集' },
    ]);
    expect(done.percent).toBe(100);
    expect(done.stageText).toBe('已完成并导入作品集');
  });

  it('normalizes interrupted running status back to pending on restore from localStorage', () => {
    const stored: ScriptConversionTask[] = [
      {
        ...sampleDraftInput('hd-1', '第1场'),
        id: 'task-run',
        status: 'running',
        createdAt: '2026-01-01',
        startedAt: '2026-01-01T00:01:00Z',
      },
      {
        ...sampleDraftInput('hd-2', '第2场'),
        id: 'task-done',
        status: 'done',
        createdAt: '2026-01-01',
        startedAt: '2026-01-01T00:02:00Z',
        finishedAt: '2026-01-01T00:03:00Z',
        importedToPortfolio: true,
      },
    ];
    writeStoredScriptTasks('p-1', 'st-1', 'MOVIE', stored);
    const restored = readStoredScriptTasks('p-1', 'st-1', 'MOVIE');
    expect(restored[0]?.status).toBe('pending');
    expect(restored[0]?.startedAt).toBeUndefined();
    expect(restored[1]?.status).toBe('done');
    expect(restored[1]?.importedToPortfolio).toBe(true);
  });

  it('builds SCRIPT drafts with auto-import enabled and policy-specific controls', () => {
    const portfolio = createPortfolioFixture();
    const base = makeBaseDraft();
    const opts = {
      platform: 'MOVIE' as const,
      models: null,
      sources: null,
      portfolio,
      segPrefs: DEFAULT_PROMPT_SEGMENTATION_PREFS,
    };

    const partialTask: ScriptConversionTask = {
      ...sampleDraftInput('hd-2', '第2场', {
        sceneId: 'sc-2',
        portfolioUnit: { id: 'sc-2', kind: 'SCENE' },
        policy: 'smart',
      }),
      id: 't-partial',
      status: 'pending',
      createdAt: '2026-01-01',
    };
    const partialDraft = buildDraftForScriptTask(base, partialTask, opts);
    expect(partialDraft.controls.autoImportPortfolio).toBeUndefined();
    expect(partialDraft.controls.smartSegmentation).toBeUndefined();
    expect(partialDraft.controls.resumeFromBreakpoint).toBe(true);

    const emptyTask: ScriptConversionTask = {
      ...sampleDraftInput('hd-3', '第3场', {
        sceneId: 'sc-3',
        portfolioUnit: { id: 'sc-3', kind: 'SCENE' },
        policy: 'smart',
      }),
      id: 't-empty',
      status: 'pending',
      createdAt: '2026-01-01',
    };
    const emptyDraft = buildDraftForScriptTask(base, emptyTask, opts);
    expect(emptyDraft.controls.overwriteExistingSegments).toBe(true);
    expect(emptyDraft.controls.resumeFromBreakpoint).toBeUndefined();

    const singleSegTask: ScriptConversionTask = {
      ...sampleDraftInput('hd-2', '第2场', {
        sceneId: 'sc-2',
        portfolioUnit: { id: 'sc-2', kind: 'SCENE' },
        portfolioSegmentId: 'seg-2-2',
        portfolioSegmentOrder: 2,
        portfolioSegmentSeconds: 13,
        policy: 'reuse',
      }),
      id: 't-seg',
      status: 'pending',
      createdAt: '2026-01-01',
    };
    const singleSegDraft = buildDraftForScriptTask(base, singleSegTask, opts);
    expect(singleSegDraft.controls.targetDuration).toBe(13);
    expect(singleSegDraft.input.kind === 'SCRIPT' && singleSegDraft.input.portfolioSegmentId).toBe(
      'seg-2-2',
    );

    const rangeTask: ScriptConversionTask = {
      ...sampleDraftInput('hd-1', '第1场', {
        sceneId: 'sc-1',
        portfolioUnit: { id: 'sc-1', kind: 'SCENE' },
        portfolioSegmentIds: ['seg-1-1', 'seg-1-2'],
        portfolioSegmentStartOrder: 1,
        portfolioSegmentEndOrder: 2,
        portfolioSegmentSeconds: 30,
        policy: 'reuse',
      }),
      id: 't-range',
      status: 'pending',
      createdAt: '2026-01-01',
    };
    const rangeDraft = buildDraftForScriptTask(base, rangeTask, opts);
    expect(rangeDraft.controls.targetDuration).toBe(30);
    expect(rangeDraft.controls.resumeFromBreakpoint).toBeUndefined();
    expect(rangeDraft.input.kind === 'SCRIPT' && rangeDraft.input.portfolioSegmentIds).toEqual([
      'seg-1-1',
      'seg-1-2',
    ]);
    expect(rangeDraft.input.kind === 'SCRIPT' && rangeDraft.input.portfolioSegmentId).toBeUndefined();
  });

  it('distinguishes hasVideo, hasPrompt, and planned-only unprompted segments in summarizeScenePortfolioStatus', () => {
    const basePortfolio = createPortfolioFixture();
    const state = basePortfolio.production!.state;
    // sc-1 has seg-1-1 (pb-1 + video result), seg-1-2 (pb-2, no video), and add seg-1-3 (no prompt, only plannedCharacters).
    state.segments.push({
      id: 'seg-1-3',
      projectId: 'p-1',
      workId: 'st-1',
      actOrEpisodeId: 'sc-1',
      timelineId: 'tl-1',
      startNodeId: 'n3',
      endNodeId: 'n4',
      order: 2,
      durationSeconds: 10,
      sourceRevision: 1,
      state: 'ACTIVE',
      plannedCharacters: ['周建国'],
    });
    state.results.push({
      resultId: 'res-vid-1',
      projectId: 'p-1',
      workId: 'st-1',
      actOrEpisodeId: 'sc-1',
      segmentId: 'seg-1-1',
      shotId: 'sh-1',
      generationSegmentId: 'gs-1',
      executionPackageBindingId: 'epb-1',
      executionPackageId: 'ep-1',
      status: 'SUCCEEDED',
      assetId: 'asset-vid-1',
      durationSeconds: 15,
      createdAt: '',
      provenance: { sourceId: 's', sourceRevision: '1', createdAt: '', confirmed: true },
    });

    const summary = summarizeScenePortfolioStatus('sc-1', basePortfolio);
    expect(summary.segments).toHaveLength(3);
    expect(summary.segments[0]).toMatchObject({ id: 'seg-1-1', hasVideo: true, hasPrompt: true });
    expect(summary.segments[1]).toMatchObject({ id: 'seg-1-2', hasVideo: false, hasPrompt: true });
    expect(summary.segments[2]).toMatchObject({
      id: 'seg-1-3',
      hasVideo: false,
      hasPrompt: false,
      hasDraftMeta: true,
    });
    expect(summary.filledPrompts).toBe(2);
    expect(summary.missingPrompts).toBe(1);
    expect(summary.canResumeBreakpoint).toBe(true);
  });
});

async function mountFocusedMultiSceneRig(options: {
  portfolio?: PortfolioLoadView;
  onGenerate?: (headingBlockId: string, callIndex: number) => Promise<'ok' | 'fail'>;
} = {}) {
  const portfolio = options.portfolio ?? createPortfolioFixture();
  const doc = {
    id: 'doc-1',
    projectId: 'p-1',
    storyId: 'st-1',
    title: '长街灯火剧本',
    documentType: 'MAIN',
    status: 'ACTIVE',
    version: 1,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
  const blocks = [
    { id: 'hd-1', index: 0, type: 'SCENE_HEADING', text: '第1场 港口夜雨（预计30秒）', sceneId: 'sc-1' },
    { id: 'b-1', index: 1, type: 'ACTION', text: '林知夏站在灯下。' },
    { id: 'hd-2', index: 2, type: 'SCENE_HEADING', text: '第2场 渡轮站（预计25秒）', sceneId: 'sc-2' },
    { id: 'b-2', index: 3, type: 'DIALOGUE', text: '船快到了。' },
    { id: 'hd-3', index: 4, type: 'SCENE_HEADING', text: '第3场 老巷灯笼（预计20秒）', sceneId: 'sc-3' },
    { id: 'b-3', index: 5, type: 'ACTION', text: '灯笼随风晃动。' },
  ];

  const executedHeadings: string[] = [];
  const capturedDrafts: Record<string, unknown>[] = [];

  await rig.mount(
    (fake) => {
      fake.stories.push(
        { id: 'st-1', label: '长街灯火' },
        { id: 'st-2', label: '第二部作品' },
      );

      let seq = 0;
      const baseGenerate = fake.promptWorkspace.GENERATE;
      fake.promptWorkspace.GENERATE = vi.fn(async (req) => {
        seq += 1;
        capturedDrafts.push(req.draft as unknown as Record<string, unknown>);
        const rawInput = req.draft['input'] as
          | { kind?: string; sceneHeadingBlockId?: string }
          | undefined;
        const heading =
          rawInput?.kind === 'SCRIPT' ? (rawInput.sceneHeadingBlockId ?? '') : '';
        executedHeadings.push(heading);
        if (options.onGenerate) {
          const outcome = await options.onGenerate(heading, seq);
          if (outcome === 'fail') {
            throw new Error(`simulated failure on ${heading}`);
          }
        }
        const res = (await baseGenerate(req)) as unknown as Record<string, unknown>;
        return { ...res, portfolioStreamed: true } as never;
      });

      const listScripts = vi.fn(async () => ({ records: [doc] }));
      const getScript = vi.fn(async () => ({
        document: doc,
        references: [],
        blocks,
      }));
      (fake.api as Record<string, unknown>)['__scriptSpies'] = { listScripts, getScript };
      Object.assign(fake.api, {
        listScriptDocuments: listScripts,
        getScriptDocument: getScript,
        portfolio: {
          LOAD: vi.fn(async () => portfolio),
          MUTATE: vi.fn(async () => ({ production: portfolio.production })),
        },
      });
    },
    { planning: true },
  );

  await press(u3().querySelector('#btn-params'));
  await act(async () => document.querySelector<HTMLInputElement>('#focus-on')?.click());
  await settle();
  await press(byText(document, '.dialog .foot button', '完成'));
  await press(u3().querySelector('[data-od-id="prompt-mode-script"]'));
  await settle();

  const spies = (rig.fake.api as Record<string, unknown>)['__scriptSpies'] as {
    listScripts: ReturnType<typeof vi.fn>;
    getScript: ReturnType<typeof vi.fn>;
  };
  return { executedHeadings, capturedDrafts, ...spies };
}

describe('Quark-Drive Transfer Panel and separated Task Planner', () => {
  it('places 制定任务 inside 剧本与场次 header, uses exclusive 2-col + bottom ControlBar layout, and keeps transfer tabs clean', async () => {
    await mountFocusedMultiSceneRig();

    expect(u3().querySelector('#prompt-script-work')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-settings-mode-summary"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="script-inline-refs"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"]')).toBeNull();

    // Exclusive Focus + Script-to-Prompt layout:
    // left top = 剧本与场次, left bottom = 待生成/已生成, right = stretched 剧本预览, bottom = ControlBar.
    const body = u3().querySelector('.u3-body.fill.is-focus-script-layout');
    expect(body).not.toBeNull();
    const grid = body?.querySelector('.top.is-script-mode.is-focus-script-grid');
    expect(grid).not.toBeNull();
    expect(grid?.querySelector('[data-od-id="script-scene-panel"]')).not.toBeNull();
    expect(grid?.querySelector('[data-od-id="script-preview-panel"]')).not.toBeNull();
    const panel = grid?.querySelector('[data-od-id="script-task-queue-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.classList.contains('out')).toBe(false);
    expect(grid?.nextElementSibling).toBe(body?.querySelector('[data-od-id="control-bar"]'));

    // Task planner sits in 剧本与场次 header, NOT inside ControlBar or the transfer header.
    expect(u3().querySelector('[data-od-id="script-scene-panel"] [data-od-id="btn-plan-batch-tasks"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="control-bar"] [data-od-id="btn-plan-batch-tasks"]')).toBeNull();
    expect(panel?.querySelector('[data-od-id="transfer-tab-pending"]')?.textContent).toContain('待生成');
    expect(panel?.querySelector('[data-od-id="transfer-tab-done"]')?.textContent).toContain('已生成');
    expect(panel?.querySelector('[data-od-id="btn-queue-split-work"]')).toBeNull();

    // Switching back to 文字创作 restores default non-exclusive layout, hides 制定任务, and restores OutputPanel.
    await press(u3().querySelector('[data-od-id="prompt-mode-text"]'));
    await settle();
    expect(u3().querySelector('.u3-body.fill.is-focus-script-layout')).toBeNull();
    expect(u3().querySelector('[data-od-id="btn-plan-batch-tasks"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"]')).not.toBeNull();
  });

  it('switches instantly between 文字创作 and 剧本转提示词 using cached script data without flashing loading text', async () => {
    const { listScripts, getScript } = await mountFocusedMultiSceneRig();

    // Select Scene 2 while in 剧本转提示词.
    const sceneSelect = u3().querySelector<HTMLSelectElement>('#prompt-script-scene');
    await selectOption(sceneSelect, 'hd-2');
    await settle();
    expect(u3().querySelector<HTMLElement>('[aria-label="剧本预览"]')?.textContent).toContain(
      '第2场 渡轮站',
    );

    const listCallsAfterLoad = listScripts.mock.calls.length;
    const getCallsAfterLoad = getScript.mock.calls.length;

    // Toggle to 文字创作 and immediately back to 剧本转提示词.
    await press(u3().querySelector('[data-od-id="prompt-mode-text"]'));
    await settle();
    expect(u3().querySelector('[data-od-id="script-preview-panel"]')).toBeNull();

    await press(u3().querySelector('[data-od-id="prompt-mode-script"]'));
    await act(async () => {
      await Promise.resolve();
    });

    // Cached preview & scene selection render synchronously with zero "载入中…" flash or duplicate IPCs.
    const previewPanel = u3().querySelector('[data-od-id="script-preview-panel"]');
    expect(previewPanel?.textContent).not.toContain('载入中');
    expect(u3().querySelector<HTMLElement>('[aria-label="剧本预览"]')?.textContent).toContain(
      '第2场 渡轮站',
    );
    await settle();
    expect(listScripts.mock.calls.length).toBe(listCallsAfterLoad);
    expect(getScript.mock.calls.length).toBe(getCallsAfterLoad);
  });

  it('plans batch tasks via 剧本与场次 -> 制定任务, moves completions into 已生成 with unread badge, and deep-links 查看作品集', async () => {
    const { executedHeadings } = await mountFocusedMultiSceneRig();

    await press(u3().querySelector('[data-od-id="script-scene-panel"] [data-od-id="btn-plan-batch-tasks"]'));
    await settle();

    const dialog = document.querySelector('[data-od-id="script-work-split-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('第一幕');
    expect(dialog?.textContent).toContain('第1场 港口夜雨（预计30秒）');
    const selectAllBtn = dialog?.querySelector<HTMLButtonElement>('[data-od-id="btn-work-split-all"]');
    expect(selectAllBtn?.textContent).toContain('全选（3）');
    expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('false');

    // First click selects all 3 scenes and toggles button to 取消全选.
    await press(selectAllBtn);
    await settle();
    expect(selectAllBtn?.textContent).toBe('取消全选');
    expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('true');

    // Second click deselects all scenes back to 0.
    await press(selectAllBtn);
    await settle();
    expect(selectAllBtn?.textContent).toContain('全选（3）');
    expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(dialog?.querySelector('.work-split-count')?.textContent).toContain('已选 0');

    // Third click re-selects all 3 scenes cleanly before submitting.
    await press(selectAllBtn);
    await settle();
    expect(selectAllBtn?.textContent).toBe('取消全选');
    await press(dialog?.querySelector('[data-od-id="btn-work-split-run"]'));
    await settle(15);

    expect(executedHeadings).toEqual(['hd-1', 'hd-2', 'hd-3']);
    // While viewing 待生成, pending list is now empty and 已生成 shows +3 unread receipt badge.
    expect(u3().querySelector('[data-od-id="transfer-pending-empty"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="transfer-done-unread"]')?.textContent).toBe('+3');

    await press(u3().querySelector('[data-od-id="transfer-tab-done"]'));
    await settle();
    expect(u3().querySelector('[data-od-id="transfer-done-unread"]')).toBeNull();

    const doneItems = [...u3().querySelectorAll('[data-od-id="script-task-item"][data-status="done"]')];
    expect(doneItems).toHaveLength(3);
    expect(doneItems[0]?.textContent).toContain('已导入作品集');

    // Click 查看作品集 on one completed item -> triggers navigate('portfolio') with handoff.
    const jumpBtn = doneItems[0]?.querySelector<HTMLButtonElement>('[data-od-id="btn-open-scene-portfolio"]');
    await press(jumpBtn ?? null);
    expect(rig.navigate).toHaveBeenCalledWith('portfolio', expect.any(String));
    const handoff = consumePortfolioTargetHandoff('p-1');
    expect(handoff?.workId).toBe('st-1');
    expect(handoff?.divisionId).toBeTruthy();
  });

  it('lets user browse scenes and queue 加入待生成 while another scene is actively generating (Quark continuous upload UX)', async () => {
    let releaseFirst: (() => void) | null = null;
    const { executedHeadings } = await mountFocusedMultiSceneRig({
      onGenerate: async (_heading, callIndex) => {
        if (callIndex === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return 'ok';
      },
    });

    // Click 生成整场提示词 on Scene 1 (starts running right away).
    await press(u3().querySelector('#gen'));
    await settle(5);
    expect(executedHeadings).toEqual(['hd-1']);

    // While Scene 1 is still running: scene selector stays unlocked AND #gen turns into 加入待生成!
    const sceneSelect = u3().querySelector<HTMLSelectElement>('#prompt-script-scene');
    expect(sceneSelect?.disabled).toBe(false);
    expect(u3().querySelector('#gen')?.textContent).toContain('加入待生成');
    expect(
      u3().querySelector('[data-od-id="script-task-item"][data-status="running"]')?.textContent,
    ).toContain('第1场');

    // Switch upper preview to Scene 3 and click 加入待生成!
    await selectOption(sceneSelect, 'hd-3');
    await settle(3);
    await press(u3().querySelector('#gen'));
    await settle(3);

    expect(
      u3().querySelectorAll('[data-od-id="script-task-item"][data-status="pending"]'),
    ).toHaveLength(1);

    // Finish Scene 1 -> Scene 3 should automatically start & finish right after!
    await act(async () => releaseFirst?.());
    await settle(15);

    expect(executedHeadings).toEqual(['hd-1', 'hd-3']);
    await press(u3().querySelector('[data-od-id="transfer-tab-done"]'));
    await settle();
    expect(
      u3().querySelectorAll('[data-od-id="script-task-item"][data-status="done"]'),
    ).toHaveLength(2);
  });

  it('supports 置顶 / 上移 reordering before starting the queue', async () => {
    const { executedHeadings } = await mountFocusedMultiSceneRig();

    await press(u3().querySelector('[data-od-id="btn-plan-batch-tasks"]'));
    await settle();
    const dialog = document.querySelector('[data-od-id="script-work-split-dialog"]');
    await press(dialog?.querySelector('[data-od-id="btn-work-split-all"]'));
    await press(dialog?.querySelector('[data-od-id="btn-work-split-enqueue"]'));
    await settle();

    // Move Scene 3 (index 2) to the very top -> order becomes hd-3, hd-1, hd-2.
    const items = [...u3().querySelectorAll('[data-od-id="script-task-item"]')];
    expect(items).toHaveLength(3);
    const pinBtn = items[2]?.querySelector<HTMLButtonElement>('button[aria-label="置顶任务"]');
    await press(pinBtn ?? null);
    await settle();

    await press(u3().querySelector('[data-od-id="btn-queue-start"]'));
    await settle(15);

    expect(executedHeadings).toEqual(['hd-3', 'hd-1', 'hd-2']);
  });

  it('supports pause-after-current and failure retry cleanly across 待生成 and 已生成', async () => {
    let releaseFirst: (() => void) | null = null;
    let failHd3Once = true;
    const { executedHeadings } = await mountFocusedMultiSceneRig({
      onGenerate: async (heading, callIndex) => {
        if (callIndex === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        if (heading === 'hd-3' && failHd3Once) {
          failHd3Once = false;
          return 'fail';
        }
        return 'ok';
      },
    });

    await press(u3().querySelector('[data-od-id="btn-plan-batch-tasks"]'));
    await settle();
    const dialog = document.querySelector('[data-od-id="script-work-split-dialog"]');
    await press(dialog?.querySelector('[data-od-id="btn-work-split-run"]'));
    await settle(5);

    await press(u3().querySelector('[data-od-id="btn-queue-pause"]'));
    await act(async () => releaseFirst?.());
    await settle(10);
    expect(executedHeadings).toEqual(['hd-2']);
    expect(
      u3().querySelectorAll('[data-od-id="script-task-item"][data-status="pending"]'),
    ).toHaveLength(1);

    // Run remaining (hd-3 fails first time), then retry failed.
    await press(u3().querySelector('[data-od-id="btn-queue-start"]'));
    await settle(10);
    expect(
      u3().querySelectorAll('[data-od-id="script-task-item"][data-status="failed"]'),
    ).toHaveLength(1);

    await press(u3().querySelector('[data-od-id="btn-queue-retry-failed"]'));
    await press(u3().querySelector('[data-od-id="btn-queue-start"]'));
    await settle(10);

    expect(executedHeadings).toEqual(['hd-2', 'hd-3', 'hd-3']);
    expect(u3().querySelector('[data-od-id="transfer-pending-empty"]')).not.toBeNull();
  });

  it('records manual Portfolio upload receipts in 已生成 and restores OutputPanel when autoImportPortfolio turns off', async () => {
    await mountFocusedMultiSceneRig();

    // Simulate manual 保存到作品集 completion receipt.
    await act(async () => {
      emitPortfolioPromptImported({
        projectId: 'p-1',
        workId: 'st-1',
        divisionId: 'sc-2',
        divisionTitle: '第2场 渡轮站',
        segmentId: 'seg-2-2',
        segmentCount: 2,
      });
    });
    await settle();

    expect(u3().querySelector('[data-od-id="transfer-done-unread"]')?.textContent).toBe('+1');
    await press(u3().querySelector('[data-od-id="transfer-tab-done"]'));
    await settle();
    const receiptRow = u3().querySelector('[data-od-id="script-task-item"][data-status="done"]');
    expect(receiptRow?.textContent).toContain('第2场 渡轮站');
    expect(receiptRow?.textContent).toContain('已导入作品集');

    // Turning OFF autoImportPortfolio switches back to OutputPanel and hides 制定任务.
    await press(u3().querySelector('#btn-params'));
    const autoImport = document.querySelector<HTMLInputElement>('#focus-auto-import');
    expect(autoImport?.checked).toBe(true);
    await act(async () => autoImport?.click());
    await settle();
    await press(byText(document, '.dialog .foot button', '完成'));
    await settle();

    expect(u3().querySelector('[data-od-id="script-task-queue-panel"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="btn-plan-batch-tasks"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"]')).not.toBeNull();
  });

  it('uses compact 总 tile, distinguishes unprompted planned segments from 已有提示词, and sends portfolioSegmentIds for contiguous range regeneration', async () => {
    const portfolio = createPortfolioFixture();
    // Simulate seg-1-2 having plannedCharacters pre-populated but NO adoptedPromptBindingId (breakpoint unprompted segment).
    const seg2 = portfolio.production!.state.segments.find((s) => s.id === 'seg-1-2')!;
    delete seg2.adoptedPromptBindingId;
    seg2.plannedCharacters = ['周建国'];

    const { capturedDrafts } = await mountFocusedMultiSceneRig({ portfolio });

    const scopeTrigger = u3().querySelector<HTMLElement>('[data-od-id="script-segment-scope-trigger"]')!;
    expect(scopeTrigger).not.toBeNull();
    expect(scopeTrigger.textContent?.trim()).toBe('总（共 2 段）');

    await press(scopeTrigger);
    await settle(2);

    const tilesGrid = document.body.querySelector<HTMLElement>('[data-od-id="script-segment-scope-tiles"]')!;
    expect(tilesGrid).not.toBeNull();
    const tiles = [...tilesGrid.querySelectorAll<HTMLButtonElement>('.seg-tile')];
    expect(tiles.map((t) => t.textContent?.trim())).toEqual(['总', '1', '2']);
    expect(tiles[0]?.classList.contains('is-wide')).toBe(false);

    // Segment 1 has adoptedPromptBindingId -> occupied dot & 已有提示词 title.
    expect(tiles[1]?.querySelector('.seg-tile-dot.is-occupied')).not.toBeNull();
    expect(tiles[1]?.title).toContain('已有提示词');

    // Segment 2 has plannedCharacters ONLY (no adoptedPromptBindingId) -> NO filled dot, 未生成提示词 title (NOT 已有内容!).
    expect(tiles[2]?.querySelector('.seg-tile-dot')).toBeNull();
    expect(tiles[2]?.title).toContain('未生成提示词');
    expect(tiles[2]?.title).not.toContain('已有内容');

    // Click tile 1 then tile 2 to select contiguous range 第 1—2 段（共 2 段）.
    await press(tiles[1]!);
    await settle(1);
    const midTiles = [
      ...document.body.querySelectorAll<HTMLButtonElement>('[data-od-id="script-segment-scope-tiles"] .seg-tile'),
    ];
    await press(midTiles[2]!);
    await settle(1);

    expect(scopeTrigger.textContent?.trim()).toBe('第 1—2 段（共 2 段）');

    // Generate range -> draft.input.portfolioSegmentIds contains ['seg-1-1', 'seg-1-2'].
    await press(u3().querySelector('#gen'));
    await settle(10);

    expect(capturedDrafts).toHaveLength(1);
    expect(capturedDrafts[0]?.['input']).toMatchObject({
      kind: 'SCRIPT',
      portfolioSegmentIds: ['seg-1-1', 'seg-1-2'],
    });
  });

  it('blocks unsegmented script scenes when smartSegmentation is off and offers AI/batch creation and smart-segmentation shortcut', async () => {
    const portfolio = createPortfolioFixture();
    // Remove segments for sc-3 so hd-3 (第3场 老巷灯笼) has 0 segments.
    portfolio.production!.state.segments = portfolio.production!.state.segments.filter(
      (seg) => seg.actOrEpisodeId !== 'sc-3',
    );
    await mountFocusedMultiSceneRig({ portfolio });

    // Select Scene 3 (no timeline segments yet).
    const sceneSelect = u3().querySelector<HTMLSelectElement>('#prompt-script-scene')!;
    await selectOption(sceneSelect, 'hd-3');
    await settle();

    const noTimelineCard = u3().querySelector('[data-od-id="script-no-timeline-card"]');
    expect(noTimelineCard).not.toBeNull();
    expect(noTimelineCard?.textContent).toContain('本场尚未创建作品集');

    const genBtn = u3().querySelector<HTMLButtonElement>('#gen')!;
    expect(genBtn.disabled).toBe(true);

    // Enable smartSegmentation via the inline shortcut button -> generation unblocks.
    await press(u3().querySelector('[data-od-id="script-btn-enable-smart-seg"]'));
    await settle();
    expect(u3().querySelector<HTMLButtonElement>('#gen')?.disabled).toBe(false);

    // Batch create segments (10 x 15s) dispatches align-scene-duration.
    const countInput = u3().querySelector<HTMLInputElement>('input[aria-label="一键创建段数"]')!;
    const secInput = u3().querySelector<HTMLInputElement>('input[aria-label="每段秒数"]')!;
    await act(async () => {
      countInput.value = '10';
      countInput.dispatchEvent(new Event('input', { bubbles: true }));
      secInput.value = '15';
      secInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(u3().querySelector('[data-od-id="script-btn-batch-create"]'));
    await settle();

    const portfolioMutate = (rig.fake.api as unknown as { portfolio: { MUTATE: ReturnType<typeof vi.fn> } })
      .portfolio.MUTATE;
    expect(portfolioMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        command: expect.objectContaining({
          action: 'align-scene-duration',
          actOrEpisodeId: 'sc-3',
          targetDurationSeconds: 150,
          segmentDurations: Array.from({ length: 10 }, () => 15),
        }),
      }),
    );
  });
});

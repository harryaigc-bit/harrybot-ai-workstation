/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { PortfolioProductionView } from './portfolio-production-view';
import { PortfolioPromptPanel } from './portfolio-prompt-panel';
import { portfolioUiFixture } from './portfolio-test-fixture';
import { PortfolioPromptSaveDialog } from './portfolio-prompt-save';
import { withCharacterBehaviors } from '@hairuibo/shared-types';
import { createFakePortfolioApi } from './testing/fake-portfolio-api';
import { settle } from '../testing/dom-helpers';
import { registerPromptQueueBridge } from '../prompt-workspace/prompt-queue-bridge';
import { writeStoredScriptTasks } from '../prompt-workspace/script-task-queue';
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.unstubAllGlobals();
});
it('focus locks the work and offers existing empty slots only', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  f.business.promptBindings = [];
  f.business.characterBindings = [];
  f.business.shots = [];
  f.business.generationSegments = [];
  f.business.packageBindings = [];
  f.business.results = [];
  for (const segment of f.business.segments) delete segment.adoptedPromptBindingId;
  Object.assign(window, { hairuiboAPI: f.api });
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver-current"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        onClose={() => undefined}
      />,
    ),
  );
  await settle();
  expect(document.querySelector('[aria-label="保存目标作品"]')).toBeNull();
  expect(document.querySelector<HTMLSelectElement>('#sv-division')?.value).toBe(f.division.id);
  expect(document.querySelector('#sv-segment option[value="__new__"]')).toBeNull();
  expect(document.querySelector('#sv-segment')).toBeNull();
  expect(document.querySelector('label[for=sv-division]')?.textContent).toBe('场');
  expect(f.portfolio.MUTATE).not.toHaveBeenCalled();
});

it('the portfolio exposes the complete saved prompt instead of a 240-character excerpt', () => {
  const f = portfolioUiFixture();
  const text = '完整提示词'.repeat(90) + '末尾校验';
  f.state.segmentView = {
    prompt: {
      segmentId: 'segment',
      bindings: [
        {
          binding: { id: 'binding', promptVersionId: 'pver_full' },
          adopted: true,
          version: { prompt: text, version: 1, legacyVersion: { creation: { userEdited: false } } },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as NonNullable<typeof f.state.segmentView>;
  const html = renderToStaticMarkup(
    <PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />,
  );
  expect(html).toContain('末尾校验');
  expect(html).toContain('完整提示词');
  expect(html).not.toContain('Version：');
});

it('saves every generated version to an existing slot and navigates without model calls', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  for (const key of [
    'promptBindings',
    'characterBindings',
    'shots',
    'generationSegments',
    'packageBindings',
    'results',
  ] as const)
    f.business[key] = [];
  for (const segment of f.business.segments) delete segment.adoptedPromptBindingId;
  Object.assign(window, { hairuiboAPI: f.api });
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  const onClose = vi.fn();
  f.portfolio.MUTATE.mockImplementation(async () => {
    f.business.promptBindings.push({
      id: 'saved',
      segmentId: f.business.segments[0]!.id,
      promptVersionId: 'pver_one',
    } as (typeof f.business.promptBindings)[number]);
    return { ...(await f.portfolio.LOAD()).production, revision: 5 };
  });
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver_one"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        generatedResult={{
          resultId: 'result',
          versionIds: ['pver_one', 'pver_two'],
          durationSeconds: 1,
        }}
        onClose={onClose}
      />,
    ),
  );
  await settle();
  expect(document.body.textContent).toContain('2 条提示词 → 2 个段');
  const button = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === '保存并查看',
  );
  expect(button?.disabled).toBe(false);
  await act(async () => button?.click());
  await settle();
  expect(f.portfolio.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'fill-prompts',
        resultId: 'result',
        versionIds: ['pver_one', 'pver_two'],
      }),
    }),
  );
  expect(f.portfolio.WORKSPACE_SAVE).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
  expect(window.location.hash).toBe('#portfolio');
});

it('auto-detects and expands character behavior triggers into video-ready prompt on save to portfolio', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  f.business.promptBindings = [];
  f.business.characterBindings = [];
  f.business.shots = [];
  f.business.generationSegments = [];
  f.business.packageBindings = [];
  f.business.results = [];
  for (const segment of f.business.segments) delete segment.adoptedPromptBindingId;

  const meta = withCharacterBehaviors(null, [
    {
      id: 'beh-tf',
      kind: 'SIGNATURE_SEQUENCE',
      name: '炎龙铠甲变身',
      triggers: ['变身'],
      beats: [{ id: 'b1', title: '亮召唤器', action: '右手激活火晶石召唤器，赤红烈焰裹身合体' }],
      videoPrompt: '男子激活胸前炎龙召唤器，赤红烈焰螺旋包覆全身并完成金属重甲合体',
    },
  ]);

  Object.assign(window, {
    hairuiboAPI: {
      ...f.api,
      listCharactersByProject: async () => ({
        characters: [
          {
            id: 'char-hero',
            collectionId: 'col-1',
            name: '李炘南',
            defaultStateId: 'st-hero',
            archiveStatus: 'ACTIVE',
          },
        ],
      }),
      listCharacterStates: async () => ({
        states: [
          {
            id: 'st-hero',
            characterId: 'char-hero',
            name: '默认',
            metadata: meta,
          },
        ],
      }),
    },
  });

  const baseLoaded = await f.portfolio.LOAD();
  const promptHistory = {
    core: {
      versions: [
        {
          id: 'pver_one',
          version: 1,
          prompt: '第3场近景，李炘南面对强敌准备变身。',
          modelId: 'minimax_h3',
          stale: false,
          legacyVersion: { creation: { userEdited: false } },
        },
      ],
      descriptors: [],
    },
    origins: {},
    needsRegeneration: false,
  } as unknown as NonNullable<typeof baseLoaded.sources.promptHistory>;
  f.portfolio.LOAD.mockResolvedValue({
    ...baseLoaded,
    sources: {
      ...baseLoaded.sources,
      promptHistory,
    },
  });

  f.portfolio.MUTATE.mockImplementation((async (...args: unknown[]) => {
    const req = args[0] as { command: { action: string } } | undefined;
    if (req?.command.action === 'fill-prompts') {
      f.business.promptBindings.push({
        id: 'pb-1',
        segmentId: f.business.segments[0]!.id,
        promptVersionId: 'pver_one',
      } as (typeof f.business.promptBindings)[number]);
    }
    return { ...(await f.portfolio.LOAD()).production, revision: 6 };
  }) as unknown as typeof f.portfolio.MUTATE);

  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  const onClose = vi.fn();
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver_one"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        generatedResult={{ resultId: 'result', versionIds: ['pver_one'], durationSeconds: 5 }}
        onClose={onClose}
      />,
    ),
  );
  await settle();
  await settle();

  expect(
    document.querySelector('[data-od-id="prompt-save-behavior-expand"]')?.textContent,
  ).toContain('李炘南 · 炎龙铠甲变身');

  const button = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === '保存并查看',
  );
  await act(async () => button?.click());
  await settle();

  expect(f.portfolio.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'edit-prompt',
        bindingId: 'pb-1',
        text: expect.stringContaining('男子激活胸前炎龙召唤器，赤红烈焰螺旋包覆全身并完成金属重甲合体'),
      }),
    }),
  );
});

it('allows inline editing and one-click character behavior expansion in PortfolioPromptPanel', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = portfolioUiFixture();
  const fake = createFakePortfolioApi();
  f.state.project = { projectId: 'p-1', readOnly: false } as unknown as typeof f.state.project;
  f.state.navigation = {
    workId: 'w-1',
    actOrEpisodeId: 'd-1',
    selectedSegmentId: 'seg-1',
  } as unknown as typeof f.state.navigation;
  f.state.segmentView = {
    prompt: {
      segmentId: 'seg-1',
      bindings: [
        {
          binding: { id: 'pb-edit', promptVersionId: 'pver_full' },
          adopted: true,
          version: {
            prompt: '中景，李炘南大喝一声开始变身。',
            version: 1,
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof f.state.segmentView;

  const meta = withCharacterBehaviors(null, [
    {
      id: 'beh-tf',
      kind: 'SIGNATURE_SEQUENCE',
      name: '炎龙铠甲变身',
      triggers: ['变身'],
      videoPrompt: '火晶石爆发强光，赤红金属甲胄合体成形',
    },
  ]);

  Object.assign(window, {
    hairuiboAPI: {
      ...fake.api,
      listCharactersByProject: async () => ({
        characters: [
          {
            id: 'c1',
            collectionId: 'col-1',
            name: '李炘南',
            defaultStateId: 's1',
            archiveStatus: 'ACTIVE',
          },
        ],
      }),
      listCharacterStates: async () => ({
        states: [{ id: 's1', characterId: 'c1', name: '默认', metadata: meta }],
      }),
    },
  });

  const spy = vi.spyOn(f.store, 'mutate').mockResolvedValue(true);
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () =>
    root?.render(
      <PortfolioPromptPanel state={f.state} store={f.store} onOpenPrompt={() => undefined} />,
    ),
  );
  await settle();

  const autoBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-auto-expand-pb-edit"]');
  expect(autoBtn).not.toBeNull();
  await act(async () => autoBtn?.click());
  await settle();

  expect(spy).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'edit-prompt',
      bindingId: 'pb-edit',
      text: expect.stringContaining('火晶石爆发强光，赤红金属甲胄合体成形'),
    }),
  );
});

it('shows targetSegmentCount when H3 clips map into fewer segments and renders combined H3 copy button for multi-shot segments', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  for (const key of [
    'promptBindings',
    'characterBindings',
    'shots',
    'generationSegments',
    'packageBindings',
    'results',
  ] as const)
    f.business[key] = [];
  for (const segment of f.business.segments) delete segment.adoptedPromptBindingId;
  Object.assign(window, { hairuiboAPI: f.api });
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver_one"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        generatedResult={{
          resultId: 'result',
          versionIds: ['pver_one', 'pver_two', 'pver_three'],
          durationSeconds: 30,
          targetSegmentCount: 2,
        }}
        onClose={() => undefined}
      />,
    ),
  );
  await settle();
  expect(document.body.textContent).toContain('3 条提示词 → 2 个段 · 30 秒');

  const ui = portfolioUiFixture();
  ui.state.segmentView = {
    prompt: {
      segmentId: 'seg-1',
      bindings: [
        {
          binding: { id: 'pb-1', promptVersionId: 'pver_1' },
          adopted: true,
          version: { prompt: '第一镜提示词内容', version: 1, legacyVersion: { creation: { userEdited: false } } },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: { id: 'pb-2', promptVersionId: 'pver_2' },
          adopted: false,
          version: { prompt: '第二镜提示词内容', version: 1, legacyVersion: { creation: { userEdited: false } } },
          configuration: null,
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof ui.state.segmentView;
  const html = renderToStaticMarkup(
    <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
  );
  expect(html).not.toContain('>当前采用<');
  expect(html).not.toContain('本段完整提示词');
  expect(html).not.toContain('重新生成此段');
  expect(html).not.toContain('提示词页打开');
  expect(html).toContain('data-od-id="pf-copy-combined-h3"');
  expect(html).toContain('class="pf-final-wrap"');
});

it('expands all shots of the current batch without treating them as history, and separates true history versions', async () => {
  const uiCurrentOnly = portfolioUiFixture();
  uiCurrentOnly.state.segmentView = {
    prompt: {
      segmentId: 'seg-1',
      bindings: [
        {
          binding: {
            id: 'pb-shot-1',
            promptVersionId: 'pver_v4_1',
            provenance: { sourceId: 'pver_v4_1', sourceRevision: '1', createdAt: '2026-11-23T06:01:30Z', confirmed: true },
          },
          adopted: true,
          version: {
            prompt: '镜头1街道办干事走入老街',
            version: 4,
            shotId: 'segment-1-shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: {
            id: 'pb-shot-2',
            promptVersionId: 'pver_v4_2',
            provenance: { sourceId: 'pver_v4_2', sourceRevision: '1', createdAt: '2026-11-23T06:01:31Z', confirmed: true },
          },
          adopted: false,
          version: {
            prompt: '镜头2红纸拍上黑木门',
            version: 4,
            shotId: 'segment-1-shot-2',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [
      { shot: { shotId: 's-1', label: '镜头1', order: 0, coreShotId: 'segment-1-shot-1' }, promptBinding: { promptBindingId: 'pb-shot-1' } },
      { shot: { shotId: 's-2', label: '镜头2', order: 1, coreShotId: 'segment-1-shot-2' }, promptBinding: { promptBindingId: 'pb-shot-2' } },
    ],
    packages: [],
    results: [],
  } as unknown as typeof uiCurrentOnly.state.segmentView;

  const htmlCurrentOnly = renderToStaticMarkup(
    <PortfolioPromptPanel state={uiCurrentOnly.state} store={uiCurrentOnly.store} onOpenPrompt={() => undefined} />,
  );
  expect(htmlCurrentOnly).toContain('data-od-id="pf-prompt-unified-segment"');
  expect(htmlCurrentOnly).not.toContain('>当前采用<');
  expect(htmlCurrentOnly).not.toContain('本段完整提示词');
  expect(htmlCurrentOnly).not.toContain('编译 #');
  expect(htmlCurrentOnly).not.toContain('已过期');
  expect(htmlCurrentOnly).not.toContain('待重生成');
  expect(htmlCurrentOnly).not.toContain('data-od-id="pf-prompt-history-section"');
  expect(htmlCurrentOnly).toContain('data-od-id="pf-copy-combined-h3"');
  expect(htmlCurrentOnly).toContain('class="pf-copy-square"');
  expect(htmlCurrentOnly).toContain('data-od-id="pf-prompt-shots-breakdown"');
  expect(htmlCurrentOnly.match(/<details open="">/g)).toBeNull();

  const uiWithHistory = portfolioUiFixture();
  uiWithHistory.state.sources = {
    works: [],
    divisions: [],
    characters: [],
    assets: [],
    promptHistory: {
      core: { versions: [], descriptors: [] },
      origins: {
        pver_old_1: { resultId: 'res-old' },
        pver_old_2: { resultId: 'res-old' },
        pver_new_1: { resultId: 'res-new' },
        pver_new_2: { resultId: 'res-new' },
      },
      needsRegeneration: false,
    },
  } as unknown as typeof uiWithHistory.state.sources;
  uiWithHistory.state.segmentView = {
    prompt: {
      segmentId: 'seg-1',
      bindings: [
        {
          binding: {
            id: 'pb-old-1',
            promptVersionId: 'pver_old_1',
            provenance: { sourceId: 'pver_old_1', sourceRevision: '1', createdAt: '2026-11-23T05:00:00Z', confirmed: true },
          },
          adopted: false,
          version: {
            prompt: '旧版第1镜',
            version: 1,
            shotId: 'segment-1-shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: false,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: {
            id: 'pb-old-2',
            promptVersionId: 'pver_old_2',
            provenance: { sourceId: 'pver_old_2', sourceRevision: '1', createdAt: '2026-11-23T05:00:01Z', confirmed: true },
          },
          adopted: false,
          version: {
            prompt: '旧版第2镜',
            version: 1,
            shotId: 'segment-1-shot-2',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: false,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: {
            id: 'pb-new-1',
            promptVersionId: 'pver_new_1',
            provenance: { sourceId: 'pver_new_1', sourceRevision: '1', createdAt: '2026-11-23T06:00:00Z', confirmed: true },
          },
          adopted: true,
          version: {
            prompt: '新版第1镜',
            version: 2,
            shotId: 'segment-1-shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: {
            id: 'pb-new-2',
            promptVersionId: 'pver_new_2',
            provenance: { sourceId: 'pver_new_2', sourceRevision: '1', createdAt: '2026-11-23T06:00:01Z', confirmed: true },
          },
          adopted: false,
          version: {
            prompt: '新版第2镜',
            version: 2,
            shotId: 'segment-1-shot-2',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [
      { shot: { shotId: 's-1', label: '镜头1', order: 0, coreShotId: 'segment-1-shot-1' }, promptBinding: { promptBindingId: 'pb-new-1' } },
      { shot: { shotId: 's-2', label: '镜头2', order: 1, coreShotId: 'segment-1-shot-2' }, promptBinding: { promptBindingId: 'pb-new-2' } },
    ],
    packages: [],
    results: [],
  } as unknown as typeof uiWithHistory.state.segmentView;

  const htmlWithHistory = renderToStaticMarkup(
    <PortfolioPromptPanel state={uiWithHistory.state} store={uiWithHistory.store} onOpenPrompt={() => undefined} />,
  );
  expect(htmlWithHistory).toContain('data-od-id="pf-prompt-unified-segment"');
  expect(htmlWithHistory).not.toContain('>当前采用<');
  expect(htmlWithHistory).not.toContain('本段完整提示词');
  expect(htmlWithHistory).toContain('data-od-id="pf-copy-combined-h3"');
  expect(htmlWithHistory).toContain('class="pf-copy-square"');
  expect(htmlWithHistory).toContain('data-od-id="pf-view-full-prompt"');
  expect(htmlWithHistory).toContain('data-od-id="pf-prompt-shots-breakdown"');
  expect(htmlWithHistory.indexOf('data-od-id="pf-segment-frames"')).toBeLessThan(
    htmlWithHistory.indexOf('data-od-id="pf-prompt-shots-breakdown"'),
  );
  expect(htmlWithHistory).not.toContain('data-od-id="pf-prompt-history-section"');
  expect(htmlWithHistory).not.toContain('data-od-id="pf-delete-prompt-version-btn"');
  expect(htmlWithHistory).not.toContain('在提示词页中编写');
  expect(htmlWithHistory).toContain('data-od-id="pf-prompt-regenerate-btn"');
  expect(htmlWithHistory).toContain('data-od-id="pf-prompt-version-badge"');
  expect(htmlWithHistory).toContain('data-od-id="pf-clear-prompt-versions"');
  expect(htmlWithHistory.match(/<details open="">/g)).toBeNull();

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const confirmSpy = vi.fn(() => false);
  vi.stubGlobal('confirm', confirmSpy);
  const mutateSpy = vi.spyOn(uiWithHistory.store, 'mutate').mockResolvedValue(true);
  uiWithHistory.state.navigation = {
    workId: 'w-1',
    actOrEpisodeId: 'd-1',
    selectedSegmentId: 'seg-1',
  } as unknown as typeof uiWithHistory.state.navigation;
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioPromptPanel
        state={uiWithHistory.state}
        store={uiWithHistory.store}
        onOpenPrompt={() => undefined}
      />,
    ),
  );
  await settle();

  // Clicking 查看全文 opens the full prompt modal.
  const viewFullBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-view-full-prompt"]');
  expect(viewFullBtn).not.toBeNull();
  await act(async () => viewFullBtn!.click());
  await settle();
  expect(document.querySelector('[data-od-id="pf-prompt-full-modal"]')?.textContent).toContain('新版第1镜');
  await act(async () => {
    const closeBtn = [...document.querySelectorAll<HTMLButtonElement>('[data-od-id="pf-prompt-full-modal"] button')]
      .find((btn) => btn.textContent?.includes('关闭'));
    closeBtn?.click();
  });
  await settle();

  // Numbered version badges represent old batch (1) and current batch (2).
  const badges = [...document.querySelectorAll<HTMLButtonElement>('[data-od-id="pf-prompt-version-badge"]')];
  expect(badges.map((b) => b.textContent?.trim())).toEqual(['1', '2']);
  expect(badges[0]?.getAttribute('aria-pressed')).toBe('false');
  expect(badges[1]?.getAttribute('aria-pressed')).toBe('true');

  // Clicking badge 1 switches via adopt-prompt directly without browser confirm().
  await act(async () => badges[0]!.click());
  await settle();
  expect(confirmSpy).not.toHaveBeenCalled();
  expect(mutateSpy).toHaveBeenCalledWith({
    action: 'adopt-prompt',
    workId: 'w-1',
    actOrEpisodeId: 'd-1',
    segmentId: 'seg-1',
    bindingId: 'pb-old-1',
    confirmReplace: true,
  });

  // Clicking 清除 archives both old batch bindings cleanly.
  mutateSpy.mockClear();
  const clearBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-clear-prompt-versions"]');
  expect(clearBtn).not.toBeNull();
  expect(clearBtn!.disabled).toBe(false);
  await act(async () => clearBtn!.click());
  await settle();
  expect(mutateSpy).toHaveBeenCalledWith({
    action: 'archive-prompt',
    workId: 'w-1',
    actOrEpisodeId: 'd-1',
    segmentId: 'seg-1',
    bindingId: 'pb-old-1',
  });
  expect(mutateSpy).toHaveBeenCalledWith({
    action: 'archive-prompt',
    workId: 'w-1',
    actOrEpisodeId: 'd-1',
    segmentId: 'seg-1',
    bindingId: 'pb-old-2',
  });
});

it('copies unified H3 multi-shot segment prompt on one-click copy', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });

  const ui = portfolioUiFixture();
  const h3Template = (shotId: string, timing: { start: number; end: number }, body: string) => ({
    prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默

[Shot 1] At 00:00.000, ${body}

整体声景:
街巷晨风声。

非叙事配乐:
无；除非用户明确要求非叙事配乐。`,
    version: 3,
    shotId,
    legacyVersion: { creation: { userEdited: false } },
    sourceDirectorIR: {
      irVersion: 'hairuibo-director-ir/2',
      legacy: { segments: [{ id: 'segment-1', shots: [{ id: shotId, timing }] }] },
    },
  });

  ui.state.segmentView = {
    prompt: {
      segmentId: 'seg-1',
      bindings: [
        {
          binding: { id: 'pb-u1', promptVersionId: 'pver_u1' },
          adopted: true,
          version: h3Template('segment-1-shot-1', { start: 0, end: 5 }, '周建国走到大门前。'),
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: { id: 'pb-u2', promptVersionId: 'pver_u2' },
          adopted: false,
          version: h3Template('segment-1-shot-2', { start: 5, end: 10 }, '周建国伸手推开门。'),
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [
      {
        binding: { characterId: 'char-1' },
        snapshot: { name: '周建国' },
      },
    ],
    shots: [
      { shot: { shotId: 's-1', label: '镜头1', order: 0, coreShotId: 'segment-1-shot-1' }, promptBinding: { promptBindingId: 'pb-u1' } },
      { shot: { shotId: 's-2', label: '镜头2', order: 1, coreShotId: 'segment-1-shot-2' }, promptBinding: { promptBindingId: 'pb-u2' } },
    ],
    packages: [],
    results: [],
  } as unknown as typeof ui.state.segmentView;

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(<PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />),
  );
  await settle();

  const copyBtn = document.querySelector<HTMLButtonElement>('[data-od-id="pf-copy-combined-h3"]');
  expect(copyBtn).not.toBeNull();
  await act(async () => copyBtn!.click());
  await settle();

  expect(writeText).toHaveBeenCalledTimes(1);
  const copied = writeText.mock.calls[0]?.[0] as string;
  expect(copied.match(/===== 提示词组 1 =====/g)?.length).toBe(1);
  expect(copied).toContain('[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国');
  expect(copied).not.toContain('陈默');
  expect(copied).toContain('[Shot 1] At 00:00.000, 周建国走到大门前。');
  expect(copied).toContain('[Shot 2] At 00:05.000, 周建国伸手推开门。');
  expect(document.querySelector('.pf-final-wrap .pf-copy-square')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-prompt-unified-segment"] > details')).toBeNull();
});

it('shows #sv-segment when saving into a multi-segment division and binds to the selected segment', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  const seg1 = f.business.segments[0]!;
  const seg2 = {
    ...structuredClone(seg1),
    id: 'seg-2',
    order: 2,
    durationSeconds: 6,
  };
  delete seg1.adoptedPromptBindingId;
  delete seg2.adoptedPromptBindingId;
  f.business.segments.push(seg2);
  f.business.promptBindings = [];
  f.business.characterBindings = [];
  f.business.shots = [];
  f.business.generationSegments = [];
  f.business.packageBindings = [];
  f.business.results = [];
  Object.assign(window, { hairuiboAPI: f.api });
  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver_text_1"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        onClose={() => undefined}
      />,
    ),
  );
  await settle();
  const segSelect = document.querySelector<HTMLSelectElement>('#sv-segment');
  expect(segSelect).not.toBeNull();
  await act(async () => {
    segSelect!.value = 'seg-2';
    segSelect!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
  const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '保存并查看');
  expect(saveBtn?.disabled).toBe(false);
  await act(async () => saveBtn?.click());
  await settle();
  expect(f.portfolio.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'bind-prompt',
        segmentId: 'seg-2',
        versionId: 'pver_text_1',
        adopt: true,
      }),
    }),
  );
});

it('renders emotion curves and eight-dim formula below independent video studio while stripping prompt-panel clutter', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ui = portfolioUiFixture();
  const baseSeg = ui.state.production!.state.segments[0]!;
  const seg2 = {
    ...structuredClone(baseSeg),
    id: 'seg-compare-2',
    order: 1,
    durationSeconds: 8,
  };
  ui.state.production!.state.segments.push(seg2);
  ui.state.segmentView = {
    prompt: {
      segmentId: baseSeg.id,
      bindings: [
        {
          binding: { id: 'pb-ir-1', promptVersionId: 'pver_ir_1' },
          adopted: true,
          version: {
            prompt: '===== 提示词组 1 =====\n\n详细描述:\n参考关系：无外部参考素材。\n\n[Shot 1] At 00:00.000, 林知夏抬头望天。',
            version: 1,
            legacyVersion: { creation: { userEdited: false } },
            sourceDirectorIR: {
              irVersion: 'hairuibo-director-ir/2',
              legacy: {
                subjects: [{ id: 's-1', identity: { name: '林知夏' } }],
                globalDirection: { narrativePriority: { objective: '寻找线索' } },
                emotionArcs: [
                  {
                    subjectId: 's-1',
                    stages: [
                      { timeStart: 0, timeEnd: 3, emotion: '警觉', intensity: 4 },
                      { timeStart: 3, timeEnd: 6, emotion: '坚定', intensity: 8 },
                    ],
                  },
                ],
                segments: [{ id: baseSeg.id, shots: [] }],
              },
            },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof ui.state.segmentView;

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioProductionView
        state={ui.state}
        store={ui.store}
        sceneMode
        onOpenPrompt={() => undefined}
      />,
    ),
  );
  await settle();

  const promptPanel = host.querySelector('[data-panel="PROMPT"]')!;
  expect(promptPanel.querySelector('.pf-final-wrap .pf-prompt-box')).not.toBeNull();
  expect(promptPanel.querySelector('[data-od-id="pf-copy-prompt-pb-ir-1"].pf-copy-square')).not.toBeNull();
  expect(promptPanel.querySelector('.pf-out-tabs')).toBeNull();
  for (const redundant of ['当前采用', '重新生成此段', '提示词页打开', '编译 #', '已过期', '待重生成', '最终提示词']) {
    expect(promptPanel.textContent).not.toContain(redundant);
  }
  expect(host.querySelectorAll('.pf-management [role="tab"]')).toHaveLength(3);

  const sidePreview = host.querySelector('.pf-side-preview')!;
  expect(sidePreview.querySelector('[data-od-id="pf-director-reference"]')).toBeNull();

  const directorBar = host.querySelector('[data-od-id="pf-scene-director-bar"]')!;
  expect(directorBar).not.toBeNull();
  expect(directorBar.querySelector('[data-od-id="pf-director-reference"]')).not.toBeNull();
  expect(directorBar.querySelector('[data-subject="林知夏"] svg.arc')).not.toBeNull();

  const dimsBtn = directorBar.querySelector<HTMLButtonElement>('[data-od-id="pf-director-ref-dims"]')!;
  await act(async () => dimsBtn.click());
  await settle();
  expect(directorBar.querySelector('.dir-dims-grid')?.textContent).toContain('寻找线索');

  expect(sidePreview.querySelector('.pf-video-compare-bar [aria-label="预览上一段"]')).toBeNull();
  expect(sidePreview.querySelector('.pf-video-compare-bar [aria-label="预览下一段"]')).toBeNull();
  expect(sidePreview.querySelector('.pf-video-compare-bar .pf-video-lock-btn')).toBeNull();
  const videoTiles = sidePreview.querySelector('[data-od-id="pf-video-segment-select-tiles"]')!;
  expect(videoTiles).not.toBeNull();
  const tileTexts = [...videoTiles.querySelectorAll('.seg-tile')].map((el) => el.textContent?.trim());
  expect(tileTexts).toEqual(['1', '2']);
  for (const label of tileTexts) {
    expect(label).not.toMatch(/\d+\s*(s|秒)/);
  }
  const seg2Tile = videoTiles.querySelector<HTMLButtonElement>(`[data-seg-value="${seg2.id}"]`)!;
  expect(seg2Tile).not.toBeNull();
  await act(async () => {
    seg2Tile.click();
  });
  await settle();
  expect(ui.selectSegment).not.toHaveBeenCalled();
  expect(directorBar.querySelector('.pf-director-ref-seg')?.textContent).toContain('第2段');
  expect(directorBar.querySelector('.pf-director-ref-seg')?.textContent).toContain('对照中');

  const importBtn = sidePreview.querySelector<HTMLButtonElement>('[data-od-id="pf-video-import-btn"]')!;
  await act(async () => importBtn.click());
  await settle();
  expect(document.querySelector('[data-od-id="pf-import-scope-segment"]')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-import-scope-range"]')).not.toBeNull();
  expect(document.querySelector('[data-od-id="pf-import-scope-scene"]')).not.toBeNull();
  const importCancel = [...document.querySelectorAll<HTMLButtonElement>('.pf-modal .foot button')].find(
    (b) => b.textContent === '取消',
  );
  expect(importCancel).not.toBeUndefined();
  await act(async () => importCancel?.click());
  await settle();
  expect(document.querySelector('[data-od-id="pf-import-scope-segment"]')).toBeNull();

  const composeBtn = sidePreview.querySelector<HTMLButtonElement>('[data-od-id="pf-video-compose-btn"]')!;
  await act(async () => composeBtn.click());
  await settle();
  expect(document.querySelectorAll('.pf-compose-segment-row')).toHaveLength(2);
});

it('filters hidden versions, disables 清除 when only shot-locked history exists, and clears free history via archive-prompt + CLEAR_VERSIONS', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ui = portfolioUiFixture();
  const seg = ui.state.production!.state.segments[0]!;
  ui.state.segmentView = {
    prompt: {
      segmentId: seg.id,
      bindings: [
        {
          binding: {
            id: 'pb-current',
            promptVersionId: 'pver_keep_1',
            provenance: { sourceId: 'pver_keep_1', sourceRevision: '1', createdAt: '2026-11-23T06:00:00Z', confirmed: true },
          },
          adopted: true,
          version: {
            id: 'pver_keep_1',
            prompt: '当前提示词',
            version: 2,
            shotId: 'shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: true,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
        {
          binding: {
            id: 'pb-shot-locked',
            promptVersionId: 'pver_del_2',
            provenance: { sourceId: 'pver_del_2', sourceRevision: '1', createdAt: '2026-11-23T05:00:00Z', confirmed: true },
          },
          adopted: false,
          version: {
            id: 'pver_del_2',
            prompt: '旧镜头绑定提示词',
            version: 1,
            shotId: 'shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: false,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
    characters: [],
    shots: [
      { shot: { shotId: 's-1', label: '镜头1', order: 0, coreShotId: 'shot-1' }, promptBinding: { promptBindingId: 'pb-current' } },
      { shot: { shotId: 's-2', label: '镜头2', order: 1, coreShotId: 'shot-legacy' }, promptBinding: { promptBindingId: 'pb-shot-locked' } },
    ],
    packages: [],
    results: [],
  } as unknown as typeof ui.state.segmentView;

  const historyPayload = {
    core: {
      versions: [
        {
          id: 'pver_hidden',
          version: 1,
          modelId: 'minimax_h3',
          stale: false,
          legacyVersion: { creation: { userEdited: false } },
        },
        {
          id: 'pver_keep_1',
          version: 2,
          modelId: 'minimax_h3',
          stale: false,
          legacyVersion: { creation: { userEdited: false } },
        },
        {
          id: 'pver_del_2',
          version: 3,
          modelId: 'minimax_h3',
          stale: true,
          legacyVersion: { creation: { userEdited: false } },
        },
        {
          id: 'pver_old_free',
          version: 4,
          modelId: 'minimax_h3',
          stale: false,
          legacyVersion: { creation: { userEdited: false } },
        },
        {
          id: 'pver_external',
          version: 5,
          modelId: 'minimax_h3',
          stale: false,
          legacyVersion: { creation: { userEdited: false } },
        },
      ],
      descriptors: [],
    },
    origins: {
      pver_hidden: { configuration: { creativeProfile: 'MOVIE' } },
      pver_keep_1: { configuration: { creativeProfile: 'MOVIE' } },
      pver_del_2: { configuration: { creativeProfile: 'MOVIE' } },
      pver_old_free: { configuration: { creativeProfile: 'MOVIE' } },
      pver_external: { configuration: { creativeProfile: 'MOVIE' } },
    },
    hiddenVersionIds: ['pver_hidden'],
    needsRegeneration: false,
  };
  ui.state.sources = {
    works: [],
    divisions: [],
    characters: [],
    assets: [],
    promptHistory: historyPayload,
  } as unknown as typeof ui.state.sources;

  const loadWorkspace = vi.fn(async () => ({
    revision: 9,
    state: { history: historyPayload },
  }));
  const clearVersions = vi.fn(
    async (_req: { keepVersionIds: string[]; projectId: string; revision: number }) => ({
      revision: 10,
      state: { history: historyPayload },
    }),
  );
  const refreshStructure = vi.fn(async () => undefined);
  const mutateSpy = vi.spyOn(ui.store, 'mutate').mockResolvedValue(true);
  Object.assign(ui.store, {
    api: {
      promptWorkspace: {
        LOAD: loadWorkspace,
        CLEAR_VERSIONS: clearVersions,
      },
    },
    refreshStructure,
  });

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
    ),
  );
  await settle();

  // Hidden versions are filtered from both badges and external 关联已有 picker.
  expect(host.querySelector('[data-od-id="pf-delete-prompt-version-btn"]')).toBeNull();
  expect(host.textContent).not.toContain('在提示词页中编写');
  const clearLockedBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-clear-prompt-versions"]')!;
  expect(clearLockedBtn.disabled).toBe(true);
  expect(clearLockedBtn.title).toContain('分镜引用');

  // Verify 关联已有 filters out hidden pver_hidden while exposing pver_external.
  const linkBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-prompt-link-other-btn"]')!;
  await act(async () => linkBtn.click());
  await settle();
  const linkSelect = host.querySelector<HTMLSelectElement>('select[aria-label="关联其他提示词版本"]')!;
  const linkOptionValues = [...linkSelect.querySelectorAll('option')].map((opt) => opt.value);
  expect(linkOptionValues).not.toContain('pver_hidden');
  expect(linkOptionValues).toContain('pver_external');

  // Add an unlocked old history binding -> 清除 becomes enabled, archives pb-old-free, and calls CLEAR_VERSIONS.
  ui.state.segmentView = {
    ...ui.state.segmentView!,
    prompt: {
      segmentId: seg.id,
      bindings: [
        ...ui.state.segmentView!.prompt.bindings,
        {
          binding: {
            id: 'pb-old-free',
            promptVersionId: 'pver_old_free',
            provenance: { sourceId: 'pver_old_free', sourceRevision: '1', createdAt: '2026-11-23T04:00:00Z', confirmed: true },
          },
          adopted: false,
          version: {
            id: 'pver_old_free',
            prompt: '可清理旧历史提示词',
            version: 4,
            shotId: 'shot-1',
            legacyVersion: { creation: { userEdited: false } },
          },
          configuration: { targetModel: 'minimax_h3' },
          active: false,
          stale: false,
          needsRegeneration: false,
          sourceGap: false,
        },
      ],
    },
  } as unknown as typeof ui.state.segmentView;

  await act(async () =>
    root?.render(
      <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
    ),
  );
  await settle();

  const clearEnabledBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-clear-prompt-versions"]')!;
  expect(clearEnabledBtn.disabled).toBe(false);
  await act(async () => clearEnabledBtn.click());
  await settle();

  expect(mutateSpy).toHaveBeenCalledWith({
    action: 'archive-prompt',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    segmentId: seg.id,
    bindingId: 'pb-old-free',
  });
  expect(loadWorkspace).toHaveBeenCalledTimes(1);
  expect(clearVersions).toHaveBeenCalledWith(
    expect.objectContaining({
      projectId: ui.state.project!.projectId,
      revision: 9,
      keepVersionIds: expect.arrayContaining(['pver_keep_1', 'pver_del_2', 'pver_external']),
    }),
  );
  const keepArg = clearVersions.mock.calls[0]?.[0].keepVersionIds ?? [];
  expect(keepArg).not.toContain('pver_old_free');
  expect(keepArg).not.toContain('pver_hidden');
  expect(refreshStructure).toHaveBeenCalledTimes(1);
});

it('shows numbered segment badges directly and opens 关联已有 searchable upward-capped selector on demand', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ui = portfolioUiFixture();
  const seg = ui.state.production!.state.segments[0]!;
  seg.adoptedPromptBindingId = undefined;

  const versions = Array.from({ length: 14 }, (_, idx) => {
    const n = idx + 1;
    const belongsToCurrent = n === 1 || n === 2;
    return {
      id: `pver_s_${n}`,
      version: n,
      shotId: belongsToCurrent ? `core-seg-1-shot-${n}` : `core-seg-${n}-shot-1`,
      prompt: `第${n}版镜头提示词：${belongsToCurrent ? '林知夏在老街灯笼下驻足' : '其他分段画面'}`,
      modelId: 'minimax_h3',
      stale: false,
      legacyVersion: { creation: { userEdited: false } },
    };
  });
  const origins: Record<string, unknown> = {};
  for (let n = 1; n <= 14; n += 1) {
    const id = `pver_s_${n}`;
    if (n === 14) continue; // Unscoped external version (tier 1)
    origins[id] = {
      configuration: { creativeProfile: 'MOVIE' },
      portfolioFill: {
        workId: seg.workId,
        actOrEpisodeId: seg.actOrEpisodeId,
        targets: [
          {
            segmentId: n <= 2 ? seg.id : `other-seg-${n}`,
            coreSegmentIds: [n <= 2 ? 'core-seg-1' : `core-seg-${n}`],
          },
        ],
      },
    };
  }

  ui.state.segmentView = {
    prompt: { segmentId: seg.id, bindings: [] },
    characters: [],
    shots: [],
    packages: [],
    results: [],
  } as unknown as typeof ui.state.segmentView;
  ui.state.sources = {
    works: [],
    divisions: [],
    characters: [],
    assets: [],
    promptHistory: {
      core: { versions, descriptors: [] },
      origins,
      needsRegeneration: false,
    },
  } as unknown as typeof ui.state.sources;

  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });

  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
    ),
  );
  await settle();

  // Segment-scoped unbound versions (V1, V2) appear directly as circular numbered badges.
  const badges = [...host.querySelectorAll<HTMLButtonElement>('[data-od-id="pf-prompt-version-badge"]')];
  expect(badges.map((b) => b.textContent?.trim())).toEqual(['1', '2']);

  // External picker stays collapsed until 关联已有 is clicked.
  expect(host.querySelector('[data-od-id="pf-prompt-version-select-trigger"]')).toBeNull();
  const linkOtherBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-prompt-link-other-btn"]')!;
  expect(linkOtherBtn).not.toBeNull();
  await act(async () => linkOtherBtn.click());
  await settle();

  const nativeSelect = host.querySelector<HTMLSelectElement>('select[aria-label="关联其他提示词版本"]')!;
  const externalValues = [...nativeSelect.querySelectorAll('option')]
    .map((o) => o.value)
    .filter(Boolean);
  // V3..V14 (12 external versions) -> searchable menu becomes active.
  expect(externalValues).toHaveLength(12);
  expect(externalValues).not.toContain('pver_s_1');
  expect(externalValues).not.toContain('pver_s_2');
  expect(externalValues).toContain('pver_s_14');

  const trigger = host.querySelector<HTMLElement>('[data-od-id="pf-prompt-version-select-trigger"]')!;
  expect(trigger).not.toBeNull();
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
    top: 700,
    bottom: 732,
    left: 420,
    right: 620,
    width: 200,
    height: 32,
    x: 420,
    y: 700,
    toJSON: () => ({}),
  });
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await settle();

  const menu = document.body.querySelector<HTMLElement>('[data-od-id="pf-prompt-version-select-menu"]');
  expect(menu).not.toBeNull();
  expect(menu?.getAttribute('data-side')).toBe('above');
  expect(menu?.querySelector('.app-select-search')).not.toBeNull();
  const listEl = menu?.querySelector<HTMLElement>('.app-select-list');
  expect(parseInt(listEl?.style.maxHeight ?? '0', 10)).toBeLessThanOrEqual(220);

  // Selecting an option binds & adopts it immediately.
  const firstOpt = [...(menu?.querySelectorAll<HTMLButtonElement>('.app-select-option') ?? [])].find(
    (btn) => btn.textContent?.includes('V14'),
  );
  expect(firstOpt).toBeDefined();
  await act(async () => firstOpt!.click());
  await settle();
  expect(ui.mutate).toHaveBeenCalledWith({
    action: 'bind-prompt',
    workId: seg.workId,
    actOrEpisodeId: seg.actOrEpisodeId,
    segmentId: seg.id,
    versionId: 'pver_s_14',
    adopt: true,
    confirmReplace: false,
  });
});

it('routes 重新生成 into 提示词页「待生成」when the Prompt page queue is actively running', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ui = portfolioUiFixture();
  const seg = ui.state.production!.state.segments[0]!;
  const divId = ui.state.production!.state.divisions[0]!.id;
  ui.state.production!.state.divisions[0]!.kind = 'SCENE';
  ui.state.sources = {
    works: [{ id: seg.workId, title: '长街灯火', sourceGap: false }],
    divisions: [{ id: divId, workId: seg.workId, title: '第1场 雨夜天井', sourceGap: false }],
    characters: [],
    assets: [],
    promptHistory: null,
  } as unknown as typeof ui.state.sources;

  const doc = {
    id: 'doc-regen-1',
    projectId: ui.state.project!.projectId,
    storyId: seg.workId,
    title: '主剧本',
    documentType: 'MAIN',
    status: 'ACTIVE',
    version: 1,
    createdAt: '',
    updatedAt: '',
  };
  const blocks = [
    { id: 'hd-regen-1', index: 0, type: 'SCENE_HEADING', text: '第1场 雨夜天井', sceneId: divId },
    { id: 'b-regen-1', index: 1, type: 'ACTION', text: '雨点拍打石阶。' },
  ];
  const promptGenerateSpy = vi.fn();
  const enqueueExternalSpy = vi.fn(() => ({ addedCount: 1, skippedCount: 0 }));

  vi.stubGlobal('hairuiboAPI', {
    listScriptDocuments: vi.fn(async () => ({ records: [doc] })),
    getScriptDocument: vi.fn(async () => ({ document: doc, references: [], blocks })),
    promptWorkspace: {
      GENERATE: promptGenerateSpy,
    },
  });

  const unregister = registerPromptQueueBridge({
    projectId: ui.state.project!.projectId,
    isRunning: () => true,
    enqueueExternal: enqueueExternalSpy,
  });

  try {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(
        <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
      ),
    );
    await settle();

    const regenBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-prompt-regenerate-btn"]')!;
    expect(regenBtn).not.toBeNull();
    await act(async () => regenBtn.click());
    await settle();

    expect(enqueueExternalSpy).toHaveBeenCalledTimes(1);
    expect(enqueueExternalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        storyId: seg.workId,
        scriptId: doc.id,
        sceneHeadingBlockId: 'hd-regen-1',
        portfolioSegmentId: seg.id,
        portfolioSegmentOrder: seg.order + 1,
      }),
      'MOVIE',
    );
    expect(promptGenerateSpy).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

it('regenerates the segment directly in-place when 提示词页「待生成」has queued tasks that are NOT running', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ui = portfolioUiFixture();
  const seg = ui.state.production!.state.segments[0]!;
  seg.durationSeconds = 12;
  const divId = ui.state.production!.state.divisions[0]!.id;
  ui.state.production!.state.divisions[0]!.kind = 'SCENE';
  ui.state.sources = {
    works: [{ id: seg.workId, title: '长街灯火', sourceGap: false }],
    divisions: [{ id: divId, workId: seg.workId, title: '第1场 雨夜天井', sourceGap: false }],
    characters: [],
    assets: [],
    promptHistory: null,
  } as unknown as typeof ui.state.sources;

  // Seed a pending (idle) task in 提示词页「待生成」
  writeStoredScriptTasks(ui.state.project!.projectId, seg.workId, 'MOVIE', [
    {
      id: 'pending-task-1',
      storyId: seg.workId,
      scriptId: 'doc-other',
      scriptTitle: '主剧本',
      sceneHeadingBlockId: 'hd-other',
      sceneTitle: '第2场 渡轮站',
      estimatedSeconds: 20,
      policy: 'smart',
      direction: '',
      status: 'pending',
      createdAt: '2026-11-25T10:00:00Z',
    },
  ]);

  const doc = {
    id: 'doc-regen-2',
    projectId: ui.state.project!.projectId,
    storyId: seg.workId,
    title: '主剧本',
    documentType: 'MAIN',
    status: 'ACTIVE',
    version: 1,
    createdAt: '',
    updatedAt: '',
  };
  const blocks = [
    { id: 'hd-regen-2', index: 0, type: 'SCENE_HEADING', text: '第1场 雨夜天井', sceneId: divId },
    { id: 'b-regen-2', index: 1, type: 'ACTION', text: '雨点拍打石阶。' },
  ];

  const fakeWorkspaceState = {
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId: ui.state.project!.projectId,
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: { resultId: 'res-in-place-1' },
    history: {
      core: {
        versions: [
          {
            id: 'pver_new_in_place',
            version: 1,
            shotId: 'core-seg-1-shot-1',
            prompt: '新生成的提示词',
            modelId: 'minimax_h3',
            stale: false,
            legacyVersion: { creation: { userEdited: false } },
          },
        ],
        descriptors: [],
      },
      origins: { pver_new_in_place: { resultId: 'res-in-place-1' } },
      needsRegeneration: false,
    },
    executionPackages: [],
  };

  const enqueueExternalSpy = vi.fn();
  const promptGenerateSpy = vi.fn(
    async (_req: { draft: { input: { kind: string; portfolioSegmentId?: string } } }) => ({
      revision: 2,
      state: fakeWorkspaceState,
      portfolioStreamed: true,
    }),
  );

  vi.stubGlobal('hairuiboAPI', {
    listScriptDocuments: vi.fn(async () => ({ records: [doc] })),
    getScriptDocument: vi.fn(async () => ({ document: doc, references: [], blocks })),
    promptWorkspace: {
      LOAD: vi.fn(async () => ({ revision: 1, state: fakeWorkspaceState })),
      MODEL_OPTIONS: vi.fn(async () => ({
        targets: [],
        planning: [{ id: 'plan-model-1', label: '规划模型', available: true }],
        execution: [],
      })),
      GENERATE: promptGenerateSpy,
    },
  });

  const unregister = registerPromptQueueBridge({
    projectId: ui.state.project!.projectId,
    isRunning: () => false,
    enqueueExternal: enqueueExternalSpy,
  });

  try {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root?.render(
        <PortfolioPromptPanel state={ui.state} store={ui.store} onOpenPrompt={() => undefined} />,
      ),
    );
    await settle();

    const regenBtn = host.querySelector<HTMLButtonElement>('[data-od-id="pf-prompt-regenerate-btn"]')!;
    await act(async () => regenBtn.click());
    await settle();

    expect(enqueueExternalSpy).not.toHaveBeenCalled();
    expect(promptGenerateSpy).toHaveBeenCalledTimes(1);
    const callReq = promptGenerateSpy.mock.calls[0]?.[0];
    expect(callReq?.draft.input.kind).toBe('SCRIPT');
    expect(callReq?.draft.input.portfolioSegmentId).toBe(seg.id);
  } finally {
    unregister();
  }
});

it('displays materialAlignmentPreview tags and dispatches sync-scene-assets on single-segment bind-prompt import', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const f = createFakePortfolioApi();
  f.division.kind = 'SCENE';
  const seg1 = f.business.segments[0]!;
  delete seg1.adoptedPromptBindingId;
  f.business.promptBindings = [];
  f.business.characterBindings = [];
  f.business.shots = [];
  f.business.generationSegments = [];
  f.business.packageBindings = [];
  f.business.results = [];
  Object.assign(window, { hairuiboAPI: f.api });

  const node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () =>
    root?.render(
      <PortfolioPromptSaveDialog
        projectId={f.business.projectId}
        versionId="pver_text_1"
        focusWorkId={f.work.id}
        initialDivisionId={f.division.id}
        materialAlignmentPreview={{
          characters: ['林知夏'],
          scenesAndLocations: ['雨夜码头'],
          propsAndCostumes: ['银壳怀表'],
          assets: ['参考图1'],
        }}
        onClose={() => undefined}
      />,
    ),
  );
  await settle();

  const alignBox = document.querySelector('[data-od-id="prompt-save-material-alignment"]');
  expect(alignBox?.textContent).toContain('人物 · 林知夏');
  expect(alignBox?.textContent).toContain('场景 · 雨夜码头');
  expect(alignBox?.textContent).toContain('道具/服装 · 银壳怀表');
  expect(alignBox?.textContent).toContain('素材 · 参考图1');

  const alignCheck = document.querySelector<HTMLInputElement>('[data-od-id="prompt-save-align-assets"]');
  expect(alignCheck?.checked).toBe(true);

  const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '保存并查看');
  await act(async () => saveBtn?.click());
  await settle();

  expect(f.portfolio.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'bind-prompt',
        segmentId: seg1.id,
        versionId: 'pver_text_1',
      }),
    }),
  );
  expect(f.portfolio.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'sync-scene-assets',
        workId: f.work.id,
        actOrEpisodeId: f.division.id,
        segmentId: seg1.id,
      }),
    }),
  );
});

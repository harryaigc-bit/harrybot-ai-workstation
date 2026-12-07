/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { U2ArcActionsContext } from '../shell/u2-arc-slot';
import type { ShellProject } from '../shell/shell-types';
import { press, settle, typeInto } from '../testing/dom-helpers';
import { WritingDeskProvider } from './WritingDeskProvider';
import { WritingU2 } from './WritingU2';
import { createFakeWritingApi } from './testing/fake-writing-api';
import {
  AI_WRITING_SECTION_GROUPS,
  CORE_ONLY_AI_WRITING_SECTIONS,
  DEFAULT_AI_WRITING_SECTIONS,
  MOVIE_SCALE_PRESETS,
  SHORT_DRAMA_SCALE_PRESETS,
  buildAiWritingPrompt,
  type AiWritingSections,
} from './ai-writing-prompt';

const project: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

describe('buildAiWritingPrompt', () => {
  it('includes exact IDs, all 11 non-image work/asset contracts, and strict no-image iron rule', () => {
    const text = buildAiWritingPrompt({
      projectId: 'p-1',
      storyId: 'st-99',
      title: '寒潮夜未央',
      category: 'SHORT_DRAMA',
      premise: '外卖员在停电夜接到一单寄给十年前自己的包裹',
      genre: '悬疑推理',
      tone: '强反转快节奏',
      scale: SHORT_DRAMA_SCALE_PRESETS[1]!,
      extraNotes: '第一集结尾留强悬念',
      sections: DEFAULT_AI_WRITING_SECTIONS,
    });

    expect(text).toContain('projectId: p-1');
    expect(text).toContain('storyId: st-99');
    expect(text).toContain('《寒潮夜未央》');
    expect(text).toContain('SHORT_DRAMA');
    expect(text).toContain('目标规模: 精品短剧（12 集）');
    expect(text).toContain('profile.targetEpisodeCount=12');
    expect(text).toContain('第一集结尾留强悬念');
    expect(text).toContain('严禁生成');
    expect(text).toContain('generate_three_view');

    for (const token of [
      'write_work',
      'createWritingWorldEntry',
      'createCharacter',
      'updateCharacterState',
      'createCharacterRelation',
      'addStoryCastMember',
      'characterBehaviors',
      'sceneLooks',
      'createLocation',
      'createWorkEntry',
      'PROP',
      'COSTUME',
      'SCENE',
      'SOUND',
      'LIGHTING',
      'SHOT',
      'createAct',
      'createScene',
      'createBeat',
      'addCharacterToScene',
      'bindSceneLocation',
      'createWritingEvent',
      'createTimelineEvent',
      'createWritingArcPoint',
      'write_screenplay',
      'createWritingNote',
      'portfolio.LOAD',
    ]) {
      expect(text).toContain(token);
    }

    expect(text.length).toBeLessThan(6000);
  });

  it('omits deselected stages cleanly for core-only and custom minimal selections', () => {
    const coreOnly = buildAiWritingPrompt({
      projectId: 'p-1',
      storyId: 'st-core',
      title: '停电夜',
      category: 'SHORT_DRAMA',
      premise: '整座大厦电梯停摆一夜，六个陌生人被迫共享秘密',
      genre: '悬疑推理',
      tone: '强反转快节奏',
      scale: SHORT_DRAMA_SCALE_PRESETS[0]!,
      sections: CORE_ONLY_AI_WRITING_SECTIONS,
    });

    expect(coreOnly).toContain('write_work');
    expect(coreOnly).toContain('createWritingWorldEntry');
    expect(coreOnly).toContain('createCharacter');
    expect(coreOnly).toContain('createAct');
    expect(coreOnly).toContain('write_screenplay');
    expect(coreOnly).not.toContain('createWorkEntry');
    expect(coreOnly).not.toContain('createLocation');
    expect(coreOnly).not.toContain('createWritingArcPoint');
    expect(coreOnly).not.toContain('portfolio.LOAD');
    expect(coreOnly).not.toContain('sceneLooks');

    const minimalSections: AiWritingSections = {
      intro: true,
      worldBible: false,
      characters: true,
      characterLooksAndBehaviors: false,
      timelinesAndArcs: false,
      outline: false,
      screenplay: false,
      locationsAndScenes: false,
      propsAndCostumes: false,
      cinematographyAndAudio: false,
      notesAndPortfolioSync: false,
    };
    const minimal = buildAiWritingPrompt({
      projectId: 'p-1',
      storyId: 'st-2',
      title: '雪线之外',
      category: 'MOVIE',
      premise: '边防气象站最后七十二小时',
      genre: '现实主义',
      tone: '写实克制',
      scale: MOVIE_SCALE_PRESETS[2]!,
      sections: minimalSections,
    });

    expect(minimal).toContain('电影（MOVIE');
    expect(minimal).toContain('profile.targetDurationMinutes=90');
    expect(minimal).toContain('补齐作品简介与定位');
    expect(minimal).toContain('建立角色完整档案与关系网');
    expect(minimal).not.toContain('编写完整格式化剧本正文');
    expect(minimal).not.toContain('构建分幕大纲');
    expect(minimal).not.toContain('createWritingWorldEntry');
  });
});

describe('WritingU2 + creation entry & direction dialog', () => {
  let host: HTMLDivElement;
  let root: Root;
  let fake: ReturnType<typeof createFakeWritingApi>;

  async function mount(
    options: {
      readOnly?: boolean;
      codexStatus?: 'disconnected' | 'ready' | 'running';
      geminiStatus?: 'disconnected' | 'ready' | 'running';
      seed?: (api: ReturnType<typeof createFakeWritingApi>) => void;
    } = {},
  ): Promise<void> {
    fake = createFakeWritingApi({ projectId: 'p-1', readOnly: options.readOnly });
    options.seed?.(fake);
    Object.assign(window, {
      hairuiboAPI: fake.api,
      hairuiboCodex: {
        read: vi.fn(async () => ({
          revision: 1,
          projectId: null,
          status: options.codexStatus ?? 'ready',
          account: 'codex-user',
          threadId: null,
          model: null,
          models: [],
          messages: [],
          error: null,
        })),
        onChanged: () => () => undefined,
      },
      hairuiboGemini: {
        read: vi.fn(async () => ({
          revision: 1,
          projectId: null,
          status: options.geminiStatus ?? 'ready',
          account: 'google-user',
          threadId: null,
          model: null,
          models: [],
          messages: [],
          error: null,
        })),
        onChanged: () => () => undefined,
      },
    });
    const slot = {
      project: { ...project, readOnly: options.readOnly === true },
      readOnly: options.readOnly === true,
      active: true,
      subRoute: null,
      navigate: vi.fn(),
    };
    await act(async () => {
      root.render(
        createElement(
          FeedbackProvider,
          null,
          createElement(WritingDeskProvider, {
            ...slot,
            children: createElement(
              'aside',
              { className: 'u2' },
              createElement(WritingU2),
            ),
          }),
        ),
      );
    });
    await settle();
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    Reflect.deleteProperty(window, 'hairuiboCodex');
    Reflect.deleteProperty(window, 'hairuiboGemini');
    vi.unstubAllGlobals();
  });

  it('places + creation button inside .u2-head .u2-title without AI 写作 label and disables it in read-only mode', async () => {
    await mount({ readOnly: false });
    const titleBar = host.querySelector('.u2-head .u2-title');
    const createBtn = titleBar?.querySelector<HTMLButtonElement>(
      '[data-od-id="writing-create-work"]',
    );
    expect(createBtn).not.toBeNull();
    expect(createBtn?.getAttribute('aria-label')).toContain('新建作品或 AI 创作');
    expect(titleBar?.textContent).not.toContain('AI 写作');
    expect(host.querySelector('[data-od-id="add-work"]')).toBeNull();
    expect(createBtn?.disabled).toBe(false);

    await act(async () => root.unmount());
    root = createRoot(host);
    await mount({ readOnly: true });
    expect(
      host.querySelector<HTMLButtonElement>('[data-od-id="writing-create-work"]')?.disabled,
    ).toBe(true);
  });

  it('switches between 自主创作 and AI 创作 inside the unified dialog and shows 11 grouped asset modules', async () => {
    await mount({ codexStatus: 'ready', geminiStatus: 'ready' });
    await press(host.querySelector('[data-od-id="writing-create-work"]'));
    await settle();

    const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector('[data-od-id="manual-create-form"]')).not.toBeNull();

    await press(dialog?.querySelector('[data-od-id="create-mode-ai"]'));
    await settle();

    expect(AI_WRITING_SECTION_GROUPS).toHaveLength(4);

    const checkboxes = [...dialog!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    const selectAllBtn = dialog?.querySelector<HTMLButtonElement>('[data-od-id="ai-scope-all"]');
    expect(checkboxes).toHaveLength(11);
    expect(checkboxes.every((box) => box.checked)).toBe(true);
    expect(dialog?.querySelector('[data-od-id="ai-scope-count"]')?.textContent).toContain('11/11');
    expect(selectAllBtn?.textContent).toBe('取消全选');
    expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('true');

    const noImageBanner = dialog?.querySelector('[data-od-id="ai-writing-no-image-note"]');
    expect(noImageBanner).not.toBeNull();
    expect(noImageBanner?.textContent).toContain('不会生成任何图片');

    // Clicking select-all while everything is checked deselects all (11/11 -> 0/11), and clicking again restores 11/11.
    await press(selectAllBtn);
    await settle();
    expect(dialog?.querySelector('[data-od-id="ai-scope-count"]')?.textContent).toContain('0/11');
    expect(checkboxes.every((box) => !box.checked)).toBe(true);
    expect(selectAllBtn?.textContent).toBe('全选全部资产');
    expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('false');

    await press(selectAllBtn);
    await settle();
    expect(dialog?.querySelector('[data-od-id="ai-scope-count"]')?.textContent).toContain('11/11');
    expect(checkboxes.every((box) => box.checked)).toBe(true);
    expect(selectAllBtn?.textContent).toBe('取消全选');

    await press(dialog?.querySelector('[data-od-id="ai-scope-core"]'));
    await settle();
    expect(dialog?.querySelector('[data-od-id="ai-scope-count"]')?.textContent).toContain('5/11');
    expect(checkboxes.filter((box) => box.checked)).toHaveLength(5);
    expect(selectAllBtn?.textContent).toBe('全选全部资产');

    await press(selectAllBtn);
    await settle();
    expect(dialog?.querySelector('[data-od-id="ai-scope-count"]')?.textContent).toContain('11/11');
    expect(checkboxes.every((box) => box.checked)).toBe(true);
  });

  it('validates mandatory category & direction in AI 创作, creates the work with selected category, and dispatches autoSend=true', async () => {
    await mount({ codexStatus: 'ready', geminiStatus: 'ready' });
    const events: CustomEvent[] = [];
    const onCompose = (e: Event): void => {
      events.push(e as CustomEvent);
    };
    window.addEventListener('hairuibo:assistant:compose', onCompose);

    try {
      await press(host.querySelector('[data-od-id="writing-create-work"]'));
      await settle();

      const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
      expect(dialog).not.toBeNull();
      await press(dialog?.querySelector('[data-od-id="create-mode-ai"]'));
      await settle();

      // Validation blocks empty submit.
      await press(dialog?.querySelector('[data-od-id="ai-writing-submit"]'));
      expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('请填写新作品名称');
      expect(fake.api.createWork).not.toHaveBeenCalled();

      await typeInto(document.querySelector('#ai-writing-title'), '雪夜回响');
      await press(dialog?.querySelector('[data-od-id="ai-writing-submit"]'));
      expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('短剧或电影');
      expect(fake.api.createWork).not.toHaveBeenCalled();

      await press(dialog?.querySelector('[data-od-id="create-cat-movie"]'));
      await press(dialog?.querySelector('[data-od-id="ai-writing-submit"]'));
      expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('创作方向');

      await typeInto(
        document.querySelector('#ai-writing-premise'),
        '暴雪夜列车停靠荒村，乘客各自隐瞒十年前同一桩失踪案',
      );
      await press(dialog?.querySelector('[data-od-id="ai-provider-gemini"]'));
      await press(dialog?.querySelector('[data-od-id="ai-writing-submit"]'));
      await settle(6);

      expect(fake.api.createWork).toHaveBeenCalledWith({
        projectId: 'p-1',
        title: '雪夜回响',
        category: 'MOVIE',
      });
      expect(events).toHaveLength(1);
      expect(events[0]?.detail).toEqual(
        expect.objectContaining({
          projectId: 'p-1',
          provider: 'gemini',
          autoSend: true,
        }),
      );
      expect(events[0]?.detail.text).toContain('storyId: story-1');
      expect(events[0]?.detail.text).toContain('暴雪夜列车停靠荒村');
      expect(events[0]?.detail.text).toContain('严禁生成');
      expect(document.querySelector('[data-od-id="work-create-dialog"]')).toBeNull();
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', onCompose);
    }
  });

  it('safely prefills without interrupting when selected AI is actively running or prefill button is used', async () => {
    await mount({ codexStatus: 'running', geminiStatus: 'ready' });
    const events: CustomEvent[] = [];
    const onCompose = (e: Event): void => {
      events.push(e as CustomEvent);
    };
    window.addEventListener('hairuibo:assistant:compose', onCompose);

    try {
      await press(host.querySelector('[data-od-id="writing-create-work"]'));
      await settle();
      await press(document.querySelector('[data-od-id="create-mode-ai"]'));
      await settle();

      // Notice pickInitialProvider defaults to idle Antigravity when Codex is busy!
      const geminiCard = document.querySelector<HTMLButtonElement>(
        '[data-od-id="ai-provider-gemini"]',
      );
      expect(geminiCard?.getAttribute('aria-checked')).toBe('true');

      // Explicitly switch to busy Codex: clicking submit must set autoSend=false to protect active run.
      await press(document.querySelector('[data-od-id="ai-provider-codex"]'));
      await settle();
      expect(document.querySelector('.ai-writing-busy-note')).not.toBeNull();

      await typeInto(document.querySelector('#ai-writing-title'), '静默任务');
      await press(document.querySelector('[data-od-id="create-cat-short-drama"]'));
      await typeInto(document.querySelector('#ai-writing-premise'), '双线叙事刑侦短剧');
      await press(document.querySelector('[data-od-id="ai-writing-submit"]'));
      await settle(6);

      expect(events).toHaveLength(1);
      expect(events[0]?.detail.provider).toBe('codex');
      expect(events[0]?.detail.autoSend).toBe(false);
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', onCompose);
    }
  });

  it('saves optional basic info in 自主创作 mode and enforces selecting 电影 or 短剧', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="writing-create-work"]'));
    await settle();

    const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
    expect(dialog?.textContent).not.toContain('自主创建新作品，或确定方向后');
    expect(dialog?.textContent).not.toContain('仅「作品名称」与「作品类型（短剧 / 电影）」为必填项');
    await typeInto(document.querySelector('#work-create-title'), '深海孤灯');
    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('短剧或电影');
    expect(fake.api.createWork).not.toHaveBeenCalled();

    await press(dialog?.querySelector('[data-od-id="create-cat-movie"]'));
    expect(dialog?.querySelector('[data-od-id="manual-movie-structure"]')?.textContent).toContain(
      '单部成片结构',
    );
    await typeInto(document.querySelector('#work-create-synopsis'), '一艘深海科考艇的七十二小时');
    await typeInto(document.querySelector('#work-create-genre'), '科幻悬疑');
    await typeInto(document.querySelector('#work-create-audience'), '院线硬核科幻观众');
    await typeInto(document.querySelector('#work-create-minutes'), '110');
    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    await settle(6);

    expect(fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '深海孤灯',
      category: 'MOVIE',
    });
    expect(fake.api.updateStory).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p-1',
        storyId: 'story-1',
        genre: '科幻悬疑',
        synopsis: '一艘深海科考艇的七十二小时',
      }),
    );
    expect(fake.api.setStoryProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p-1',
        storyId: 'story-1',
        targetAudience: '院线硬核科幻观众',
        targetDurationMinutes: 110,
      }),
    );
    expect(document.querySelector('[data-od-id="work-create-dialog"]')).toBeNull();
  });

  it('creates part 1 of a work pack inside both 自主创作 and AI 创作 without part-count limit', async () => {
    await mount({ codexStatus: 'ready', geminiStatus: 'ready' });
    await press(host.querySelector('[data-od-id="writing-create-work"]'));
    await settle();

    const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
    expect(dialog).not.toBeNull();
    // Fused into 自主创作 / AI 创作: right-side pack count placeholder is disabled until 创建合集 is chosen; category lock rule moved to hover ? tooltip.
    expect(dialog?.querySelector('[data-od-id="create-mode-pack"]')).toBeNull();
    expect(dialog?.querySelector('.work-create-cat-hint')).toBeNull();
    expect(dialog?.querySelector('[data-od-id="work-create-cat-help"]')?.textContent).toContain('创建后即锁定');
    const countInput = document.querySelector<HTMLInputElement>('#work-create-pack-count');
    expect(countInput).not.toBeNull();
    expect(countInput?.disabled).toBe(true);
    await press(dialog?.querySelector('[data-od-id="create-scope-pack"]'));
    await settle();
    expect(countInput?.disabled).toBe(false);
    expect(countInput?.getAttribute('max')).toBeNull();

    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('合集名称');

    await typeInto(document.querySelector('#work-create-title'), '雾港夜航');
    await press(dialog?.querySelector('[data-od-id="create-cat-short-drama"]'));
    await typeInto(dialog?.querySelector('[data-od-id="work-create-part-subtitle"]'), '潮起');
    await typeInto(document.querySelector('#work-create-genre'), '悬疑推理');
    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    await settle(6);

    expect(fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '雾港夜航：第 1 部 · 潮起',
      category: 'SHORT_DRAMA',
    });
    expect(fake.api.updateStory).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-1', genre: '悬疑推理' }),
    );
    expect(document.querySelector('[data-od-id="work-create-dialog"]')).toBeNull();

    // Also supported in AI 创作 mode, including optional pack count > 1.
    const events: CustomEvent[] = [];
    const onCompose = (e: Event): void => {
      events.push(e as CustomEvent);
    };
    window.addEventListener('hairuibo:assistant:compose', onCompose);
    try {
      await press(host.querySelector('[data-od-id="writing-create-work"]'));
      await settle();
      const d2 = document.querySelector('[data-od-id="work-create-dialog"]');
      await press(d2?.querySelector('[data-od-id="create-mode-ai"]'));
      await press(d2?.querySelector('[data-od-id="create-scope-pack"]'));
      await typeInto(document.querySelector('#ai-writing-title'), '星尘纪');
      await typeInto(document.querySelector('#work-create-pack-count'), '3');
      await press(d2?.querySelector('[data-od-id="create-cat-movie"]'));
      await typeInto(document.querySelector('#ai-writing-premise'), '太阳帆船穿越小行星带');
      await press(d2?.querySelector('[data-od-id="ai-writing-submit"]'));
      await settle(8);

      expect(fake.api.createWork).toHaveBeenCalledWith({
        projectId: 'p-1',
        title: '星尘纪：第 1 部',
        category: 'MOVIE',
      });
      expect(fake.api.createWork).toHaveBeenCalledWith({
        projectId: 'p-1',
        title: '星尘纪：第 2 部',
        category: 'MOVIE',
      });
      expect(fake.api.createWork).toHaveBeenCalledWith({
        projectId: 'p-1',
        title: '星尘纪：第 3 部',
        category: 'MOVIE',
      });
      expect(events).toHaveLength(1);
      expect(events[0]?.detail.text).toContain('《星尘纪》');
      expect(events[0]?.detail.text).toContain('共 3 部');
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', onCompose);
    }
  });

  it('shows + inside an open pack without 创建合集 option and allows adding parts beyond 20', async () => {
    await mount({
      seed: (f) => {
        f.seedWork('四时巡记：第25部·冬至', 'MOVIE');
      },
    });
    await press(host.querySelector('[data-od-id="work-package"]'));
    await settle();

    const addInsidePack = host.querySelector<HTMLButtonElement>('[data-od-id="writing-create-work"]');
    expect(addInsidePack).not.toBeNull();
    await press(addInsidePack);
    await settle();

    const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector('[data-od-id="create-scope-pack"]')).toBeNull();
    expect(dialog?.querySelector('#work-create-pack-count')).toBeNull();
    expect(dialog?.querySelector('[data-od-id="active-pack-context"]')?.textContent).toContain('四时巡记');

    const ordinalInput = dialog?.querySelector<HTMLInputElement>('#work-create-part-ordinal');
    expect(ordinalInput?.value).toBe('26');
    expect(ordinalInput?.getAttribute('max')).toBeNull();

    await typeInto(document.querySelector('#work-create-title'), '大寒');
    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    await settle(6);

    expect(fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '四时巡记：第 26 部 · 大寒',
      category: 'MOVIE',
    });
    expect(document.querySelector('[data-od-id="work-create-dialog"]')).toBeNull();
  });

  it('portals + into .u2-arc-bay-actions and omits redundant .u2-head/.u2-label when arc slot exists', async () => {
    const slotHost = document.createElement('div');
    slotHost.className = 'u2-arc-bay-actions';
    host.appendChild(slotHost);
    const fakeLocal = createFakeWritingApi({ projectId: 'p-1' });
    fakeLocal.seedWork('雾港夜航', 'SHORT_DRAMA');
    Object.assign(window, { hairuiboAPI: fakeLocal.api });
    const slot = {
      project,
      readOnly: false,
      active: true,
      subRoute: null,
      navigate: vi.fn(),
    };
    const asideHost = document.createElement('div');
    host.appendChild(asideHost);
    const localRoot = createRoot(asideHost);
    await act(async () => {
      localRoot.render(
        createElement(
          FeedbackProvider,
          null,
          createElement(WritingDeskProvider, {
            ...slot,
            children: createElement(
              U2ArcActionsContext.Provider,
              { value: slotHost },
              createElement('aside', { className: 'u2' }, createElement(WritingU2)),
            ),
          }),
        ),
      );
    });
    await settle();

    expect(slotHost.querySelector('[data-od-id="writing-create-work"]')).not.toBeNull();
    expect(slotHost.querySelector('[data-od-id="writing-create-work"]')?.classList.contains('u2-arc-chip')).toBe(
      true,
    );
    expect(asideHost.querySelector('.u2-head')).toBeNull();
    expect(asideHost.querySelector('.u2-label')).toBeNull();
    expect(asideHost.querySelector('.u2-scroll')?.classList.contains('is-flush')).toBe(true);

    await act(async () => localRoot.unmount());
  });
});

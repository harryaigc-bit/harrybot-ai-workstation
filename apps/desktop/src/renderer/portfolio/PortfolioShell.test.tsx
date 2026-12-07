/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import type { ShellProject } from '../shell/shell-types';
import { byText, press, settle, typeInto } from '../testing/dom-helpers';
import { PortfolioProvider } from './PortfolioProvider';
import { PortfolioU2 } from './PortfolioU2';
import { PortfolioU3 } from './PortfolioU3';
import { createFakePortfolioApi } from './testing/fake-portfolio-api';
import { fakeAssets } from '../work-intro/testing/fake-poster-assets';
import { clearPictureCache } from '../work-intro/use-work-poster';
import { onStructureChanged } from '../shell/structure-events';

vi.mock('../worldmap/WorldMapSurface', () => ({
  WorldMapSurface: () => createElement('div', { 'data-probe': 'world-map' }),
}));

let host: HTMLDivElement;
let root: Root;
const navigate = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  navigate.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'hairuiboPreferences');
});

type Fake = ReturnType<typeof createFakePortfolioApi>;

function install(fake: Fake): void {
  const empty = async (): Promise<{ records: never[] }> => ({ records: [] });
  Object.assign(window, {
    hairuiboAPI: {
      ...fake.api,
      getStory: async () => ({
        story: {
          id: fake.work.id,
          title: '雾港纪事',
          logline: '一句话',
          synopsis: '完整简介',
          genre: '悬疑',
        },
      }),
      getStoryProfile: async () => ({
        storyId: fake.work.id,
        targetEpisodeCount: 8,
        targetDurationMinutes: 90,
      }),
      listActs: async () => ({ acts: [] }),
      getScriptNavigatorItems: async () => ({ items: [] }),
      listSceneCharacterRefs: empty,
      listCharactersByProject: async () => ({ characters: [] }),
      listCharacterRelations: empty,
      listWritingWorld: empty,
      setWritingWorkspaceState: vi.fn(async () => ({ state: {} })),
    },
  });
}

async function mount(fake: Fake, active = true): Promise<void> {
  const project: ShellProject = {
    projectId: fake.project.projectId,
    name: '雾港纪事',
    type: 'SHORT_DRAMA',
    readOnly: fake.project.readOnly,
    sessionId: fake.project.sessionId,
  };
  await act(async () => {
    root.render(
      createElement(
        FeedbackProvider,
        null,
        createElement(PortfolioProvider, {
          project,
          readOnly: project.readOnly,
          active,
          subRoute: null,
          navigate,
          children: createElement('div', null, [
            createElement('aside', { className: 'u2', key: 'u2' }, createElement(PortfolioU2)),
            createElement(
              'main',
              { className: 'u3', key: 'u3' },
              createElement(PortfolioU3, {
                project,
                readOnly: project.readOnly,
                active,
                subRoute: null,
                navigate,
              }),
            ),
          ]),
        }),
      ),
    );
  });
  await settle(10);
}

const u2 = (): Element => host.querySelector('.u2') ?? host;
const u3 = (): Element => host.querySelector('.u3') ?? host;

describe('作品集 in the shell', () => {
  it('cancels a short visit refresh, then loads again only when the project has changed', async () => {
    vi.useFakeTimers();
    try {
      const fake = createFakePortfolioApi({ route: 'PLATFORM' });
      install(fake);
      await mount(fake);
      await mount(fake, false);
      await act(async () => vi.advanceTimersByTime(6000));
      await mount(fake);
      await mount(fake, false);
      await act(async () => vi.advanceTimersByTime(1000));
      expect(fake.portfolio.SOURCE_VERSION).not.toHaveBeenCalled();

      await mount(fake);
      await act(async () => vi.advanceTimersByTime(1000));
      expect(fake.portfolio.SOURCE_VERSION).toHaveBeenCalledTimes(1);
      expect(fake.portfolio.LOAD).toHaveBeenCalledTimes(1);

      fake.portfolio.SOURCE_VERSION.mockResolvedValue('1:1');
      await mount(fake, false);
      await act(async () => vi.advanceTimersByTime(6000));
      await mount(fake);
      await act(async () => vi.advanceTimersByTime(1000));
      expect(fake.portfolio.LOAD).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts at 功能 with the two independent platforms and 创意广告 coming soon', async () => {
    const fake = createFakePortfolioApi({ route: 'PLATFORM' });
    install(fake);
    await mount(fake);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('作品集');
    expect(u2().textContent).toContain('电影台');
    expect(u2().textContent).toContain('短剧台');
    expect(u2().textContent).toContain('即将上线');
    expect(u2().querySelector('.u2-foot')).toBeNull();
    expect(u3().textContent).toContain('选择电影台或短剧台开始');
  });

  it('a work opens its 作品总览 with the four tabs, and 作品总览 is selected in U2', async () => {
    const fake = createFakePortfolioApi({ route: 'WORK_CONTENT' });
    install(fake);
    await mount(fake);
    expect([...u3().querySelectorAll('.tabs .tab')].map((el) => el.textContent)).toEqual([
      '作品简介',
      '大纲',
      '角色关系图',
      '地图',
    ]);
    expect(u2().querySelector('[data-od-id="work-overview"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(u3().querySelector('[data-od-id="work-intro"]')).not.toBeNull();
    expect(u2().querySelector('.u2-back')?.textContent).toBe(
      fake.work.kind === 'MOVIE' ? '电影台' : '短剧台',
    );

    await press(byText(u3(), '.tab', '地图'));
    expect(u3().querySelector('[data-probe="world-map"]')).not.toBeNull();
    await press(byText(u3(), '.tab', '大纲'));
    expect(u3().querySelector('[data-od-id="work-outline"]')).not.toBeNull();
    expect(
      window.localStorage.getItem(`hairuibo.portfolio.overviewTab.${fake.project.projectId}`),
    ).toBe('outline');
  });

  it('opens the series package in ordinal order and returns to it from work production', async () => {
    const fake = createFakePortfolioApi({ route: 'WORK_LIST' });
    const loaded = await fake.portfolio.LOAD();
    const other = { ...fake.work, id: 'bbbbbbbb-1000-4000-8000-000000000000' };
    fake.portfolio.LOAD.mockResolvedValue({
      ...loaded,
      production: { ...loaded.production, state: { ...fake.business, works: [fake.work, other] } },
      sources: { ...loaded.sources, works: [
        { id: fake.work.id, title: '四时巡记：第07部·立夏修桥', sourceGap: false },
        { id: other.id, title: '四时巡记：第二部·雨水', sourceGap: false },
      ] },
    });
    install(fake);
    await mount(fake);
    expect(u3().querySelector('[data-od-id="pf-wall-pack"]')?.textContent).toContain('共 2 部');
    await press(u2().querySelector('[data-od-id="work-package"]'));
    expect([...u2().querySelectorAll('.nav-row.work .grow')].map((el) => el.textContent))
      .toEqual(['第二部·雨水', '第七部·立夏修桥']);
    expect([...u3().querySelectorAll('.pf-wall-card strong')].map((el) => el.textContent))
      .toEqual(['第02部·雨水', '第07部·立夏修桥']);
    await typeInto(u3().querySelector('input[aria-label="搜索作品"]'), '修桥');
    expect(u3().querySelectorAll('.pf-wall-card')).toHaveLength(1);
    expect(u3().querySelector('.pf-wall-card footer')).toBeNull();
    await press(u3().querySelector('.pf-wall-card-open'));
    expect(u2().querySelector('[data-od-id="work-overview"]')).not.toBeNull();
    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('四时巡记');
  });

  it('adds a work through U3 + entry with the unified creation dialog', async () => {
    const fake = createFakePortfolioApi({ route: 'WORK_LIST' });
    install(fake);
    await mount(fake);
    expect(u2().querySelector('[data-od-id="add-work"]')).toBeNull();
    await press(u3().querySelector('[data-od-id="pf-wall-add-work"]'));
    await settle();
    await typeInto(document.querySelector('#work-create-title'), '新作品');
    await press(document.querySelector('[data-od-id="manual-create-submit"]'));
    await settle();
    // the 作品集 creates works through the one creation entry (work:create), never through a portfolio command
    expect(fake.api.createWork).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '新作品',
        category: expect.stringMatching(/MOVIE|SHORT_DRAMA/),
      }),
    );
    expect(fake.portfolio.MUTATE).not.toHaveBeenCalled();
  });

  it('hides 创建合集 when adding via U3 + inside an active pack in portfolio series wall', async () => {
    const fake = createFakePortfolioApi({ route: 'WORK_LIST' });
    const loaded = await fake.portfolio.LOAD();
    const other = { ...fake.work, id: 'work-2' };
    fake.portfolio.LOAD.mockResolvedValue({
      ...loaded,
      production: { ...loaded.production, state: { ...fake.business, works: [fake.work, other] } },
      sources: {
        ...loaded.sources,
        works: [
          { id: fake.work.id, title: '四时巡记：第07部·立夏修桥', sourceGap: false },
          { id: other.id, title: '四时巡记：第二部·雨水', sourceGap: false },
        ],
      },
    });
    install(fake);
    await mount(fake);
    await press(u2().querySelector('[data-od-id="work-package"]'));
    await press(u3().querySelector('[data-od-id="pf-wall-add-work"]'));
    await settle();

    const dialog = document.querySelector('[data-od-id="work-create-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector('[data-od-id="create-scope-pack"]')).toBeNull();
    expect(dialog?.querySelector<HTMLInputElement>('#work-create-part-ordinal')?.value).toBe('8');

    await typeInto(document.querySelector('#work-create-title'), '秋分');
    await press(dialog?.querySelector('[data-od-id="manual-create-submit"]'));
    await settle();

    expect(fake.api.createWork).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '四时巡记：第 8 部 · 秋分',
      }),
    );
  });

  it('cannot add anything in a read-only project and says so', async () => {
    const fake = createFakePortfolioApi({ route: 'WORK_LIST', readOnly: true });
    install(fake);
    await mount(fake);
    expect(u2().querySelector('[data-od-id="add-work"]')).toBeNull();
    const add = u3().querySelector<HTMLButtonElement>('[data-od-id="pf-wall-add-work"]');
    expect(add?.disabled).toBe(true);
    expect(add?.title).toContain('只读');
    expect(u3().textContent).toContain('项目只读');
  });
});

describe('作品集电影制作页', () => {
  it('shows video generation and the scene shot strip without a video position selector', async () => {
    const fake = createFakePortfolioApi({ route: 'PRODUCTION' });
    install(fake);
    await mount(fake);
    const text = u3().textContent ?? '';
    expect(text).toContain('生成视频');
    expect(text).toContain('本场镜头带');
    expect(u3().querySelector('select[aria-label="视频位置"]')).toBeNull();
  });
});

describe('作品集 work rows: the 写作台 row form, and right-click 删除作品', () => {
  const assessment = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    storyId: 'w',
    title: 't',
    inPortfolio: true,
    collectionId: 'col-1',
    acts: 2,
    scenes: 5,
    characters: 0,
    libraryEntries: 0,
    content: {},
    ...over,
  });
  const setup = async (
    options: { readOnly?: boolean; check?: Record<string, unknown>; withPoster?: boolean } = {},
  ) => {
    clearPictureCache();
    URL.createObjectURL = vi.fn(() => 'blob:work-poster');
    URL.revokeObjectURL = vi.fn();
    const fake = createFakePortfolioApi({
      route: 'WORK_LIST',
      readOnly: options.readOnly === true,
    });
    install(fake);
    const assets = fakeAssets();
    if (options.withPoster) assets.withPoster(fake.work.id);
    const checkWorkDelete = vi.fn(async () => assessment(options.check));
    const deleteWork = vi.fn(async () => assessment());
    Object.assign(window.hairuiboAPI, { ...assets.api, checkWorkDelete, deleteWork });
    await mount(fake);
    return { fake, checkWorkDelete, deleteWork };
  };
  const row = (fake: Fake): Element =>
    u2().querySelector(`[data-od-id="work-${fake.work.id}"]`) as Element;
  const rightClick = (element: Element): Promise<void> =>
    act(async () => {
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });

  it('a work row is a thumbnail square plus the name: no folder icon, count, arrow or type label', async () => {
    const { fake } = await setup();
    const item = row(fake);
    expect(item.classList.contains('work')).toBe(true);
    expect(item.querySelector('.cover')?.textContent).toBe('作');
    expect(item.querySelector('.grow')?.textContent).toContain('作品');
    expect(item.querySelector('.sub')).toBeNull();
    expect(item.querySelector('svg')).toBeNull();
    expect(item.textContent).not.toMatch(/电影|短剧/u);
  });

  it('shows the work’s poster in the row when it has one', async () => {
    const { fake } = await setup({ withPoster: true });
    await settle(8);
    expect(row(fake).querySelector('.cover img')?.getAttribute('src')).toBe('blob:work-poster');
  });

  it('right-click offers the same three entries as the 写作台 and the 角色库: 打开 · 重命名 · 删除作品…', async () => {
    const { fake } = await setup();
    await rightClick(row(fake));
    expect([...document.querySelectorAll('.menu button')].map((el) => el.textContent)).toEqual([
      '打开',
      '重命名',
      '删除作品…',
    ]);
  });

  it('right-click offers 删除作品, checks the impact, warns, and deletes only after the confirmation', async () => {
    const { fake, checkWorkDelete, deleteWork } = await setup();
    const heard: unknown[] = [];
    const stop = onStructureChanged((change) => heard.push(change));
    await rightClick(row(fake));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    expect(checkWorkDelete).toHaveBeenCalledWith({
      projectId: fake.project.projectId,
      storyId: fake.work.id,
    });
    const dialog = document.querySelector('.dialog') as Element;
    expect(dialog.textContent).toContain('一起删除');
    expect(dialog.textContent).toContain('2 个幕 / 集');
    expect(dialog.textContent).toContain('5 个场景');
    expect(dialog.textContent).toContain('同名合集');
    expect(dialog.textContent).toContain('无法恢复');
    // Cancel: nothing is deleted
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(deleteWork).not.toHaveBeenCalled();
    // again, and confirm
    await rightClick(row(fake));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await press(byText(document, '.dialog .foot button', '确认删除'));
    await settle();
    expect(deleteWork).toHaveBeenCalledWith({
      projectId: fake.project.projectId,
      storyId: fake.work.id,
      acknowledgeImpact: true,
    });
    // the other modules are told to re-read their lists (the 写作台 and the 角色库 follow)
    expect(heard).toContainEqual(
      expect.objectContaining({ storyId: fake.work.id, scope: 'work', source: 'portfolio' }),
    );
    expect(document.body.textContent).toContain('已删除作品');
    stop();
  });

  it('a work with production content and characters is deleted after the destructive confirmation that lists them', async () => {
    const { fake, deleteWork } = await setup({
      check: {
        content: { timelines: 1, nodes: 3, segments: 2 },
        characters: 2,
        libraryEntries: 4,
      },
    });
    await rightClick(row(fake));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    const dialog = document.querySelector('.dialog') as Element;
    expect(dialog.textContent).toContain('确认删除作品');
    const impact = document.querySelector('[data-od-id="delete-work-impact"]') as Element;
    expect(impact.textContent).toContain('1 个时间线、3 个节点、2 个段');
    expect(impact.textContent).toContain('2 个角色');
    expect(impact.textContent).toContain('4 个条目');
    expect(dialog.textContent).toContain('无法恢复');
    expect(dialog.textContent).not.toContain('知道了');
    // 取消 changes nothing
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(deleteWork).not.toHaveBeenCalled();
    await rightClick(row(fake));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await press(byText(document, '.dialog .foot button', '确认删除'));
    await settle();
    expect(deleteWork).toHaveBeenCalledWith(expect.objectContaining({ acknowledgeImpact: true }));
  });

  it('a read-only project cannot delete a work (the menu entry is disabled)', async () => {
    const { fake } = await setup({ readOnly: true });
    await rightClick(row(fake));
    const entry = byText(document, '.menu button', '删除作品…') as HTMLButtonElement;
    expect(entry.disabled).toBe(true);
  });
});

it.each([true, false])(
  'keeps movie act creation and removal in the outline (has scenes: %s)',
  async (hasScenes) => {
    const fake = createFakePortfolioApi();
    if (hasScenes)
      fake.business.divisions.push({
        ...fake.division,
        kind: 'SCENE',
        id: 'aaaaaaaa-1000-4000-8000-000000000001',
        parentActId: fake.division.id,
      });
    install(fake);
    await mount(fake);
    const legacy = host.querySelector('.pf-legacy-act');
    expect(host.querySelector('[data-od-id="add-division"]')).toBeNull();
    const menu = async (el: Element) => {
      await act(async () => {
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      });
    };
    if (hasScenes) {
      expect(legacy).not.toBeNull();
      await menu(legacy!);
      expect(document.querySelector('.menu')).toBeNull();
    }
    const heading =
      host.querySelector('.pf-act-toggle') ??
      host.querySelector('[data-od-id="division-' + fake.division.id + '"]');
    expect(heading).not.toBeNull();
    await menu(heading!);
    const labels = [...document.querySelectorAll('.menu button')].map(
      (button) => button.textContent,
    );
    expect(labels).toContain('重命名幕');
    expect(labels).toContain('上移');
    expect(labels).toContain('下移');
    expect(labels.some((label) => /删除|移除/.test(label ?? ''))).toBe(false);
  },
);

it('adds a work via U2 + button using CreateWorkDialog', async () => {
  const fake = createFakePortfolioApi({ route: 'WORK_LIST' });
  install(fake);
  await mount(fake);
  await press(u2().querySelector('[data-od-id="pf-u2-add-work"]'));
  await settle();
  await typeInto(document.querySelector('#work-create-title'), '侧面新剧');
  await press(document.querySelector('[data-od-id="manual-create-submit"]'));
  await settle();
  expect(fake.api.createWork).toHaveBeenCalledWith(
    expect.objectContaining({
      title: '侧面新剧',
      category: expect.stringMatching(/MOVIE|SHORT_DRAMA/),
    }),
  );
});

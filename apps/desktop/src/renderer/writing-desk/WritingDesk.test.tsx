/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import type { ShellProject } from '../shell/shell-types';
import { byText, press, settle, typeInto } from '../testing/dom-helpers';
import { WritingDeskProvider } from './WritingDeskProvider';
import { WritingU2 } from './WritingU2';
import { WritingU3 } from './WritingU3';
import { createFakeWritingApi, rejection } from './testing/fake-writing-api';
import { fakeAssets } from '../work-intro/testing/fake-poster-assets';
import { clearPictureCache } from '../work-intro/use-work-poster';

const project: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

let host: HTMLDivElement;
let root: Root;
let fake: ReturnType<typeof createFakeWritingApi>;

async function mount(
  options: { readOnly?: boolean; seed?: (api: typeof fake) => void } = {},
): Promise<void> {
  fake = createFakeWritingApi({ projectId: 'p-1', readOnly: options.readOnly });
  options.seed?.(fake);
  Object.assign(window, { hairuiboAPI: fake.api });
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
          children: createElement('div', { className: 'module-frame' }, [
            createElement('aside', { className: 'u2', key: 'u2' }, createElement(WritingU2)),
            createElement('main', { className: 'u3', key: 'u3' }, createElement(WritingU3)),
          ]),
        }),
      ),
    );
  });
  await settle();
}

const field = (name: string): HTMLInputElement | HTMLTextAreaElement => {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[data-bind="${name}"]`,
  );
  if (!element) throw new Error(`field ${name} not found`);
  return element;
};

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('写作台 work list, header and tabs', () => {
  it('lists the project works with their locked category and selects the first', async () => {
    await mount({
      seed: (f) => {
        f.seedWork('雾港纪事', 'SHORT_DRAMA');
        f.seedWork('潮汐之下');
      },
    });
    const rows = [...host.querySelectorAll('.nav-row.work')];
    expect(rows.map((row) => row.querySelector('.grow')?.textContent)).toEqual([
      '雾港纪事',
      '潮汐之下',
    ]);
    expect(rows[0]?.querySelector('.sub')?.textContent).toBe('短剧');
    // a work without a category is marked as such — it is not a named entry of the other libraries yet
    expect(rows[1]?.querySelector('.sub')?.textContent).toBe('未选类别');
    expect(rows[1]?.querySelector('[data-od-id="work-unlocked"]')).not.toBeNull();
    expect(rows[0]?.querySelector('[data-od-id="work-unlocked"]')).toBeNull();
    expect(rows[0]?.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('.whead h1')?.textContent).toBe('雾港纪事');
    expect([...host.querySelectorAll('.tab')].map((tab) => tab.textContent)).toEqual([
      '作品简介',
      '大纲',
      '剧本',
      '人物',
      '世界观',
      '资料',
      '时间线',
      '统计',
    ]);
  });

  it('opens a 25-work package in ordinal order and keeps full saved work titles', async () => {
    const prefix = '四时巡记';
    const order = Array.from({ length: 25 }, (_, index) => 1 + ((index + 6) * 7) % 25);
    await mount({
      seed: (f) => {
        f.seedWork('独立作品：手记', 'MOVIE');
        for (const part of order) {
          const ordinal = part === 10 ? '十' : String(part).padStart(2, '0');
          f.seedWork(`${prefix}：第${ordinal}部·${part === 7 ? '立夏修桥' : `样稿 ${part}`}`, 'MOVIE');
        }
      },
    });
    const pack = host.querySelector('[data-od-id="work-package"]');
    expect(pack?.textContent).toContain(prefix);
    expect(pack?.textContent).toContain('25');
    const labels = () => [...host.querySelectorAll('.u2 .nav-row.work .grow')].map((row) => row.textContent);
    expect(labels()).toEqual(['独立作品：手记']);
    await press(pack);
    expect(labels()).toHaveLength(25);
    expect(labels()[6]).toBe('第七部·立夏修桥');
    expect(labels()[9]).toBe('第十部·样稿 10');
    expect(labels()[24]).toBe('第二十五部·样稿 25');
    await press(byText(host, '.nav-row.work', '第七部·立夏修桥'));
    expect(host.querySelector('.whead h1')?.textContent).toBe(`${prefix}：第07部·立夏修桥`);
    await press(host.querySelector('.u2-back'));
    expect(labels()).toEqual(['独立作品：手记']);
  });

  it('asks the user to create a work when there are none', async () => {
    await mount();
    expect(host.querySelector('.u2')?.textContent).toContain('还没有作品。');
    expect(host.querySelector('.u3-body')?.textContent).toContain('请选择或新建一个作品');
  });

  it('creates a work with mandatory category through the unified dialog and selects it', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="writing-create-work"]'));
    await settle();
    await typeInto(document.querySelector('#work-create-title'), '  潮汐之下  ');
    // Mandatory category enforcement before submit
    await press(document.querySelector('[data-od-id="manual-create-submit"]'));
    expect(document.querySelector('.dialog')?.textContent).toContain('短剧或电影');
    expect(fake.api.createWork).not.toHaveBeenCalled();

    await press(document.querySelector('[data-od-id="create-cat-short-drama"]'));
    await press(document.querySelector('[data-od-id="manual-create-submit"]'));
    await settle();
    expect(fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '潮汐之下',
      category: 'SHORT_DRAMA',
    });
    expect(host.querySelector('.nav-row.work[aria-selected="true"] .grow')?.textContent).toBe(
      '潮汐之下',
    );
    expect(host.querySelector('.nav-row.work[aria-selected="true"] .sub')?.textContent).toBe('短剧');
    expect(host.querySelector('.catbox')?.textContent).toContain('已锁定');
    expect(document.body.textContent).toContain('已创建短剧《潮汐之下》');
  });

  it('keeps the dialog open and explains a refused work name', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="writing-create-work"]'));
    await settle();
    await press(document.querySelector('[data-od-id="manual-create-submit"]'));
    expect(document.querySelector('.dialog')?.textContent).toContain('请填写作品名称。');
    expect(fake.api.createWork).not.toHaveBeenCalled();
  });

  it('locks the category once after confirmation without verbose binding tags', async () => {
    await mount({ seed: (f) => void f.seedWork('潮汐之下') });
    expect(host.querySelector<HTMLButtonElement>('[data-cat="MOVIE"]')?.disabled).toBe(false);
    await press(host.querySelector('[data-cat="MOVIE"]'));
    const dialog = (): Element | null => document.querySelector('[data-od-id="confirm-dialog"]');
    expect(dialog()?.textContent).toContain('将《潮汐之下》设为「电影」？');
    expect(dialog()?.textContent).toContain('首次确认后将锁定，不能再修改');
    await press(byText(document, '.dialog .foot button', '确认并锁定'));
    await settle();
    expect(fake.api.setWorkCategory).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      category: 'MOVIE',
    });
    expect(host.querySelector('.whead')?.textContent).not.toContain('角色库合集 ·');
    expect(host.querySelector('.whead')?.textContent).not.toContain('三者名称保持同步');
    expect(host.querySelector('.catbox')?.textContent).toContain('已锁定');
    expect(
      [...host.querySelectorAll('.catbox button')].every(
        (button) => (button as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    expect(host.querySelector('.nav-row.work .sub')?.textContent).toBe('电影');
  });

  it('shows the main-process refusal when the collection name is already taken', async () => {
    await mount({
      seed: (f) => {
        f.seedWork('重名', 'MOVIE');
        f.seedWork('重名');
      },
    });
    await press([...host.querySelectorAll('.nav-row.work')][1] ?? null);
    await press(host.querySelector('[data-cat="SHORT_DRAMA"]'));
    await press(byText(document, '.dialog .foot button', '确认并锁定'));
    await settle();
    expect(document.querySelector('[data-od-id="confirm-dialog"]')?.textContent).toContain(
      '角色库中已有同名合集',
    );
    expect(host.querySelector('.catbox')?.textContent).toContain('首次选择后锁定');
  });

  it('remembers the tab per work on this device and restores it', async () => {
    await mount({ seed: (f) => void f.seedWork('潮汐之下') });
    await press(host.querySelector('.tab[data-v="script"]'));
    expect(fake.api.setWritingWorkspaceState).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      state: { tab: 'script' },
    });
    expect(host.querySelector('[data-od-id="script-editor"]')).not.toBeNull();
    expect(host.querySelector('[data-od-id="script-toolbar"]')).not.toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    const kept = fake.workspace;
    await mount({
      seed: (f) => {
        f.seedWork('潮汐之下');
        f.workspace.set('story-1', kept.get('story-1') ?? {});
      },
    });
    expect(host.querySelector('.tab[aria-selected="true"]')?.textContent).toBe('剧本');
  });
});

describe('作品简介 tab (the unified page, 写作台 entrance)', () => {
  const seedStory = (f: typeof fake): void => {
    f.seedWork('雾港纪事', 'SHORT_DRAMA', { logline: '一句话。', genre: '悬疑', synopsis: '梗概' });
    f.profiles.set('story-1', {
      storyId: 'story-1',
      theme: '真相',
      coreConflict: '身世',
      targetDurationMinutes: 90,
      targetEpisodeCount: 12,
      targetAudience: '成年观众',
      updatedAt: '2026-10-20T00:00:00.000Z',
    });
  };

  it('loads the real story and profile into the approved fields', async () => {
    await mount({ seed: seedStory });
    expect(field('story|title').value).toBe('雾港纪事');
    // the Logline is not part of the page any more (its stored value is left alone)
    expect(host.querySelector('[data-bind="logline"]')).toBeNull();
    expect(host.textContent).not.toContain('Logline');
    expect(field('genre').value).toBe('悬疑');
    expect(field('tone').value).toBe('');
    expect(field('synopsis').value).toBe('梗概');
    expect(field('theme').value).toBe('真相');
    expect(field('conflict').value).toBe('身世');
    expect(field('minutes').value).toBe('90');
    expect(field('episodes').value).toBe('12');
    expect(field('audience').value).toBe('成年观众');
    // the same page the 作品集 shows: poster + the story modules, no lock notice, no 在写作台修改 (already here)
    expect(host.querySelector('[data-od-id="work-intro"] .intro .poster')).not.toBeNull();
    expect(host.textContent).not.toContain('作品简介来自写作台');
    expect(host.querySelector('[data-od-id="open-in-writing"]')).toBeNull();
  });

  it('autosaves a changed column a moment after typing and clears it with null', async () => {
    await mount({ seed: seedStory });
    vi.useFakeTimers();
    await typeInto(field('synopsis'), '新的梗概');
    expect(fake.api.updateStory).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.updateStory).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      synopsis: '新的梗概',
    });
    await typeInto(field('genre'), '');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.updateStory).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      genre: null,
    });
    expect(fake.stories.get('story-1')?.genre).toBeNull();
  });

  it('saves immediately on blur and never writes unchanged text', async () => {
    await mount({ seed: seedStory });
    await typeInto(field('tone'), '冷峻');
    await act(async () => {
      field('tone').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    expect(fake.api.updateStory).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      tone: '冷峻',
    });
    fake.api.updateStory.mockClear();
    await act(async () => {
      field('genre').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(fake.api.updateStory).not.toHaveBeenCalled();
  });

  it('writes the profile fields through the profile service as integers', async () => {
    await mount({ seed: seedStory });
    vi.useFakeTimers();
    await typeInto(field('theme'), '救赎');
    await typeInto(field('minutes'), '120');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.setStoryProfile).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      theme: '救赎',
    });
    expect(fake.api.setStoryProfile).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      targetDurationMinutes: 120,
    });
    expect(fake.profiles.get('story-1')?.targetDurationMinutes).toBe(120);
  });

  it('never writes an invalid number and says why', async () => {
    await mount({ seed: seedStory });
    vi.useFakeTimers();
    await typeInto(field('episodes'), '0');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(host.textContent).toContain('请填写 1 到 10000 之间的整数（集）。');
    expect(fake.api.setStoryProfile).not.toHaveBeenCalled();
    await typeInto(field('episodes'), '');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.setStoryProfile).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      targetEpisodeCount: null,
    });
  });

  it('renames through the work service on blur and restores an empty title', async () => {
    await mount({ seed: seedStory });
    await typeInto(field('story|title'), '雾港纪事（修订）');
    await act(async () => {
      field('story|title').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    expect(fake.api.renameWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      title: '雾港纪事（修订）',
    });
    expect(host.querySelector('.whead h1')?.textContent).toBe('雾港纪事（修订）');
    expect(host.querySelector('.nav-row.work .grow')?.textContent).toBe('雾港纪事（修订）');
    fake.api.renameWork.mockClear();
    await typeInto(field('story|title'), '   ');
    await act(async () => {
      field('story|title').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(fake.api.renameWork).not.toHaveBeenCalled();
    expect(field('story|title').value).toBe('雾港纪事（修订）');
    expect(document.body.textContent).toContain('名称不能为空，已恢复为原名称');
  });

  it('restores the title with Escape and ignores keys during IME composition', async () => {
    await mount({ seed: seedStory });
    await typeInto(field('story|title'), '临时名称');
    await act(async () => {
      field('story|title').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }),
      );
    });
    expect(fake.api.renameWork).not.toHaveBeenCalled();
    await act(async () => {
      field('story|title').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(field('story|title').value).toBe('雾港纪事');
  });

  it('shows the real save outcome: saving while a write runs, failure when it is refused', async () => {
    await mount({ seed: seedStory });
    expect(host.querySelector('#save')?.textContent).toBe('已自动保存');
    let release: () => void = () => undefined;
    fake.api.updateStory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ id: 'story-1' } as never);
        }),
    );
    await typeInto(field('tone'), '冷峻');
    await act(async () => {
      field('tone').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(host.querySelector('#save')?.textContent).toBe('保存中…');
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await settle();
    expect(host.querySelector('#save')?.textContent).toBe('已自动保存');
    fake.api.updateStory.mockRejectedValueOnce(rejection('STORY_NOT_FOUND', '作品不存在'));
    await typeInto(field('genre'), '爱情');
    await act(async () => {
      field('genre').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    expect(host.querySelector('#save')?.textContent).toBe('保存失败，请重试');
  });

  it('saves pending text when the work is switched or the tab is left', async () => {
    await mount({
      seed: (f) => {
        seedStory(f);
        f.seedWork('潮汐之下');
      },
    });
    await typeInto(field('tone'), '潮湿');
    await press(host.querySelector('.tab[data-v="outline"]'));
    await settle();
    expect(fake.api.updateStory).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      tone: '潮湿',
    });
  });

  it('blocks every write in a read-only project but still remembers the tab', async () => {
    await mount({ readOnly: true, seed: seedStory });
    for (const name of ['story|title', 'genre', 'synopsis', 'theme', 'minutes', 'audience']) {
      expect(field(name).readOnly).toBe(true);
    }
    expect(host.querySelector<HTMLButtonElement>('[data-od-id="writing-create-work"]')?.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('[data-cat="MOVIE"]')?.disabled).toBe(true);
    await press(host.querySelector('.tab[data-v="cast"]'));
    expect(fake.api.setWritingWorkspaceState).toHaveBeenCalled();
    expect(fake.api.updateStory).not.toHaveBeenCalled();
    expect(fake.api.setStoryProfile).not.toHaveBeenCalled();
    expect(fake.api.renameWork).not.toHaveBeenCalled();
  });
});

describe('作品封面 (the uploaded poster is the thumbnail)', () => {
  let blobs = 0;
  beforeEach(() => {
    clearPictureCache();
    URL.createObjectURL = vi.fn(() => `blob:cover-${(blobs += 1)}`);
    URL.revokeObjectURL = vi.fn();
  });
  const covers = (): Element[] => [...host.querySelectorAll('.u2 .nav-row.work .cover')];
  const withPosters = (...stories: string[]) => {
    const assets = fakeAssets();
    return {
      assets,
      seed: (f: typeof fake): void => {
        f.seedWork('雾港纪事', 'SHORT_DRAMA');
        f.seedWork('潮汐之下', 'MOVIE');
        for (const [index, storyId] of stories.entries())
          assets.withPoster(storyId, `a-${index + 1}`);
        Object.assign(f.api, assets.api);
      },
    };
  };

  it('shows the poster in the work list and in the selected work’s header; works without one keep the letter', async () => {
    const { seed } = withPosters('story-1');
    await mount({ seed });
    const [first, second] = covers();
    expect(first?.querySelector('img')?.getAttribute('src')).toMatch(/^blob:cover-/u);
    expect(first?.classList.contains('has-poster')).toBe(true);
    expect(second?.querySelector('img')).toBeNull();
    expect(second?.textContent).toBe('潮');
    // the selected work (the first) shows the poster in its header too
    expect(host.querySelector('.whead .cover.lg img')?.getAttribute('src')).toMatch(
      /^blob:cover-/u,
    );
    // selecting the work without a poster: header falls back to its letter
    await press(host.querySelector('[data-od-id="work-story-2"]'));
    await settle();
    expect(host.querySelector('.whead .cover.lg img')).toBeNull();
    expect(host.querySelector('.whead .cover.lg')?.textContent).toBe('潮');
  });

  it('a poster uploaded from the 作品简介 appears on the work’s list thumbnail and header at once', async () => {
    const { seed, assets } = withPosters();
    await mount({ seed });
    expect(host.querySelector('.whead .cover.lg img')).toBeNull();
    assets.choose({ assetId: 'a-7', type: 'IMAGE' });
    await press(host.querySelector('[data-od-id="work-poster"]'));
    await settle(8);
    expect(covers()[0]?.querySelector('img')).not.toBeNull();
    expect(host.querySelector('.whead .cover.lg img')).not.toBeNull();
    expect(covers()[1]?.querySelector('img')).toBeNull();
  });

  it('a failed poster read leaves the letter, never a broken image', async () => {
    const { seed, assets } = withPosters('story-1');
    await mount({
      seed: (f) => {
        seed(f);
        assets.api.readAssetVersionBytes.mockRejectedValue(new Error('文件不可用'));
      },
    });
    expect(covers()[0]?.querySelector('img')).toBeNull();
    expect(covers()[0]?.textContent).toBe('雾');
  });
});

describe('写作台 work rows: right-click (the same menu as the 角色库 and the 作品集)', () => {
  const rowOf = (title: string): Element => byText(host, '.nav-row.work', title) ?? document.body;
  const rightClick = (element: Element): Promise<void> =>
    act(async () => {
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
  const menu = (): string[] =>
    [...document.querySelectorAll('.menu button')].map((el) => el.textContent ?? '');
  const seed = (f: ReturnType<typeof createFakeWritingApi>): void => {
    f.seedWork('雾港纪事', 'SHORT_DRAMA');
    f.seedWork('潮汐之下');
  };

  it('right-clicking a work row (it did nothing before) opens 打开 · 重命名 · 删除作品…, and 打开 selects it', async () => {
    await mount({ seed });
    await rightClick(rowOf('潮汐之下'));
    expect(menu()).toEqual(['打开', '重命名', '删除作品…']);
    await press(byText(document, '.menu button', '打开'));
    expect(rowOf('潮汐之下').getAttribute('aria-selected')).toBe('true');
  });

  it('deletes only after the warning and a confirmation: cancel keeps it, confirm removes it from the list', async () => {
    await mount({ seed });
    await rightClick(rowOf('潮汐之下'));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    // the impact was checked, nothing deleted, and the warning says what goes together
    expect(fake.api.checkWorkDelete).toHaveBeenCalledOnce();
    expect(fake.api.deleteWork).not.toHaveBeenCalled();
    const warning = document.querySelector('.dialog') as Element;
    expect(warning.textContent).toContain('一起删除');
    expect(warning.textContent).toContain('无法恢复');
    expect(warning.textContent).toContain('该作品目前没有其他内容');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(fake.api.deleteWork).not.toHaveBeenCalled();
    expect(host.textContent).toContain('潮汐之下');
    // again, and confirm
    await rightClick(rowOf('潮汐之下'));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await press(byText(document, '.dialog .foot button', '确认删除'));
    await settle();
    expect(fake.api.deleteWork).toHaveBeenCalledWith(
      expect.objectContaining({ acknowledgeImpact: true }),
    );
    const listed = [...host.querySelectorAll('.nav-row.work')].map((el) => el.textContent ?? '');
    expect(listed.join('|')).not.toContain('潮汐之下');
    expect(listed.join('|')).toContain('雾港纪事');
    expect(document.body.textContent).toContain('已删除作品');
  });

  it('tells the other modules to re-read (the 作品集 and the 角色库 follow a deletion and a rename)', async () => {
    const { onStructureChanged } = await import('../shell/structure-events');
    const heard: unknown[] = [];
    const stop = onStructureChanged((change) => heard.push(change));
    await mount({ seed });
    await rightClick(rowOf('潮汐之下'));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await press(byText(document, '.dialog .foot button', '确认删除'));
    await settle();
    expect(heard).toContainEqual(
      expect.objectContaining({ scope: 'work', source: 'writing', projectId: 'p-1' }),
    );
    stop();
  });

  it('a work with production content and characters is deleted after the destructive confirmation that lists them', async () => {
    await mount({ seed });
    fake.api.checkWorkDelete.mockResolvedValueOnce({
      storyId: 'x',
      title: '雾港纪事',
      inPortfolio: true,
      collectionId: 'c',
      acts: 1,
      scenes: 2,
      characters: 2,
      libraryEntries: 0,
      content: { timelines: 1, nodes: 3, segments: 3 },
    });
    await rightClick(rowOf('雾港纪事'));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    expect(document.querySelector('.dialog')?.textContent).toContain('确认删除作品「雾港纪事」？');
    const impact = document.querySelector('[data-od-id="delete-work-impact"]')?.textContent ?? '';
    expect(impact).toContain('1 个时间线、3 个节点、3 个段');
    expect(impact).toContain('2 个角色');
    expect(impact).toContain('1 个幕 / 集、2 个场景');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(fake.api.deleteWork).not.toHaveBeenCalled();
    await rightClick(rowOf('雾港纪事'));
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await press(byText(document, '.dialog .foot button', '确认删除'));
    await settle();
    expect(fake.api.deleteWork).toHaveBeenCalledWith(
      expect.objectContaining({ acknowledgeImpact: true }),
    );
  });

  it('renames through the same dialog; the list shows the new name', async () => {
    await mount({ seed });
    await rightClick(rowOf('潮汐之下'));
    await press(byText(document, '.menu button', '重命名'));
    await typeInto(document.querySelector('.dialog input'), '潮汐之下 终版');
    await press(byText(document, '.dialog .foot button', '保存'));
    await settle();
    expect(fake.api.renameWork).toHaveBeenCalledWith(
      expect.objectContaining({ title: '潮汐之下 终版' }),
    );
    expect(host.textContent).toContain('潮汐之下 终版');
  });

  it('a read-only project cannot rename or delete (the entries are disabled); 打开 still works', async () => {
    await mount({ readOnly: true, seed });
    await rightClick(rowOf('潮汐之下'));
    const entry = (label: string): HTMLButtonElement =>
      byText(document, '.menu button', label) as HTMLButtonElement;
    expect(entry('重命名').disabled).toBe(true);
    expect(entry('删除作品…').disabled).toBe(true);
    expect(entry('打开').disabled).toBe(false);
  });
});

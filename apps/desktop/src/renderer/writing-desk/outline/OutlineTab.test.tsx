/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { WritingDeskProvider } from '../WritingDeskProvider';
import { WritingU2 } from '../WritingU2';
import { WritingU3 } from '../WritingU3';
import { createFakeWritingApi } from '../testing/fake-writing-api';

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

type Seed = (f: typeof fake) => void;

async function mount(seed: Seed, options: { readOnly?: boolean } = {}): Promise<void> {
  fake = createFakeWritingApi({ projectId: 'p-1', readOnly: options.readOnly });
  seed(fake);
  fake.workspace.set('story-1', { tab: 'outline' });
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
  await settle(6);
}

/** A movie work with two acts: 第一幕 (3 scenes in one sequence) and 第二幕 (empty). */
const standardOutline: Seed = (f) => {
  const work = f.seedWork('潮汐之下', 'MOVIE');
  f.seedOutline(work.storyId, [
    {
      title: '第一幕 · 抵达',
      summary: '林见月回到雾港。',
      scenes: [
        { title: '场 1 · 渡轮站 清晨', location: '渡轮站', timeOfDay: '清晨', summary: '她抵达。' },
        { title: '场 2 · 档案馆 夜' },
        { title: '场 3 · 旧码头 黎明' },
      ],
    },
    { title: '第二幕 · 追查' },
  ]);
};

const card = (title: string): HTMLElement => {
  const found = [...host.querySelectorAll<HTMLElement>('.ob-card')].find((element) =>
    element.querySelector('.ob-t')?.textContent?.includes(title),
  );
  if (!found) throw new Error(`card ${title} not found`);
  return found;
};
const cardTitles = (): (string | null | undefined)[] =>
  [...host.querySelectorAll('.ob-card .ob-t')].map((element) => element.textContent);
const openCard = (title: string): Promise<void> => press(card(title));
const dialogEl = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    callback(0);
    return 0;
  };
  Element.prototype.scrollTo = vi.fn();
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

describe('大纲 board', () => {
  it('shows outline scenes and counts without screenplay completion labels or queries', async () => {
    await mount((f) => {
      standardOutline(f);
      const first = f.scenes[0];
      const second = f.scenes[1];
      f.scriptBlocks.set(first?.id ?? '', [
        { type: 'SCENE_HEADING', text: '1 外景 渡轮站' },
        { type: 'ACTION', text: '浓雾。' },
      ]);
      f.scriptBlocks.set(second?.id ?? '', [{ type: 'SCENE_HEADING', text: '2 内景 档案馆' }]);
    });
    expect(host.querySelector('.ob h1')?.textContent).toBe('潮汐之下 · 故事大纲');
    expect(host.querySelector('.ob > .lead')).toBeNull();
    const units = [...host.querySelectorAll('.ob-unit')];
    expect(units.map((unit) => unit.querySelector('.ob-ut')?.textContent)).toEqual([
      '第一幕 · 抵达',
      '第二幕 · 追查',
    ]);
    expect(units[0]?.querySelector('.ob-uh small')?.textContent).toBe('3 场');
    expect(units[0]?.textContent).toContain('林见月回到雾港。');
    expect(units[1]?.textContent).toContain('暂无概述');
    expect(units[1]?.textContent).toContain('本幕还没有场景，点“新增场”开始。');
    expect(cardTitles()).toEqual(['渡轮站 清晨', '档案馆 夜', '旧码头 黎明']);
    expect(card('渡轮站').querySelector('.tag')?.textContent).toBe('第1场');
    expect(host.querySelectorAll('.ob-st')).toHaveLength(0);
    expect(host.querySelector('.ob')?.textContent).not.toMatch(/已撰写|撰写中|未撰写/);
    expect(host.querySelector('.pnav')?.textContent).not.toMatch(/已撰写|撰写中|未撰写/);
    expect(fake.api.getScriptNavigatorItems).not.toHaveBeenCalled();
    expect(card('渡轮站').querySelector('.ob-meta')?.textContent).toBe('渡轮站 · 清晨');
    expect(card('旧码头').textContent).toContain('未填写地点和时间');
    expect(card('旧码头').textContent).toContain('尚未填写剧情概要');
    expect(card('旧码头').textContent).toContain('未添加出场角色');
    // The navigation tree mirrors the board.
    const nav = [...host.querySelectorAll('.pnav .nav-row')].map((row) => row.textContent);
    expect(nav).toEqual(expect.arrayContaining(['故事大纲', '第一幕 · 抵达', '第二幕 · 追查']));
    expect(host.querySelector('.pnav')?.textContent).toContain('档案馆 夜');
  });

  it('uses 集 for a short drama and 幕/集 before the category is chosen', async () => {
    await mount((f) => {
      const work = f.seedWork('雾港纪事', 'SHORT_DRAMA');
      f.seedOutline(work.storyId, [{ title: '第1集 · 抵达', scenes: [] }]);
    });
    expect(byText(host, '.ob-bar button', '新增集')).not.toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount((f) => void f.seedWork('未定类别'));
    expect(byText(host, '.ob-bar button', '新增幕/集')).not.toBeNull();
    expect(host.querySelector('.ob')?.textContent).toContain('还没有幕');
  });

  it('asks for the category first when adding a unit to an unlocked work', async () => {
    await mount((f) => void f.seedWork('未定类别'));
    await press(byText(host, '.ob-bar button', '新增幕/集'));
    expect(dialogEl()?.textContent).toContain('请先选择作品类别');
    await submit('知道了');
    expect(fake.api.createAct).not.toHaveBeenCalled();
  });
});

describe('大纲 structure', () => {
  it('adds a 幕 with the suggested name and refuses a duplicate name', async () => {
    await mount(standardOutline);
    await press(byText(host, '.ob-bar button', '新增幕'));
    expect((document.querySelector('#fd-t') as HTMLInputElement).value).toBe('第三幕 · 未命名');
    await typeInto(document.querySelector('#fd-t'), '第一幕 · 抵达');
    await submit('创建幕');
    expect(dialogEl()?.textContent).toContain('已有同名的幕，请换一个名称。');
    expect(fake.api.createAct).not.toHaveBeenCalled();
    await typeInto(document.querySelector('#fd-t'), '第三幕 · 对峙');
    await typeInto(document.querySelector('#fd-s'), '真相浮出水面。');
    await submit('创建幕');
    await settle(6);
    expect(fake.api.createAct).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: 'story-1',
      title: '第三幕 · 对峙',
      summary: '真相浮出水面。',
      sortOrder: 2,
    });
    expect(host.querySelectorAll('.ob-unit')).toHaveLength(3);
  });

  it('suggests 第N集 for a short drama', async () => {
    await mount((f) => {
      const work = f.seedWork('雾港纪事', 'SHORT_DRAMA');
      f.seedOutline(work.storyId, [{ title: '第1集 · 抵达', scenes: [] }]);
    });
    await press(byText(host, '.ob-bar button', '新增集'));
    expect((document.querySelector('#fd-t') as HTMLInputElement).value).toBe('第2集 · 未命名');
  });

  it('adds a scene at the end of a 幕 with its number, title, place and time', async () => {
    await mount(standardOutline);
    await press(host.querySelector('.ob-unit [data-ob="addscene"]'));
    expect((document.querySelector('#fd-no') as HTMLInputElement).value).toBe('4');
    await typeInto(document.querySelector('#fd-title'), '雾港医院');
    await typeInto(document.querySelector('#fd-loc'), '医院走廊');
    await typeInto(document.querySelector('#fd-time'), '夜');
    await submit('创建场景');
    await settle(6);
    expect(fake.api.createScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      sequenceId: 'seq-3',
      title: '场 4 · 雾港医院 夜',
      location: '医院走廊',
      timeOfDay: '夜',
      sortOrder: 3,
    });
    expect(cardTitles()).toEqual(['渡轮站 清晨', '档案馆 夜', '旧码头 黎明', '雾港医院 夜']);
    // The new card is opened for editing.
    expect(card('雾港医院').classList.contains('open')).toBe(true);
  });

  it('inserts a scene after another and shifts the later ones within the sequence', async () => {
    await mount(standardOutline);
    await press(host.querySelector('.ob-unit [data-ob="addscene"]'));
    await selectOption(document.querySelector('#fd-pos'), `after:${fake.scenes[0]?.id}`);
    expect(dialogEl()?.textContent).toContain('将放入「序列 1」。');
    await typeInto(document.querySelector('#fd-no'), '9');
    await typeInto(document.querySelector('#fd-title'), '插入的一场');
    await submit('创建场景');
    await settle(6);
    expect(fake.api.createScene).toHaveBeenCalledWith(expect.objectContaining({ sortOrder: 1 }));
    expect(fake.api.updateScene).toHaveBeenCalledWith(
      expect.objectContaining({ sceneId: fake.scenes[1]?.id, sortOrder: 2 }),
    );
    expect(fake.api.updateScene).toHaveBeenCalledWith(
      expect.objectContaining({ sceneId: fake.scenes[2]?.id, sortOrder: 3 }),
    );
    expect(cardTitles()).toEqual(['渡轮站 清晨', '插入的一场', '档案馆 夜', '旧码头 黎明']);
  });

  it('creates the first sequence when a 幕 has none', async () => {
    await mount(standardOutline);
    const second = host.querySelectorAll('.ob-unit')[1];
    await press(second?.querySelector('[data-ob="addscene"]') ?? null);
    await typeInto(document.querySelector('#fd-title'), '第二幕开场');
    await submit('创建场景');
    await settle(6);
    expect(fake.api.createSequence).toHaveBeenCalledWith(
      expect.objectContaining({ title: '序列 1' }),
    );
    expect(cardTitles()).toContain('第二幕开场');
  });

  it('validates the scene title and number before calling the service', async () => {
    await mount(standardOutline);
    await press(host.querySelector('.ob-unit [data-ob="addscene"]'));
    await submit('创建场景');
    expect(dialogEl()?.textContent).toContain('请填写场景标题。');
    await typeInto(document.querySelector('#fd-title'), '新场');
    await typeInto(document.querySelector('#fd-no'), 'x');
    await submit('创建场景');
    expect(dialogEl()?.textContent).toContain('场次编号需要是大于 0 的整数。');
    await typeInto(document.querySelector('#fd-no'), '2');
    await submit('创建场景');
    expect(dialogEl()?.textContent).toContain('场 2 已存在，请换一个场次编号。');
    expect(fake.api.createScene).not.toHaveBeenCalled();
  });

  it('renames a 幕 from its number and name, keeping 第N幕 · 名称', async () => {
    await mount(standardOutline);
    await press(host.querySelector('.ob-unit [data-ob="more"]'));
    await press(byText(document, '.menu button', '重命名幕'));
    expect((document.querySelector('#fd-pre') as HTMLInputElement).value).toBe('第一幕');
    expect((document.querySelector('#fd-t') as HTMLInputElement).value).toBe('抵达');
    await typeInto(document.querySelector('#fd-t'), '回乡');
    await submit('确认');
    await settle(4);
    expect(fake.api.updateAct).toHaveBeenCalledWith({
      projectId: 'p-1',
      actId: 'act-2',
      title: '第一幕 · 回乡',
    });
    expect(host.querySelector('.ob-ut')?.textContent).toBe('第一幕 · 回乡');
  });

  it('removes a 幕 only after the "I understand" check and reports script text is kept', async () => {
    await mount((f) => {
      standardOutline(f);
      f.scriptBlocks.set(f.scenes[0]?.id ?? '', [{ type: 'ACTION', text: '浓雾。' }]);
    });
    await press(host.querySelector('.ob-unit [data-ob="more"]'));
    await press(byText(document, '.menu button', '移除幕'));
    expect(dialogEl()?.textContent).toContain('剧本里的文字不会被删除');
    const confirm = byText(document, '.dialog .foot button', '移除幕') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await press(document.querySelector('.dialog input[type="checkbox"]'));
    expect(confirm.disabled).toBe(false);
    await press(confirm);
    await settle(6);
    expect(fake.api.deleteAct).toHaveBeenCalledWith({
      projectId: 'p-1',
      actId: 'act-2',
      acknowledgeImpact: true,
    });
    expect(host.querySelectorAll('.ob-unit')).toHaveLength(1);
  });

  it('names every library that hangs on the unit before it can be removed, and cancel removes nothing', async () => {
    await mount((f) => {
      standardOutline(f);
      f.impactOverrides.set('act-2', {
        castReferenceCount: 4,
        scriptSceneCount: 2,
        scriptBlockCount: 9,
        writingLinkCount: 3,
        needsConfirmation: true,
        portfolio: {
          inPortfolio: true,
          timelineCount: 1,
          segmentCount: 5,
          bindingCount: 2,
          shotCount: 7,
          resultCount: 1,
        },
      });
    });
    await press(host.querySelector('.ob-unit [data-ob="more"]'));
    await press(byText(document, '.menu button', '移除幕'));
    await settle(4);
    const list = document.querySelector('[data-od-id="unit-impact"]')?.textContent ?? '';
    expect(list).toContain('角色库：4 条角色出场关联');
    expect(list).toContain('剧本：2 场关联了 9 段剧本内容');
    expect(list).toContain('写作台：3 条');
    expect(list).toContain('作品集：这个幕已有制作内容');
    expect(list).toContain('已归档');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(fake.api.deleteAct).not.toHaveBeenCalled();
    expect(host.querySelectorAll('.ob-unit').length).toBeGreaterThan(1);
  });

  it('cannot remove a unit whose impact could not be read', async () => {
    await mount((f) => {
      standardOutline(f);
      f.api.getActImpact.mockRejectedValue(new Error('读取失败'));
    });
    await press(host.querySelector('.ob-unit [data-ob="more"]'));
    await press(byText(document, '.menu button', '移除幕'));
    await settle(4);
    const confirm = byText(document, '.dialog .foot button', '移除幕') as HTMLButtonElement;
    await press(document.querySelector('.dialog input[type="checkbox"]'));
    expect(confirm.disabled).toBe(true);
    expect(dialogEl()?.textContent).toContain('不能移除');
  });

  it('moves a scene within its sequence and says so at the ends', async () => {
    await mount(standardOutline);
    await press(card('档案馆').querySelector('[data-ob="more"]'));
    await press(byText(document, '.menu button', '上移'));
    await settle(6);
    expect(cardTitles()).toEqual(['档案馆 夜', '渡轮站 清晨', '旧码头 黎明']);
    await press(card('档案馆').querySelector('[data-ob="more"]'));
    await press(byText(document, '.menu button', '上移'));
    await settle(4);
    expect(document.body.textContent).toContain('已经是所属序列里的第一场了。');
  });

  it('reorders by dragging within a sequence and refuses to cross sequences', async () => {
    await mount((f) => {
      const work = f.seedWork('潮汐之下', 'MOVIE');
      f.seedOutline(work.storyId, [
        {
          title: '第一幕 · 抵达',
          sequences: [[{ title: '场 1 · 甲' }, { title: '场 2 · 乙' }], [{ title: '场 3 · 丙' }]],
        },
      ]);
    });
    const dragStart = (title: string): Promise<void> =>
      act(async () => {
        const event = new Event('dragstart', {
          bubbles: true,
          cancelable: true,
        }) as unknown as DragEvent;
        Object.defineProperty(event, 'dataTransfer', {
          value: { setData: vi.fn(), effectAllowed: '' },
        });
        card(title).dispatchEvent(event);
      });
    const dropOn = (title: string, clientY: number): Promise<void> =>
      act(async () => {
        const target = card(title);
        target.getBoundingClientRect = () => ({
          left: 0,
          top: 0,
          width: 100,
          height: 40,
          right: 100,
          bottom: 40,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        });
        const over = new Event('dragover', {
          bubbles: true,
          cancelable: true,
        }) as unknown as DragEvent;
        Object.assign(over, { clientX: 10, clientY });
        target.dispatchEvent(over);
        const drop = new Event('drop', { bubbles: true, cancelable: true }) as unknown as DragEvent;
        Object.assign(drop, { clientX: 10, clientY });
        target.dispatchEvent(drop);
      });
    await dragStart('甲');
    await dropOn('乙', 30); // lower half = after 乙 (jsdom has no layout, so the card counts as wide)
    await settle(6);
    expect(cardTitles()).toEqual(['乙', '甲', '丙']);
    fake.api.updateScene.mockClear();
    await dragStart('甲');
    await dropOn('丙', 30); // another sequence
    await settle(4);
    expect(fake.api.updateScene).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('拖拽暂不能跨序列移动，没有做任何改动。');
  });

  it('lets the user confirm a legacy 幕 of a short drama as a 集 without touching its title', async () => {
    await mount((f) => {
      const work = f.seedWork('雾港纪事', 'SHORT_DRAMA');
      f.seedOutline(work.storyId, [
        { title: '第一幕 · 旧结构', metadata: '{"keep":1}', scenes: [] },
      ]);
    });
    expect(host.querySelector('.ob-uh')?.textContent).toContain('旧版「幕」');
    await press(host.querySelector('[data-ob="asep"]'));
    expect(dialogEl()?.textContent).toContain('标题、内容和 id 都不会被改动');
    await submit('按“集”理解');
    await settle(4);
    expect(fake.api.updateAct).toHaveBeenCalledWith({
      projectId: 'p-1',
      actId: 'act-2',
      metadata: '{"keep":1,"ep":true}',
    });
    expect(host.querySelector('.ob-ut')?.textContent).toBe('第一幕 · 旧结构');
    expect(host.querySelector('.ob-uh')?.textContent).toContain('按集理解');
    expect(host.querySelector('[data-ob="asep"]')).toBeNull();
  });
});

describe('大纲 scene card', () => {
  it('opens in place and autosaves place, time and summary with null for empty text', async () => {
    await mount(standardOutline);
    await openCard('渡轮站');
    expect(card('渡轮站').classList.contains('open')).toBe(true);
    vi.useFakeTimers();
    await typeInto(host.querySelector('[data-bind$="-summary"]'), '她在浓雾里抵达雾港。');
    await typeInto(host.querySelector('[data-bind$="-loc"]'), '');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.updateScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: fake.scenes[0]?.id,
      summary: '她在浓雾里抵达雾港。',
    });
    expect(fake.api.updateScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: fake.scenes[0]?.id,
      location: null,
    });
    vi.useRealTimers();
    await settle(4);
    await press(card('渡轮站').querySelector('[data-ob="collapse"]'));
    expect(card('渡轮站').querySelector('.ob-s')?.textContent).toBe('她在浓雾里抵达雾港。');
  });

  it('never saves an empty scene title and restores it', async () => {
    await mount(standardOutline);
    await openCard('渡轮站');
    const title = host.querySelector<HTMLInputElement>('[data-bind$="|t"]');
    await typeInto(title, '   ');
    await act(async () => {
      title?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(title?.value).toBe('场 1 · 渡轮站 清晨');
    expect(document.body.textContent).toContain('名称不能为空，已恢复为原名称');
    expect(fake.api.updateScene).not.toHaveBeenCalledWith(expect.objectContaining({ title: '' }));
  });

  it('reads and saves the scene purpose through the story profile service', async () => {
    await mount((f) => {
      standardOutline(f);
      f.purposes.set(f.scenes[0]?.id ?? '', '建立悬念');
    });
    await openCard('渡轮站');
    await settle(4);
    const goal = host.querySelector<HTMLTextAreaElement>('[data-bind$="-goal"]');
    expect(goal?.value).toBe('建立悬念');
    vi.useFakeTimers();
    await typeInto(goal, '建立悬念并引出钥匙');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(fake.api.setScenePurpose).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: fake.scenes[0]?.id,
      purpose: '建立悬念并引出钥匙',
    });
  });

  it('adds and removes cast from the real character library', async () => {
    await mount((f) => {
      standardOutline(f);
      f.characters.push({ id: 'c-1', name: '林见月' }, { id: 'c-2', name: '陆沉舟' });
      f.sceneRefs.push({ id: 'r-0', sceneId: f.scenes[0]?.id ?? '', characterId: 'c-1' });
    });
    expect(card('渡轮站').querySelector('.ob-cast')?.textContent).toBe('林见月');
    await openCard('渡轮站');
    expect(card('渡轮站').querySelector('.chips')?.textContent).toContain('林见月');
    await press(card('渡轮站').querySelector('[data-act="addcast"]'));
    const options = [...document.querySelectorAll('#fd-c option')].map((o) => o.textContent);
    expect(options).toEqual(['陆沉舟']); // already-present characters are not offered
    await submit('添加');
    await settle(6);
    expect(fake.api.addCharacterToScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: fake.scenes[0]?.id,
      characterId: 'c-2',
    });
    expect(card('渡轮站').querySelector('.chips')?.textContent).toContain('陆沉舟');
    await press(card('渡轮站').querySelector('[aria-label="移除 林见月"]'));
    await settle(6);
    expect(fake.api.removeCharacterFromScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      refId: 'r-0',
    });
    expect(card('渡轮站').querySelector('.chips')?.textContent).not.toContain('林见月');
  });

  it('manages optional Beats: add (type CUSTOM), edit title and content, remove', async () => {
    await mount(standardOutline);
    await openCard('渡轮站');
    const toggle = card('渡轮站').querySelector('[data-ob="beats"]');
    expect(toggle?.textContent).toContain('· 0');
    await press(toggle);
    expect(card('渡轮站').textContent).toContain('还没有 Beat');
    await press(card('渡轮站').querySelector('[data-act="addbeat"]'));
    await settle(6);
    expect(fake.api.createBeat).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: fake.scenes[0]?.id,
      beatType: 'CUSTOM',
      sortOrder: 0,
    });
    expect(card('渡轮站').querySelector('[data-ob="beats"]')?.textContent).toContain('· 1');
    vi.useFakeTimers();
    await typeInto(card('渡轮站').querySelector('input[aria-label="Beat 标题"]'), '汽笛');
    await typeInto(card('渡轮站').querySelector('textarea[aria-label="Beat 内容"]'), '一长两短。');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    vi.useRealTimers();
    const beat = fake.beats[0];
    expect(fake.api.setBeatTitle).toHaveBeenCalledWith({
      projectId: 'p-1',
      beatId: beat?.id,
      title: '汽笛',
    });
    expect(fake.api.updateBeat).toHaveBeenCalledWith({
      projectId: 'p-1',
      beatId: beat?.id,
      content: '一长两短。',
    });
    await press(card('渡轮站').querySelector('[aria-label="移除 Beat"]'));
    await settle(6);
    expect(fake.api.deleteBeat).toHaveBeenCalledWith({ projectId: 'p-1', beatId: beat?.id });
    expect(card('渡轮站').textContent).toContain('还没有 Beat');
  });

  it('removes a scene after confirmation and keeps script text', async () => {
    await mount((f) => {
      standardOutline(f);
      f.scriptBlocks.set(f.scenes[1]?.id ?? '', [
        { type: 'SCENE_HEADING', text: '2' },
        { type: 'ACTION', text: '台灯。' },
      ]);
    });
    await press(card('档案馆').querySelector('[data-ob="more"]'));
    await press(byText(document, '.menu button', '移除场景'));
    expect(dialogEl()?.textContent).toContain('移除大纲场景不会删除剧本里的标题和正文');
    await submit('移除场景');
    await settle(6);
    expect(fake.api.deleteScene).toHaveBeenCalledWith({
      projectId: 'p-1',
      sceneId: expect.any(String),
    });
    expect(cardTitles()).toEqual(['渡轮站 清晨', '旧码头 黎明']);
    expect(document.body.textContent).toContain('已从大纲移除，剧本文字原样保留');
  });

  it('selects from the navigation tree: a scene opens, 故事大纲 closes', async () => {
    await mount(standardOutline);
    await press(
      [...host.querySelectorAll('.pnav .nav-row')].find((row) =>
        row.textContent?.includes('档案馆'),
      ) ?? null,
    );
    expect(card('档案馆').classList.contains('open')).toBe(true);
    await press(host.querySelector('.pnav [data-node="root"]'));
    expect(host.querySelector('.ob-card.open')).toBeNull();
  });

  it('collapses and expands 幕 from the board and the tree', async () => {
    await mount(standardOutline);
    await press(host.querySelector('.ob-uh [data-tg]'));
    expect(host.querySelectorAll('.ob-card')).toHaveLength(0);
    await press(host.querySelector('.ob-uh [data-tg]'));
    expect(host.querySelectorAll('.ob-card')).toHaveLength(3);
    await press(host.querySelector('[aria-label="折叠全部"]'));
    expect(host.querySelectorAll('.ob-card')).toHaveLength(0);
    await press(host.querySelector('[aria-label="展开全部"]'));
    expect(host.querySelectorAll('.ob-card')).toHaveLength(3);
  });

  it('dispatches AI outline completion compose request with autoSend for scenes missing purpose and beats', async () => {
    const dispatched: Array<{ projectId?: string; text?: string; autoSend?: boolean }> = [];
    const listener = (event: Event) => {
      dispatched.push((event as CustomEvent<{ projectId?: string; text?: string; autoSend?: boolean }>).detail);
    };
    window.addEventListener('hairuibo:assistant:compose', listener);
    try {
      await mount(standardOutline);
      await press(host.querySelector('[data-ob="ai-fill-outline"]'));
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0]?.projectId).toBe('p-1');
      expect(dispatched[0]?.autoSend).toBe(true);
      expect(dispatched[0]?.text).toContain('storyId=');
      expect(dispatched[0]?.text).toContain('场景目的');
      expect(dispatched[0]?.text).toContain('节拍');
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', listener);
    }
  });
});

describe('大纲 read-only', () => {
  it('shows everything but disables every write', async () => {
    await mount(standardOutline, { readOnly: true });
    expect(host.querySelectorAll('.ob-card')).toHaveLength(3);
    for (const button of host.querySelectorAll<HTMLButtonElement>(
      '.ob-bar button, [data-ob="addscene"], .ob-add, [data-act="addact"]',
    )) {
      expect(button.disabled).toBe(true);
    }
    expect(card('渡轮站').getAttribute('draggable')).toBe('false');
    await openCard('渡轮站');
    for (const input of host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '.ob-edit input, .ob-edit textarea',
    )) {
      expect(input.readOnly).toBe(true);
    }
    await press(card('渡轮站').querySelector('[data-ob="more"]'));
    expect((byText(document, '.menu button', '移除场景') as HTMLButtonElement).disabled).toBe(true);
    expect(fake.api.updateScene).not.toHaveBeenCalled();
  });
});

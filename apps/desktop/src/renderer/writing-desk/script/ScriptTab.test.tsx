/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { setupDesk } from '../testing/desk-harness';
import type { DeskSeed } from '../testing/desk-harness';
import { placeCaret } from './sheet-dom';

const desk = setupDesk('script');

/** A short drama with two 集 and three scenes in outline order. */
const withOutline: DeskSeed = (fake) => {
  const work = fake.seedWork('雾港纪事', 'SHORT_DRAMA');
  fake.seedOutline(work.storyId, [
    {
      title: '第1集',
      scenes: [
        { title: '场 1 · 渡轮站 清晨', location: '渡轮站', timeOfDay: '清晨' },
        { title: '场 2 · 档案馆 夜' },
      ],
    },
    { title: '第2集', scenes: [{ title: '场 3 · 旧码头' }] },
  ]);
};
const storyIdOf = (): string => desk.fake.works[0]?.storyId ?? '';
const sceneId = (position: number): string => desk.fake.scenes[position]?.id ?? '';

const sheet = (): HTMLElement => {
  const element = desk.host.querySelector<HTMLElement>('#sheet');
  if (!element) throw new Error('no sheet');
  return element;
};
const blockEls = (): HTMLElement[] =>
  Array.from(sheet().children).filter((child): child is HTMLElement =>
    child.classList.contains('blk'),
  );
const texts = (): string[] => blockEls().map((el) => el.textContent);
const navRows = (): string[] =>
  [...desk.host.querySelectorAll('.pnav [data-scene]')].map((row) => row.textContent ?? '');
const exactButton = (label: string): Element | null =>
  [...document.querySelectorAll('.dialog .foot button')].find(
    (button) => button.textContent === label,
  ) ?? null;
const dialogEl = (): Element | null => document.querySelector('.dialog');

function typeIn(block: HTMLElement, text: string): Promise<void> {
  return act(async () => {
    block.textContent = text;
    placeCaret(sheet(), { uid: block.dataset['uid'] ?? '', offset: text.length });
    sheet().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const writeDelay = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(800);
  });
  await settle();
};
const withStartedScene: DeskSeed = (fake) => {
  withOutline(fake);
  fake.script.seedScript(fake.works[0]?.storyId ?? '', [
    {
      type: 'SCENE_HEADING',
      text: '1　渡轮站 — 清晨',
      sceneId: fake.scenes[0]?.id ?? null,
      attrsJson: JSON.stringify({ sceneId: fake.scenes[0]?.id }),
    },
    { type: 'ACTION', text: '', sceneId: fake.scenes[0]?.id ?? null },
  ]);
};

describe('剧本 · opening', () => {
  it('shows a blank script without writing anything, with the outline in the navigator', async () => {
    await desk.mount(withOutline);
    expect(desk.host.querySelector('.pnav .u2-title')?.textContent).toBe('场景导航');
    expect(navRows()).toEqual(['第1场渡轮站 清晨', '第2场档案馆 夜', '第3场旧码头']);
    expect(texts()).toEqual(['', '']);
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
    expect(sheet().textContent).not.toMatch(/撰写本场|撰写下一场|新建下一场|本场写完了/);
    expect(desk.fake.api.createScriptDocument).not.toHaveBeenCalled();
    expect(desk.fake.api.addScriptBlock).not.toHaveBeenCalled();
    expect(desk.host.querySelector('#wc')?.textContent).toBe('字数 0');
  });

  it('loads the work script: blocks, scene headings and the navigator status', async () => {
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [
        { type: 'SCENE_HEADING', text: '1　渡轮站 — 清晨', sceneId: fake.scenes[0]?.id ?? null },
        { type: 'ACTION', text: '她抵达。', sceneId: fake.scenes[0]?.id ?? null },
        { type: 'SCENE_HEADING', text: '2　档案馆', sceneId: fake.scenes[1]?.id ?? null },
      ]);
    });
    expect(texts()).toEqual(['1　渡轮站 — 清晨', '她抵达。', '2　档案馆']);
    expect(blockEls()[0]?.dataset['sceneId']).toBe(sceneId(0));
    expect(blockEls()[0]?.dataset['sceneBreak']).toBeUndefined();
    expect(blockEls()[1]?.dataset['t']).toBe('action');
    expect(blockEls()[2]?.dataset['sceneBreak']).toBe('true');
    expect(navRows()).toEqual(['第1场渡轮站 清晨', '第2场档案馆 夜', '第3场旧码头']);
    expect(desk.host.querySelector('#wc')?.textContent).toBe('字数 15');
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
  });

  it('prefers the MAIN document and ignores deleted ones', async () => {
    await desk.mount((fake) => {
      withOutline(fake);
      const storyId = fake.works[0]?.storyId ?? '';
      fake.script.seedScript(storyId, [{ type: 'ACTION', text: '备用稿' }], '备用');
      const doc = fake.script.seedScript(storyId, [{ type: 'ACTION', text: '主稿' }]);
      const alternate = fake.script.docs[0];
      if (alternate) Object.assign(alternate, { documentType: 'ALTERNATE_DRAFT' });
      expect(doc.documentType).toBe('MAIN');
    });
    expect(texts()).toEqual(['主稿']);
  });

  it('reports a failed read instead of an empty page', async () => {
    await desk.mount((fake) => {
      withOutline(fake);
      fake.api.listScriptDocuments.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '剧本读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('剧本读取失败');
  });
});

describe('剧本 · writing and saving', () => {
  it('flushes the outgoing work before a delayed edit can reach the next work', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withStartedScene(fake);
      const second = fake.seedWork('另一部电影', 'MOVIE');
      fake.script.seedScript(second.storyId, [{type: 'ACTION', text: '第二部原稿'}]);
    });
    await typeIn(blockEls()[1] as HTMLElement, '第一部待保存的动作');
    await press(desk.host.querySelectorAll('.nav-row.work')[1] ?? null);
    await writeDelay();
    expect(texts()).toContain('第二部原稿');
    expect(texts()).not.toContain('第一部待保存的动作');
    await press(desk.host.querySelectorAll('.nav-row.work')[0] ?? null);
    await settle();
    expect(texts()).toContain('第一部待保存的动作');
    expect(desk.fake.script.docs).toHaveLength(2);
  });

  it('creates a document by typing directly without a writing guide', async () => {
    vi.useFakeTimers();
    await desk.mount(withOutline);
    await typeIn(blockEls()[1] as HTMLElement, '她抵达雾港。');
    expect(texts()).toEqual(['', '她抵达雾港。']);
    expect(desk.fake.api.createScriptDocument).not.toHaveBeenCalled();

    await writeDelay();
    expect(desk.fake.api.createScriptDocument).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      title: '雾港纪事',
      documentType: 'MAIN',
    });
    const written = desk.fake.script.blocks.map((block) => [block.type, block.text, block.sceneId]);
    expect(written).toEqual([
      ['SCENE_HEADING', '', null],
      ['ACTION', '她抵达雾港。', null],
    ]);
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
    expect(navRows()[0]).toBe('第1场渡轮站 清晨');
    expect(desk.host.querySelector('#save')?.textContent).toBe('已自动保存');
  });

  it('saves typed text after a pause and keeps the scene of the heading on every block', async () => {
    vi.useFakeTimers();
    await desk.mount(withStartedScene);
    await typeIn(blockEls()[1] as HTMLElement, '她抵达雾港。');
    expect(desk.fake.api.updateScriptBlock).not.toHaveBeenCalled();
    await writeDelay();
    expect(desk.fake.api.updateScriptBlock).toHaveBeenCalledTimes(1);
    expect(desk.fake.script.blocks[1]).toMatchObject({ text: '她抵达雾港。', sceneId: sceneId(0) });
    expect(navRows()[0]).toBe('第1场渡轮站 清晨');
    expect(desk.host.querySelector('#wc')?.textContent).toBe('字数 13');
  });

  it('writes the pending text when the tab is left', async () => {
    vi.useFakeTimers();
    await desk.mount(withStartedScene);
    await typeIn(blockEls()[1] as HTMLElement, '还没存的字');
    await press(desk.host.querySelector('.tab[data-v="story"]'));
    await settle(8);
    expect(desk.fake.script.blocks[1]?.text).toBe('还没存的字');
  });

  it('does not write for a read-only project and refuses shortcuts', async () => {
    vi.useFakeTimers();
    await desk.mount(
      (fake) => {
        withOutline(fake);
        fake.script.seedScript(fake.works[0]?.storyId ?? '', [{ type: 'ACTION', text: '只读' }]);
      },
      { readOnly: true },
    );
    expect(sheet().getAttribute('contenteditable')).toBe('false');
    expect(desk.host.querySelector<HTMLSelectElement>('#ty')?.disabled).toBe(true);
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
    await writeDelay();
    expect(desk.fake.api.updateScriptBlock).not.toHaveBeenCalled();
    expect(desk.fake.api.createScriptDocument).not.toHaveBeenCalled();
  });

  it('shows a failed write and keeps the text to try again', async () => {
    vi.useFakeTimers();
    await desk.mount(withOutline);
    desk.fake.api.createScriptDocument.mockRejectedValueOnce(
      new Error(JSON.stringify({ code: 'IPC', message: '磁盘已满' })),
    );
    await typeIn(blockEls()[1] as HTMLElement, '保存前的正文');
    await writeDelay();
    expect(document.body.textContent).toContain('剧本保存失败：磁盘已满');
    expect(desk.host.querySelector('#save')?.textContent).toBe('保存失败，请重试');
    await typeIn(blockEls()[1] as HTMLElement, '继续写');
    await writeDelay();
    expect(desk.fake.script.blocks.map((block) => block.text)).toEqual(['', '继续写']);
  });
});

describe('剧本 · scenes and the navigator', () => {
  it('opens an empty outline scene as a bound heading and editable body', async () => {
    vi.useFakeTimers();
    await desk.mount(withOutline);
    await press(desk.host.querySelector(`.pnav [data-scene="${sceneId(1)}"]`));
    expect(texts()).toContain('场 2 · 档案馆 夜');
    expect(
      desk.host.querySelector('.pnav [aria-selected="true"]')?.getAttribute('data-scene'),
    ).toBe(sceneId(1));
    expect(navRows()).toHaveLength(3);
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
    await writeDelay();
    expect(desk.fake.api.createScriptDocument).toHaveBeenCalledOnce();
    expect(
      desk.fake.script.blocks
        .filter((block) => block.sceneId === sceneId(1))
        .map((block) => block.type),
    ).toEqual(['SCENE_HEADING', 'ACTION']);
  });

  it('keeps standalone headings directly readable without association controls', async () => {
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [
        { type: 'SCENE_HEADING', text: '旧稿里的标题' },
        { type: 'ACTION', text: '文字原样保留' },
      ]);
    });
    expect(desk.host.querySelector('.pnav')?.textContent).not.toContain('未关联');
    expect(desk.host.querySelector('[data-orphan]')?.textContent).toContain('旧稿里的标题');
    expect(desk.host.querySelector('[data-orphan]')?.tagName).toBe('BUTTON');
    expect(desk.host.querySelector('.pnav')?.textContent).not.toContain('关联场景');
    await press(desk.host.querySelector('[data-orphan]'));
    expect(desk.host.querySelectorAll('.pnav [aria-selected="true"]')).toHaveLength(0);
    expect(texts()).toEqual(['旧稿里的标题', '文字原样保留']);
  });

  it('keeps the current scene and comment anchor when an empty scene is clicked in read-only mode', async () => {
    await desk.mount(withStartedScene, { readOnly: true });
    const current = desk.host.querySelector(`.pnav [data-scene="${sceneId(0)}"]`);
    await press(current);
    await press(desk.host.querySelector(`.pnav [data-scene="${sceneId(1)}"]`));
    expect(current?.getAttribute('aria-selected')).toBe('true');
    await act(async () => {
      placeCaret(sheet(), { uid: blockEls()[1]?.dataset['uid'] ?? '', offset: 0 });
      document.dispatchEvent(new Event('selectionchange'));
    });
    expect(current?.getAttribute('aria-selected')).toBe('true');
    expect(desk.host.querySelectorAll('.od-aux')).toHaveLength(0);
  });

  it('does not bind a heading whose scene was deleted from the outline', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [
        { type: 'SCENE_HEADING', text: '已删除场景的标题', sceneId: fake.scenes[0]?.id ?? null },
        { type: 'ACTION', text: '正文', sceneId: fake.scenes[0]?.id ?? null },
      ]);
      fake.scenes.splice(0, 1);
    });
    expect(desk.host.querySelector('[data-orphan]')).not.toBeNull();
    await typeIn(blockEls()[1] as HTMLElement, '正文续');
    await writeDelay();
    expect(document.body.textContent).not.toContain('剧本保存失败');
    expect(desk.fake.script.blocks[1]?.text).toBe('正文续');
  });

  it('shows only ordered units and scenes, with additions kept in the outline page', async () => {
    await desk.mount(withOutline);
    const nav = desk.host.querySelector('.pnav');
    expect(nav?.querySelector('.od-navbar')).toBeNull();
    expect(nav?.textContent).not.toMatch(/新增|未撰写|撰写中|未关联|关联场景/);
    expect(
      [...(nav?.querySelectorAll('[data-act-of]') ?? [])].map((element) => element.textContent),
    ).toEqual(['第一集', '第二集']);
    expect(navRows()).toEqual(['第1场渡轮站 清晨', '第2场档案馆 夜', '第3场旧码头']);
  });
});

describe('剧本 · tools', () => {
  it('shows the element list with the current shortcuts and the shortcut dialog', async () => {
    await desk.mount(withOutline);
    const options = [...desk.host.querySelectorAll('#ty option')].map((o) => o.textContent);
    expect(options[0]).toBe('场景标题 — Alt+1');
    expect(options).toHaveLength(8);
    await press(desk.host.querySelector('#b-keys'));
    expect(dialogEl()?.textContent).toContain('剧本元素切换');
    expect(dialogEl()?.textContent).toContain('剧本编辑操作');
    expect(dialogEl()?.textContent).toContain('Ctrl+Shift+D'.split('+')[0]);
  });

  it('changes the kind of the current block from the toolbar', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [{ type: 'ACTION', text: '阿岚' }]);
    });
    const block = blockEls()[0] as HTMLElement;
    await act(async () => {
      placeCaret(sheet(), { uid: block.dataset['uid'] ?? '', offset: 0 });
      document.dispatchEvent(new Event('selectionchange'));
    });
    await selectOption(desk.host.querySelector('#ty'), 'char');
    await settle();
    expect(blockEls()[0]?.dataset['t']).toBe('char');
    await writeDelay();
    expect(desk.fake.script.blocks[0]?.type).toBe('CHARACTER');
  });

  it('counts and replaces text across the script, as one undo step', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [
        { type: 'ACTION', text: '雾港的雾' },
        { type: 'DIALOGUE', text: '雾很大' },
      ]);
    });
    await press(desk.host.querySelector('#b-find'));
    await typeInto(desk.host.querySelector('#fq'), '雾');
    expect(desk.host.querySelector('#fc')?.textContent).toBe('3 处');
    await typeInto(desk.host.querySelector('#fr'), '云');
    await press(desk.host.querySelector('#fgo'));
    expect(texts()).toEqual(['云港的云', '云很大']);
    await writeDelay();
    expect(desk.fake.script.blocks.map((block) => block.text)).toEqual(['云港的云', '云很大']);
    await press(desk.host.querySelector('[data-cmd="undo"]'));
    expect(texts()).toEqual(['雾港的雾', '雾很大']);
  });
});

describe('剧本 · versions', () => {
  it('lists versions, saves the current one and restores an older one', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [{ type: 'ACTION', text: '第一稿' }]);
    });
    await press(desk.host.querySelector('[data-open="dlg-ver"]'));
    await settle();
    expect(dialogEl()?.textContent).toContain('还没有历史版本');

    await press(byText(document, '.dialog .foot button', '保存当前版本'));
    await typeInto(document.querySelector('#text-prompt-input'), '交稿前');
    await press(exactButton('保存'));
    await settle(8);
    expect(dialogEl()?.textContent).toContain('交稿前');
    expect(desk.fake.script.versions).toHaveLength(1);

    await typeIn(blockEls()[0] as HTMLElement, '第二稿');
    await writeDelay();
    await press(document.querySelector('[data-version]'));
    expect(document.body.textContent).toContain('当前内容会先自动存为一个新版本');
    await press(exactButton('恢复'));
    await settle(8);
    expect(texts()).toEqual(['第一稿']);
    expect(desk.fake.script.versions).toHaveLength(2);
    expect(desk.fake.script.blocks.map((block) => block.text)).toEqual(['第一稿']);
  });

  it('cannot save or restore versions in a read-only project', async () => {
    await desk.mount(withOutline, { readOnly: true });
    await press(desk.host.querySelector('[data-open="dlg-ver"]'));
    await settle();
    expect(byText(document, '.dialog .foot button', '保存当前版本')?.hasAttribute('disabled')).toBe(
      true,
    );
  });
});

describe('剧本 · comments', () => {
  it('adds a comment on the scene being read, resolves it and deletes it', async () => {
    window.innerWidth = 1600;
    await desk.mount((fake) => {
      withOutline(fake);
      fake.script.seedScript(fake.works[0]?.storyId ?? '', [
        { type: 'SCENE_HEADING', text: '1　渡轮站', sceneId: fake.scenes[0]?.id ?? null },
        { type: 'ACTION', text: '她抵达。', sceneId: fake.scenes[0]?.id ?? null },
      ]);
    });
    expect(desk.host.querySelector('#cmt')?.textContent).toContain('还没有评论');
    await act(async () => {
      placeCaret(sheet(), { uid: blockEls()[1]?.dataset['uid'] ?? '', offset: 0 });
      document.dispatchEvent(new Event('selectionchange'));
    });
    await typeInto(desk.host.querySelector('#cmt textarea'), '钥匙的来历要交代吗？');
    await press(desk.host.querySelector('[data-od-id="script-comment-add"]'));
    await settle();
    expect(desk.fake.api.createWritingNote).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      kind: 'COMMENT',
      body: '钥匙的来历要交代吗？',
      sceneId: sceneId(0),
    });
    expect(desk.host.querySelector('#cmt .card')?.textContent).toContain('渡轮站');
    expect(desk.host.querySelector('#cmt .card')?.textContent).toContain('钥匙的来历要交代吗？');

    await press(byText(desk.host, '#cmt .card button', '已解决'));
    await settle();
    expect(desk.fake.api.updateWritingNote).toHaveBeenCalledWith({
      projectId: 'p-1',
      noteId: desk.fake.notes[0]?.id,
      resolved: true,
    });
    await press(desk.host.querySelector('#cmt .card button[aria-label="删除"]'));
    await settle();
    expect(desk.fake.notes).toHaveLength(0);
  });
});

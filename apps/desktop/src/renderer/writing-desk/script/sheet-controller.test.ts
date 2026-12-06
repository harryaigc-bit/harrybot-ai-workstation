/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetController } from './sheet-controller';
import type { SheetCallbacks } from './sheet-controller';
import { placeCaret, readSelection, readSheet } from './sheet-dom';
import { planAux } from './sheet-layout';
import type { OutlineScene } from './sheet-layout';
import { newBlock } from './sheet-model';
import type { SheetBlock } from './sheet-model';
import { scriptShortcuts } from '../../shared/script-shortcuts';

let sheet: HTMLElement;
let doc: HTMLElement;
let controller: SheetController;
let changes: { blocks: SheetBlock[]; change: string }[];
let callbacks: SheetCallbacks;
let answer = true;

const scenes: OutlineScene[] = [
  {
    id: 's1',
    title: '场 1 · 渡轮站',
    location: null,
    timeOfDay: null,
    unitId: 'u1',
    unitTitle: '第1集',
  },
  {
    id: 's2',
    title: '场 2 · 档案馆',
    location: null,
    timeOfDay: null,
    unitId: 'u1',
    unitTitle: '第1集',
  },
];

it('hides an imported wardrobe identifier in the editor without removing the saved block', () => {
  const technical = newBlock('note', '服装绑定：船夫:12345678-1234-1234-1234-123456789012');
  const ordinary = newBlock('note', '服装绑定：船夫的雨衣袖口湿透');
  controller.load([newBlock('heading', '1 渡口 夜外', 's1'), technical, ordinary, newBlock('action', '船夫举灯。')]);
  const rendered = sheet.querySelector<HTMLElement>(`[data-uid="${technical.uid}"]`);
  expect(rendered?.hidden).toBe(true);
  expect(sheet.querySelector<HTMLElement>(`[data-uid="${ordinary.uid}"]`)?.hidden).toBe(false);
  expect(readSheet(sheet, controller.getBlocks()).find(({ uid }) => uid === technical.uid)?.text).toBe(technical.text);
});

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  doc = document.createElement('div');
  sheet = document.createElement('div');
  doc.appendChild(sheet);
  document.body.appendChild(doc);
  changes = [];
  answer = true;
  callbacks = {
    onChange: (blocks, change) => changes.push({ blocks: blocks.map((b) => ({ ...b })), change }),
    onCurrentKind: vi.fn(),
    onActiveScene: vi.fn(),
    onHistory: vi.fn(),
    onAuxAction: vi.fn(),
    onFind: vi.fn(),
    confirm: vi.fn(() => Promise.resolve(answer)),
    toast: vi.fn(),
    elementFor: (event) => scriptShortcuts.elementFor(event),
    layout: (blocks) => planAux(scenes, blocks),
  };
  controller = new SheetController(sheet, doc, callbacks);
});

afterEach(() => {
  controller.destroy();
  doc.remove();
  vi.unstubAllGlobals();
});

const blockEls = (): HTMLElement[] =>
  Array.from(sheet.children).filter((child): child is HTMLElement =>
    child.classList.contains('blk'),
  );
const texts = (): string[] => blockEls().map((el) => el.textContent);
const kinds = (): (string | undefined)[] => blockEls().map((el) => el.dataset['t']);
const model = (): SheetBlock[] => controller.getBlocks();

function press(init: KeyboardEventInit & { code: string }): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: init.code,
    ...init,
  });
  sheet.dispatchEvent(event);
  return event;
}
/** Types text into the caret's block the way a browser does: change the text node, fire `input`. */
function typeText(uid: string, text: string): void {
  const element = blockEls().find((el) => el.dataset['uid'] === uid);
  if (!element) throw new Error('block not found');
  element.textContent = text;
  placeCaret(sheet, { uid, offset: text.length });
  sheet.dispatchEvent(new Event('input', { bubbles: true }));
}
const flushPromises = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function load(...blocks: SheetBlock[]): SheetBlock[] {
  controller.load(blocks);
  return blocks;
}

describe('drawing and reading', () => {
  it('draws blocks with kind, uid and the scene of a heading, and an empty block keeps a caret placeholder', () => {
    load(newBlock('heading', '1　渡轮站', 's1'), newBlock('action'));
    expect(kinds()).toEqual(['heading', 'action']);
    expect(blockEls()[0]?.dataset['sceneId']).toBe('s1');
    expect(blockEls()[1]?.querySelector('br')).not.toBeNull();
    expect(texts()).toEqual(['1　渡轮站', '']);
  });

  it('draws the view-only helpers from the layout and keeps them out of the script', () => {
    load(newBlock('heading', '1', 's1'), newBlock('action', '写了'));
    expect(sheet.querySelector('.od-act')).not.toBeNull();
    expect(sheet.querySelector('.od-cont button[data-action="continue-scene"]')).not.toBeNull();
    expect(model()).toHaveLength(2);
  });

  it('writes typed text into the model without redrawing', () => {
    const [heading, action] = load(newBlock('heading', '1', 's1'), newBlock('action'));
    const element = blockEls()[1];
    typeText(action?.uid ?? '', '她抵达。');
    expect(model().map((b) => b.text)).toEqual(['1', '她抵达。']);
    expect(blockEls()[1]).toBe(element);
    expect(changes.at(-1)?.change).toBe('text');
    expect(model()[0]?.sceneId).toBe(heading?.sceneId);
  });

  it('does not touch the model while an input method is composing, and takes the result at the end', () => {
    const [action] = load(newBlock('action'));
    sheet.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    const element = blockEls()[0];
    if (element) element.textContent = 'ni';
    sheet.dispatchEvent(new Event('input', { bubbles: true }));
    expect(model()[0]?.text).toBe('');
    expect(changes).toHaveLength(0);
    if (element) element.textContent = '你';
    placeCaret(sheet, { uid: action?.uid ?? '', offset: 1 });
    sheet.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(model()[0]?.text).toBe('你');
    expect(changes.at(-1)?.change).toBe('text');
  });
});

describe('Enter, Tab and element shortcuts', () => {
  it('Enter splits the block at the caret; the tail starts a block of the next kind', () => {
    const [heading] = load(newBlock('heading', '1　渡轮站', 's1'));
    placeCaret(sheet, { uid: heading?.uid ?? '', offset: 2 });
    const event = press({ code: 'Enter' });
    expect(event.defaultPrevented).toBe(true);
    expect(texts()).toEqual(['1　', '渡轮站']);
    expect(kinds()).toEqual(['heading', 'action']);
    expect(readSelection(sheet)?.focus).toMatchObject({ offset: 0 });
    expect(changes.at(-1)?.change).toBe('structure');
  });

  it('ignores Enter during a composition and right after it ends (the key that confirms a candidate)', () => {
    const [action] = load(newBlock('action', '你'));
    placeCaret(sheet, { uid: action?.uid ?? '', offset: 1 });
    sheet.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    expect(press({ code: 'Enter', isComposing: true }).defaultPrevented).toBe(false);
    expect(press({ code: 'Enter', keyCode: 229 }).defaultPrevented).toBe(false);
    sheet.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(press({ code: 'Enter' }).defaultPrevented).toBe(false);
    expect(texts()).toEqual(['你']);
  });

  it('Tab and Shift+Tab cycle the kind of the current block', () => {
    const [block] = load(newBlock('char', '阿岚'));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 0 });
    press({ code: 'Tab' });
    expect(kinds()).toEqual(['paren']);
    press({ code: 'Tab', shiftKey: true });
    press({ code: 'Tab', shiftKey: true });
    expect(kinds()).toEqual(['action']);
  });

  it('Alt+digit selects an element kind with the customisable shortcuts', () => {
    const [block] = load(newBlock('action', 'x'));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 0 });
    press({ code: 'Digit3', altKey: true });
    expect(kinds()).toEqual(['char']);
    press({ code: 'Digit8', altKey: true });
    expect(kinds()).toEqual(['note']);
  });

  it('a scene heading with text below asks before it stops being a heading, and keeps it on refusal', async () => {
    load(newBlock('heading', '1', 's1'), newBlock('action', '正文'));
    placeCaret(sheet, { uid: model()[0]?.uid ?? '', offset: 0 });
    answer = false;
    press({ code: 'Tab' });
    await flushPromises();
    expect(callbacks.confirm).toHaveBeenCalledTimes(1);
    expect(kinds()).toEqual(['heading', 'action']);
    expect(model()[0]?.sceneId).toBe('s1');

    answer = true;
    press({ code: 'Tab' });
    await flushPromises();
    expect(kinds()).toEqual(['action', 'action']);
    expect(model()[0]?.sceneId).toBeNull();
    expect(blockEls()[0]?.dataset['sceneId']).toBeUndefined();
  });

  it('does not ask when the heading has no text below it', async () => {
    load(newBlock('heading', '1', 's1'), newBlock('action', ''));
    placeCaret(sheet, { uid: model()[0]?.uid ?? '', offset: 0 });
    press({ code: 'Tab' });
    await flushPromises();
    expect(callbacks.confirm).not.toHaveBeenCalled();
    expect(kinds()[0]).toBe('action');
  });

  it('refuses every shortcut in a read-only project and says so', () => {
    const [block] = load(newBlock('action', 'x'));
    controller.setReadOnly(true);
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 0 });
    for (const init of [{ code: 'Enter' }, { code: 'Tab' }, { code: 'Digit3', altKey: true }]) {
      expect(press(init).defaultPrevented).toBe(true);
    }
    expect(kinds()).toEqual(['action']);
    expect(texts()).toEqual(['x']);
    expect(callbacks.toast).toHaveBeenCalledWith('只读项目不能执行此操作。');
    expect(sheet.getAttribute('contenteditable')).toBe('false');
  });
});

describe('merging, moving, copying, deleting blocks', () => {
  it('Backspace at the start of a block joins it to the block above', async () => {
    const [, second] = load(newBlock('char', '阿'), newBlock('dialogue', '岚'));
    placeCaret(sheet, { uid: second?.uid ?? '', offset: 0 });
    const event = press({ code: 'Backspace' });
    await flushPromises();
    expect(event.defaultPrevented).toBe(true);
    expect(texts()).toEqual(['阿岚']);
    expect(readSelection(sheet)?.focus.offset).toBe(1);
  });

  it('leaves Backspace inside text to the browser', () => {
    const [block] = load(newBlock('action', '你好'));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 1 });
    expect(press({ code: 'Backspace' }).defaultPrevented).toBe(false);
  });

  it('Delete at the end of a block joins the block below', async () => {
    const [first] = load(newBlock('char', '阿'), newBlock('dialogue', '岚'));
    placeCaret(sheet, { uid: first?.uid ?? '', offset: 1 });
    press({ code: 'Delete' });
    await flushPromises();
    expect(texts()).toEqual(['阿岚']);
  });

  it('asks before a merge removes a scene heading that has text below it', async () => {
    load(newBlock('action', '前'), newBlock('heading', '1', 's1'), newBlock('action', '后'));
    placeCaret(sheet, { uid: model()[1]?.uid ?? '', offset: 0 });
    answer = false;
    press({ code: 'Backspace' });
    await flushPromises();
    expect(callbacks.confirm).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(['前', '1', '后']);
    answer = true;
    press({ code: 'Backspace' });
    await flushPromises();
    expect(texts()).toEqual(['前1', '后']);
  });

  it('Alt+Arrow moves the block, Ctrl+Shift+D duplicates it, Ctrl+Shift+Backspace removes it', async () => {
    const [a, b] = load(newBlock('action', 'a'), newBlock('action', 'b'));
    placeCaret(sheet, { uid: b?.uid ?? '', offset: 1 });
    press({ code: 'ArrowUp', altKey: true });
    expect(texts()).toEqual(['b', 'a']);
    press({ code: 'KeyD', ctrlKey: true, shiftKey: true });
    expect(texts()).toEqual(['b', 'b', 'a']);
    press({ code: 'Backspace', ctrlKey: true, shiftKey: true });
    await flushPromises();
    expect(texts()).toEqual(['b', 'a']);
    expect(a?.text).toBe('a');
  });

  it('removing the only block leaves an empty action line', async () => {
    const [block] = load(newBlock('heading', 'x'));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 0 });
    press({ code: 'Backspace', ctrlKey: true, shiftKey: true });
    await flushPromises();
    expect(kinds()).toEqual(['action']);
    expect(texts()).toEqual(['']);
  });
});

describe('selection across blocks, paste, cut', () => {
  it('typing over a selection that spans blocks first replaces the selection', () => {
    const [a, , c] = load(
      newBlock('action', '甲乙'),
      newBlock('char', '丙'),
      newBlock('dialogue', '丁戊'),
    );
    placeCaret(sheet, { uid: a?.uid ?? '', offset: 1 }, { uid: c?.uid ?? '', offset: 1 });
    const event = press({ code: 'KeyA', key: 'a' });
    expect(event.defaultPrevented).toBe(false);
    expect(texts()).toEqual(['甲戊']);
  });

  it('Backspace over a selection that spans blocks deletes it on the model', async () => {
    const [a, , c] = load(
      newBlock('action', '甲乙'),
      newBlock('char', '丙'),
      newBlock('dialogue', '丁戊'),
    );
    placeCaret(sheet, { uid: a?.uid ?? '', offset: 1 }, { uid: c?.uid ?? '', offset: 1 });
    expect(press({ code: 'Backspace' }).defaultPrevented).toBe(true);
    await flushPromises();
    expect(texts()).toEqual(['甲戊']);
  });

  function paste(text: string): Event {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
    sheet.dispatchEvent(event);
    return event;
  }

  it('pastes plain text and turns every line into its own block', () => {
    const [block] = load(newBlock('action', '头尾'));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 1 });
    expect(paste('一\n二').defaultPrevented).toBe(true);
    expect(texts()).toEqual(['头一', '二尾']);
  });

  it('refuses to paste into a read-only script', () => {
    const [block] = load(newBlock('action', '头尾'));
    controller.setReadOnly(true);
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 1 });
    paste('一');
    expect(texts()).toEqual(['头尾']);
  });

  it('cuts the selected text to the clipboard and removes it from the model', async () => {
    const [a, , c] = load(
      newBlock('action', '甲乙'),
      newBlock('char', '丙'),
      newBlock('dialogue', '丁戊'),
    );
    placeCaret(sheet, { uid: a?.uid ?? '', offset: 1 }, { uid: c?.uid ?? '', offset: 1 });
    const event = new Event('cut', { bubbles: true, cancelable: true });
    const data = { setData: vi.fn() };
    Object.defineProperty(event, 'clipboardData', { value: data });
    sheet.dispatchEvent(event);
    await flushPromises();
    expect(data.setData).toHaveBeenCalledWith('text/plain', expect.any(String) as string);
    expect(texts()).toEqual(['甲戊']);
  });
});

describe('undo and redo', () => {
  it('Ctrl+Z / Ctrl+Y step through structural changes and typing', () => {
    const [block] = load(newBlock('action', ''));
    placeCaret(sheet, { uid: block?.uid ?? '', offset: 0 });
    typeText(block?.uid ?? '', '你好');
    press({ code: 'Enter' });
    expect(texts()).toEqual(['你好', '']);
    press({ code: 'KeyZ', ctrlKey: true });
    expect(texts()).toEqual(['你好']);
    press({ code: 'KeyZ', ctrlKey: true });
    expect(texts()).toEqual(['']);
    press({ code: 'KeyY', ctrlKey: true });
    expect(texts()).toEqual(['你好']);
    press({ code: 'KeyZ', ctrlKey: true, shiftKey: true }); // Ctrl+Shift+Z also redoes
    expect(texts()).toEqual(['你好', '']);
    expect(changes.at(-1)?.change).toBe('structure');
  });

  it('blocks the browser own undo', () => {
    load(newBlock('action', 'x'));
    const event = new Event('beforeinput', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'inputType', { value: 'historyUndo' });
    sheet.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('scenes', () => {
  it('starts a scene at its placeholder: heading with the scene, an action line, the caret in it', () => {
    load(newBlock('heading', '1', 's1'), newBlock('action', '写了'));
    expect(controller.startScene('s2', '2　档案馆')).toBe(true);
    expect(texts()).toEqual(['1', '写了', '2　档案馆', '']);
    expect(blockEls()[2]?.dataset['sceneId']).toBe('s2');
    expect(readSelection(sheet)?.focus.uid).toBe(model()[3]?.uid);
    expect(sheet.querySelector('[data-action="continue-scene"]')).toBeNull();
    expect(sheet.querySelector('[data-aux="none"]')).not.toBeNull();
  });

  it('goes to a scene that already has a heading instead of adding a second one', () => {
    load(newBlock('heading', '1', 's1'), newBlock('action'));
    controller.startScene('s1', '1');
    expect(model()).toHaveLength(2);
  });

  it('forwards the helper buttons to the owner', () => {
    load(newBlock('heading', '1', 's1'), newBlock('action', '写了'));
    sheet.querySelector<HTMLButtonElement>('button[data-action="continue-scene"]')?.click();
    expect(callbacks.onAuxAction).toHaveBeenCalledWith('continue-scene', 's2');
  });

  it('links a heading to a scene', () => {
    const [heading] = load(newBlock('heading', '旧标题'), newBlock('action'));
    controller.bindHeading(heading?.uid ?? '', 's2');
    expect(blockEls()[0]?.dataset['sceneId']).toBe('s2');
    expect(changes.at(-1)?.blocks[0]?.sceneId).toBe('s2');
  });

  it('reports the kind and the scene of the caret', () => {
    const [heading, action] = load(newBlock('heading', '1', 's1'), newBlock('action', '写了'));
    placeCaret(sheet, { uid: action?.uid ?? '', offset: 0 });
    document.dispatchEvent(new Event('selectionchange'));
    expect(callbacks.onCurrentKind).toHaveBeenLastCalledWith('action');
    expect(callbacks.onActiveScene).toHaveBeenLastCalledWith('s1');
    expect(heading?.sceneId).toBe('s1');
  });

  it('opens Find on Ctrl+F even in a read-only project', () => {
    load(newBlock('action', 'x'));
    controller.setReadOnly(true);
    press({ code: 'KeyF', ctrlKey: true });
    expect(callbacks.onFind).toHaveBeenCalled();
  });

  it('marks non-first scene headings with data-scene-break on load, startScene, and retype/undo', async () => {
    load(
      newBlock('heading', '第1场 渡轮站', 's1'),
      newBlock('action', '第一场动作'),
      newBlock('heading', '第2场 档案馆', 's2'),
      newBlock('action', '第二场动作'),
    );
    expect(blockEls()[0]?.dataset['sceneBreak']).toBeUndefined();
    expect(blockEls()[2]?.dataset['sceneBreak']).toBe('true');

    // startScene appends another scene heading marked with data-scene-break="true"
    controller.startScene('s3', '第3场 旧码头');
    expect(blockEls()[4]?.dataset['t']).toBe('heading');
    expect(blockEls()[4]?.dataset['sceneBreak']).toBe('true');

    // Retyping an action block into heading via Alt+1 automatically adds data-scene-break; changing back clears it
    const actionUid = model()[5]?.uid ?? '';
    placeCaret(sheet, { uid: actionUid, offset: 0 });
    press({ code: 'Digit1', altKey: true });
    await flushPromises();
    expect(blockEls()[5]?.dataset['t']).toBe('heading');
    expect(blockEls()[5]?.dataset['sceneBreak']).toBe('true');

    press({ code: 'Digit2', altKey: true });
    await flushPromises();
    expect(blockEls()[5]?.dataset['t']).toBe('action');
    expect(blockEls()[5]?.dataset['sceneBreak']).toBeUndefined();
  });
});

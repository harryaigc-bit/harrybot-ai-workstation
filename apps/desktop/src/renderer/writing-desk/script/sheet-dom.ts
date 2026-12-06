/**
 * DOM side of the screenplay sheet: how a block list is drawn, how it is read back after the
 * browser edited the text, and how carets map to (block, offset) positions. A block is
 * `div.blk[data-t][data-uid]`; a heading that starts a scene also has `data-scene-id` (the stable
 * link the navigator and the outline use). View-only helpers are `div.od-aux` and never read back.
 */
import { isBlockKind } from './script-kinds';
import type { Position, Selection } from './sheet-ops';
import type { AuxItem } from './sheet-layout';
import { newBlock } from './sheet-model';
import type { SheetBlock } from './sheet-model';
import { readExchangeWardrobeBinding } from '../../../shared/gemini-exchange';

function paintLegacyWardrobeNote(element: HTMLElement, block: SheetBlock): void {
  const values = block.kind === 'note' ? /^服装绑定[：:]\s*(.+)$/u.exec(block.text.trim())?.[1] : undefined;
  const hidden = Boolean(values?.split(/[；;]/u).every((value) => readExchangeWardrobeBinding(value)));
  element.hidden = hidden;
  if (hidden) element.setAttribute('contenteditable', 'false');
  else element.removeAttribute('contenteditable');
}

export function blockElement(block: SheetBlock, isSceneBreak = false): HTMLElement {
  const element = document.createElement('div');
  element.className = 'blk';
  element.dataset['t'] = block.kind;
  element.dataset['uid'] = block.uid;
  if (block.kind === 'heading' && block.sceneId) element.dataset['sceneId'] = block.sceneId;
  if (block.kind === 'heading' && isSceneBreak) element.dataset['sceneBreak'] = 'true';
  if (block.text === '') element.appendChild(document.createElement('br'));
  else element.textContent = block.text;
  paintLegacyWardrobeNote(element, block);
  return element;
}

const isBlockElement = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && node.classList.contains('blk');

export const isAuxElement = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && node.classList.contains('od-aux');

/** The text of a block element: line breaks the browser leaves as `<br>` placeholders are not text. */
function textOf(element: HTMLElement): string {
  return element.textContent;
}

/**
 * Reads the sheet back into blocks. Blocks keep their engine id and attributes by uid; a block the
 * browser cloned (same uid twice) or created (no uid) becomes a new block of the engine.
 */
export function readSheet(sheet: HTMLElement, previous: readonly SheetBlock[]): SheetBlock[] {
  const known = new Map(previous.map((block) => [block.uid, block]));
  const seen = new Set<string>();
  const result: SheetBlock[] = [];
  for (const child of Array.from(sheet.children)) {
    if (!isBlockElement(child)) continue;
    const kindText = child.dataset['t'];
    const kind = isBlockKind(kindText) ? kindText : 'action';
    const uid = child.dataset['uid'];
    const before = uid && !seen.has(uid) ? known.get(uid) : undefined;
    if (before) {
      seen.add(before.uid);
      result.push({
        ...before,
        kind,
        text: textOf(child),
        sceneId: kind === 'heading' ? (child.dataset['sceneId'] ?? null) : null,
      });
    } else {
      const created = newBlock(kind, textOf(child));
      result.push(created);
    }
  }
  return result;
}

/** Brings the element of a block up to date without touching its text (the browser owns that). */
export function paintBlock(element: HTMLElement, block: SheetBlock): void {
  element.dataset['t'] = block.kind;
  paintLegacyWardrobeNote(element, block);
  if (block.kind === 'heading' && block.sceneId) element.dataset['sceneId'] = block.sceneId;
  else delete element.dataset['sceneId'];
}

export function findBlockElement(sheet: HTMLElement, uid: string): HTMLElement | null {
  for (const child of Array.from(sheet.children)) {
    if (isBlockElement(child) && child.dataset['uid'] === uid) return child;
  }
  return null;
}

/** The block element that contains `node`, inside `sheet`. */
export function blockOf(sheet: HTMLElement, node: Node | null): HTMLElement | null {
  let current: Node | null = node;
  while (current && current !== sheet) {
    if (isBlockElement(current) && current.parentNode === sheet) return current;
    if (isAuxElement(current)) return null;
    current = current.parentNode;
  }
  return null;
}

function offsetIn(block: HTMLElement, node: Node, nodeOffset: number): number {
  const range = document.createRange();
  range.selectNodeContents(block);
  try {
    range.setEnd(node, nodeOffset);
  } catch {
    return textOf(block).length;
  }
  return range.toString().length;
}

function positionOf(sheet: HTMLElement, node: Node | null, nodeOffset: number): Position | null {
  if (!node) return null;
  const block = blockOf(sheet, node);
  const uid = block?.dataset['uid'];
  if (!block || !uid) return null;
  return { uid, offset: offsetIn(block, node, nodeOffset) };
}

export function readSelection(sheet: HTMLElement): Selection | null {
  const selection = sheet.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const anchor = positionOf(sheet, selection.anchorNode, selection.anchorOffset);
  const focus = positionOf(sheet, selection.focusNode, selection.focusOffset);
  return anchor && focus ? { anchor, focus } : null;
}

function pointAt(block: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let node = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    const length = (node.textContent ?? '').length;
    if (remaining <= length) return { node, offset: remaining };
    remaining -= length;
    last = node;
    node = walker.nextNode();
  }
  return last
    ? { node: last, offset: (last.textContent ?? '').length }
    : { node: block, offset: 0 };
}

export function placeCaret(sheet: HTMLElement, position: Position, focus?: Position): void {
  const selection = sheet.ownerDocument.getSelection();
  const block = findBlockElement(sheet, position.uid);
  if (!selection || !block) return;
  const start = pointAt(block, position.offset);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  const other = focus ? findBlockElement(sheet, focus.uid) : null;
  if (focus && other) {
    const end = pointAt(other, focus.offset);
    selection.extend(end.node, end.offset);
  }
}

export function drawSheet(sheet: HTMLElement, blocks: readonly SheetBlock[]): void {
  sheet.replaceChildren(...blocks.map((block, index) => blockElement(block, index > 0)));
}

const AUX_ATTRIBUTE = 'data-aux';

export function clearAux(sheet: HTMLElement): void {
  for (const child of Array.from(sheet.children)) if (isAuxElement(child)) child.remove();
}

function auxElement(item: AuxItem): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute('contenteditable', 'false');
  element.setAttribute(AUX_ATTRIBUTE, item.kind);
  const text = document.createElement('div');
  text.className = 'od-t';
  const title = document.createElement('b');
  const note = document.createElement('small');
  text.append(title, note);
  const button = (label: string, action: string, value: string): HTMLButtonElement => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn btn-secondary sm';
    control.dataset['action'] = action;
    control.dataset['value'] = value;
    control.textContent = label;
    return control;
  };
  if (item.kind === 'act') {
    element.className = 'od-aux od-act';
    element.dataset['unit'] = item.unitId;
    title.textContent = item.title;
    note.textContent =
      item.total > 0 ? `${item.done} / ${item.total} 场已撰写` : '大纲中还没有场景';
    element.append(title, note);
    if (item.total === 0) {
      const add = button('新增第一场', 'add-scene', item.unitId);
      add.style.marginLeft = 'auto';
      element.append(add);
    }
  } else if (item.kind === 'ph') {
    element.className = 'od-aux od-ph';
    element.dataset['ph'] = item.sceneId;
    title.textContent = item.title;
    note.textContent = `尚未撰写${item.unitTitle ? ` · ${item.unitTitle}` : ''}`;
    element.append(text, button('开始撰写本场', 'start-scene', item.sceneId));
  } else if (item.kind === 'cont') {
    element.className = 'od-aux od-cont';
    title.textContent = '本场写完了？';
    note.textContent = `下一场：${item.unitTitle ? `${item.unitTitle} · ` : ''}${item.title}（尚未撰写）`;
    element.append(text, button('继续撰写下一场', 'continue-scene', item.sceneId));
  } else {
    element.className = 'od-aux od-cont';
    title.textContent = '这是目前最后一场';
    note.textContent = '可以直接在这里接着写下一场，或开始新的一集 / 幕。';
    const buttons = document.createElement('span');
    buttons.className = 'od-btns';
    buttons.append(
      button('新建下一场', 'add-scene', item.unitId),
      button('新建下一集 / 幕', 'add-unit', ''),
    );
    element.append(text, buttons);
  }
  return element;
}

/** Draws the view-only helpers between the blocks; they are never part of the script. */
export function drawAux(sheet: HTMLElement, items: readonly AuxItem[]): void {
  clearAux(sheet);
  const blocks = Array.from(sheet.children).filter(isBlockElement);
  const placeholders = new Map<string, HTMLElement>();
  const place = (item: AuxItem, before: HTMLElement | null): HTMLElement => {
    const element = auxElement(item);
    sheet.insertBefore(element, before);
    return element;
  };
  for (const item of items) {
    if (item.kind === 'act') continue;
    const element = place(item, item.before === null ? null : (blocks[item.before] ?? null));
    if (item.kind === 'ph') placeholders.set(item.sceneId, element);
  }
  for (const item of items) {
    if (item.kind !== 'act') continue;
    const before =
      item.before !== null
        ? (blocks[item.before] ?? null)
        : item.beforeScene
          ? (placeholders.get(item.beforeScene) ?? null)
          : null;
    place(item, before);
  }
}

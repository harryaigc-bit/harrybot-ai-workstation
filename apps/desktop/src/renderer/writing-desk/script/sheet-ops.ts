/**
 * Editing operations on the block list, as pure functions: each takes the blocks and a position or
 * selection and returns the new blocks with where the caret goes. The DOM controller applies the
 * result; nothing here touches the DOM or the engine.
 */
import { enterKind, cycleKind } from './script-kinds';
import type { BlockKind } from './script-kinds';
import { newBlock } from './sheet-model';
import type { SheetBlock } from './sheet-model';

export interface Position {
  readonly uid: string;
  readonly offset: number;
}

export interface Selection {
  readonly anchor: Position;
  readonly focus: Position;
}

export interface EditResult {
  readonly blocks: SheetBlock[];
  readonly caret: Position;
}

interface Span {
  readonly startIndex: number;
  readonly startOffset: number;
  readonly endIndex: number;
  readonly endOffset: number;
}

/** The selection in document order, as block indexes and offsets; null when a block is unknown. */
export function spanOf(blocks: readonly SheetBlock[], selection: Selection): Span | null {
  const a = blocks.findIndex((block) => block.uid === selection.anchor.uid);
  const f = blocks.findIndex((block) => block.uid === selection.focus.uid);
  if (a < 0 || f < 0) return null;
  const forward = a < f || (a === f && selection.anchor.offset <= selection.focus.offset);
  return forward
    ? {
        startIndex: a,
        startOffset: selection.anchor.offset,
        endIndex: f,
        endOffset: selection.focus.offset,
      }
    : {
        startIndex: f,
        startOffset: selection.focus.offset,
        endIndex: a,
        endOffset: selection.anchor.offset,
      };
}

export const collapsed = (position: Position): Selection => ({ anchor: position, focus: position });

/** True when the selection covers text (not just a caret). */
export function hasRange(selection: Selection): boolean {
  return (
    selection.anchor.uid !== selection.focus.uid ||
    selection.anchor.offset !== selection.focus.offset
  );
}

/** Headings that carry a scene and would disappear when the selection is replaced or deleted. */
export function removedSceneHeadings(
  blocks: readonly SheetBlock[],
  selection: Selection,
): number[] {
  const span = spanOf(blocks, selection);
  if (!span) return [];
  const gone: number[] = [];
  for (let index = span.startIndex + 1; index <= span.endIndex; index += 1) {
    if (blocks[index]?.kind === 'heading' && blocks[index]?.sceneId) gone.push(index);
  }
  return gone;
}

const clone = (blocks: readonly SheetBlock[]): SheetBlock[] =>
  blocks.map((block) => ({ ...block }));

/**
 * Replaces the selection with `text`. A line break in `text` starts a new block whose kind follows
 * the Enter map, so this is also Enter (`text` = "\n") and multi-line paste.
 */
export function replaceSelection(
  blocks: readonly SheetBlock[],
  selection: Selection,
  text: string,
): EditResult | null {
  const span = spanOf(blocks, selection);
  const startBlock = span ? blocks[span.startIndex] : undefined;
  const endBlock = span ? blocks[span.endIndex] : undefined;
  if (!span || !startBlock || !endBlock) return null;
  const head = startBlock.text.slice(0, span.startOffset);
  const tail = endBlock.text.slice(span.endOffset);
  const lines = text.split(/\r\n|\r|\n/);
  const next = clone(blocks);
  const first = next[span.startIndex];
  if (!first) return null;
  const inserted: SheetBlock[] = [];
  let kind: BlockKind = first.kind;
  for (let line = 1; line < lines.length; line += 1) {
    kind = enterKind(kind);
    inserted.push(newBlock(kind, lines[line] ?? ''));
  }
  let caret: Position;
  if (inserted.length === 0) {
    first.text = head + (lines[0] ?? '') + tail;
    caret = { uid: first.uid, offset: head.length + (lines[0] ?? '').length };
  } else {
    first.text = head + (lines[0] ?? '');
    const last = inserted[inserted.length - 1];
    if (!last) return null;
    caret = { uid: last.uid, offset: last.text.length };
    last.text += tail;
  }
  next.splice(span.startIndex + 1, span.endIndex - span.startIndex, ...inserted);
  return { blocks: next, caret };
}

/** Deletes the selected text (a collapsed selection deletes nothing). */
export function deleteSelection(
  blocks: readonly SheetBlock[],
  selection: Selection,
): EditResult | null {
  return replaceSelection(blocks, selection, '');
}

/** Backspace at the start of a block: its text joins the block above, which keeps its kind. */
export function mergeIntoPrevious(blocks: readonly SheetBlock[], uid: string): EditResult | null {
  const index = blocks.findIndex((block) => block.uid === uid);
  const previous = blocks[index - 1];
  const current = blocks[index];
  if (index <= 0 || !previous || !current) return null;
  const next = clone(blocks);
  const target = next[index - 1];
  if (!target) return null;
  const offset = previous.text.length;
  target.text = previous.text + current.text;
  next.splice(index, 1);
  return { blocks: next, caret: { uid: target.uid, offset } };
}

/** Delete at the end of a block: the text of the block below joins it. */
export function mergeNextInto(blocks: readonly SheetBlock[], uid: string): EditResult | null {
  const index = blocks.findIndex((block) => block.uid === uid);
  const current = blocks[index];
  const following = blocks[index + 1];
  if (!current || !following) return null;
  const next = clone(blocks);
  const target = next[index];
  if (!target) return null;
  const offset = current.text.length;
  target.text = current.text + following.text;
  next.splice(index + 1, 1);
  return { blocks: next, caret: { uid: target.uid, offset } };
}

/** Changes the element kind. A heading that changes kind stops being a scene heading. */
export function retype(blocks: readonly SheetBlock[], uid: string, kind: BlockKind): SheetBlock[] {
  return blocks.map((block) =>
    block.uid !== uid
      ? { ...block }
      : { ...block, kind, sceneId: kind === 'heading' ? block.sceneId : null },
  );
}

export function cycle(blocks: readonly SheetBlock[], uid: string, step: 1 | -1): SheetBlock[] {
  const kind = blocks.find((block) => block.uid === uid)?.kind;
  return kind ? retype(blocks, uid, cycleKind(kind, step)) : clone(blocks);
}

/** Moves one block up or down by one place (a heading moves alone, not its scene). */
export function move(
  blocks: readonly SheetBlock[],
  uid: string,
  step: -1 | 1,
): SheetBlock[] | null {
  const index = blocks.findIndex((block) => block.uid === uid);
  const target = index + step;
  if (index < 0 || target < 0 || target >= blocks.length) return null;
  const next = clone(blocks);
  const [moved] = next.splice(index, 1);
  if (!moved) return null;
  next.splice(target, 0, moved);
  return next;
}

/** A copy of the block directly below it; the copy is never a scene heading of the same scene. */
export function duplicate(blocks: readonly SheetBlock[], uid: string): EditResult | null {
  const index = blocks.findIndex((block) => block.uid === uid);
  const source = blocks[index];
  if (!source) return null;
  const copy = newBlock(source.kind, source.text);
  const next = clone(blocks);
  next.splice(index + 1, 0, copy);
  return { blocks: next, caret: { uid: copy.uid, offset: copy.text.length } };
}

/** Removes a block; the last remaining block is emptied into an action line instead. */
export function removeBlock(blocks: readonly SheetBlock[], uid: string): EditResult | null {
  const index = blocks.findIndex((block) => block.uid === uid);
  if (index < 0) return null;
  if (blocks.length === 1) {
    const only = newBlock('action');
    return { blocks: [only], caret: { uid: only.uid, offset: 0 } };
  }
  const next = clone(blocks);
  next.splice(index, 1);
  const neighbour = next[index] ?? next[index - 1];
  return neighbour
    ? { blocks: next, caret: { uid: neighbour.uid, offset: neighbour.text.length } }
    : null;
}

export function bindHeading(
  blocks: readonly SheetBlock[],
  uid: string,
  sceneId: string | null,
): SheetBlock[] {
  return blocks.map((block) =>
    block.uid === uid && block.kind === 'heading' ? { ...block, sceneId } : { ...block },
  );
}

/**
 * Starts a scene: a heading that carries the scene and an empty action line below it, inserted
 * before block `before` (the end when null). A script that is still blank reuses its empty heading.
 */
export function startScene(
  blocks: readonly SheetBlock[],
  sceneId: string,
  headingText: string,
  before: number | null,
): EditResult {
  const first = blocks[0];
  if (
    first?.kind === 'heading' &&
    !first.sceneId &&
    first.text.trim() === '' &&
    blocks.every((block) => block === first || block.text.trim() === '')
  ) {
    const action = blocks[1]?.kind === 'action' ? blocks[1] : null;
    const heading: SheetBlock = { ...first, text: headingText, sceneId };
    const body = action ? { ...action } : newBlock('action');
    const rest = blocks.slice(action ? 2 : 1).map((block) => ({ ...block }));
    return {
      blocks: [heading, body, ...rest],
      caret: { uid: body.uid, offset: 0 },
    };
  }
  const heading = newBlock('heading', headingText, sceneId);
  const body = newBlock('action');
  const next = clone(blocks);
  next.splice(before ?? next.length, 0, heading, body);
  return { blocks: next, caret: { uid: body.uid, offset: 0 } };
}

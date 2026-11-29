import { describe, expect, it } from 'vitest';
import { newBlock } from './sheet-model';
import type { SheetBlock } from './sheet-model';
import {
  bindHeading,
  collapsed,
  cycle,
  deleteSelection,
  duplicate,
  hasRange,
  mergeIntoPrevious,
  mergeNextInto,
  move,
  removeBlock,
  removedSceneHeadings,
  replaceSelection,
  retype,
  startScene,
} from './sheet-ops';

const texts = (blocks: readonly SheetBlock[]): string[] => blocks.map((block) => block.text);
const kinds = (blocks: readonly SheetBlock[]): string[] => blocks.map((block) => block.kind);

describe('replaceSelection (Enter and paste)', () => {
  it('splits a block at the caret: the tail moves to a new block of the next kind', () => {
    const heading = newBlock('heading', '1　渡轮站', 's1');
    const result = replaceSelection([heading], collapsed({ uid: heading.uid, offset: 2 }), '\n');
    expect(texts(result?.blocks ?? [])).toEqual(['1　', '渡轮站']);
    expect(kinds(result?.blocks ?? [])).toEqual(['heading', 'action']);
    expect(result?.blocks[0]?.sceneId).toBe('s1');
    expect(result?.caret).toEqual({ uid: result?.blocks[1]?.uid, offset: 0 });
  });

  it('follows the Enter map: character → dialogue → character', () => {
    const char = newBlock('char', '阿岚');
    const first = replaceSelection([char], collapsed({ uid: char.uid, offset: 2 }), '\n');
    expect(kinds(first?.blocks ?? [])).toEqual(['char', 'dialogue']);
    const dialogue = first?.blocks[1];
    const second = replaceSelection(
      first?.blocks ?? [],
      collapsed({ uid: dialogue?.uid ?? '', offset: 0 }),
      '\n',
    );
    expect(kinds(second?.blocks ?? [])).toEqual(['char', 'dialogue', 'char']);
  });

  it('keeps ids of the blocks it only edits', () => {
    const a = { ...newBlock('action', '你好'), id: 'e1' };
    const result = replaceSelection([a], collapsed({ uid: a.uid, offset: 1 }), '\n');
    expect(result?.blocks[0]?.id).toBe('e1');
    expect(result?.blocks[1]?.id).toBeNull();
  });

  it('inserts single-line text inside a block and puts the caret after it', () => {
    const a = newBlock('action', '头尾');
    const result = replaceSelection([a], collapsed({ uid: a.uid, offset: 1 }), '中间');
    expect(texts(result?.blocks ?? [])).toEqual(['头中间尾']);
    expect(result?.caret.offset).toBe(3);
  });

  it('pastes several lines into new blocks and carries the tail to the last one', () => {
    const a = newBlock('action', '头尾');
    const result = replaceSelection([a], collapsed({ uid: a.uid, offset: 1 }), '一\r\n二\n三');
    expect(texts(result?.blocks ?? [])).toEqual(['头一', '二', '三尾']);
    expect(kinds(result?.blocks ?? [])).toEqual(['action', 'action', 'action']);
    expect(result?.caret).toEqual({ uid: result?.blocks[2]?.uid, offset: 1 });
  });

  it('replaces a selection that spans blocks and removes the blocks in between', () => {
    const blocks = [
      newBlock('action', '甲乙'),
      newBlock('char', '丙'),
      newBlock('dialogue', '丁戊'),
    ];
    const result = replaceSelection(
      blocks,
      {
        anchor: { uid: blocks[0]?.uid ?? '', offset: 1 },
        focus: { uid: blocks[2]?.uid ?? '', offset: 1 },
      },
      'X',
    );
    expect(texts(result?.blocks ?? [])).toEqual(['甲X戊']);
    expect(kinds(result?.blocks ?? [])).toEqual(['action']);
  });

  it('accepts a backwards selection', () => {
    const blocks = [newBlock('action', '甲乙'), newBlock('action', '丙丁')];
    const result = deleteSelection(blocks, {
      anchor: { uid: blocks[1]?.uid ?? '', offset: 1 },
      focus: { uid: blocks[0]?.uid ?? '', offset: 1 },
    });
    expect(texts(result?.blocks ?? [])).toEqual(['甲丁']);
  });

  it('refuses an unknown position', () => {
    expect(
      replaceSelection([newBlock('action')], collapsed({ uid: 'nope', offset: 0 }), 'x'),
    ).toBeNull();
  });

  it('knows whether the selection covers text and which scene headings it would remove', () => {
    const blocks = [
      newBlock('action', '甲'),
      newBlock('heading', '2', 's2'),
      newBlock('action', '乙'),
    ];
    const across = {
      anchor: { uid: blocks[0]?.uid ?? '', offset: 0 },
      focus: { uid: blocks[2]?.uid ?? '', offset: 1 },
    };
    expect(hasRange(across)).toBe(true);
    expect(hasRange(collapsed(across.anchor))).toBe(false);
    expect(removedSceneHeadings(blocks, across)).toEqual([1]);
    expect(removedSceneHeadings(blocks, collapsed(across.anchor))).toEqual([]);
  });
});

describe('merging', () => {
  it('joins a block into the one above, which keeps its kind and id', () => {
    const above = { ...newBlock('char', '阿'), id: 'e1' };
    const below = newBlock('dialogue', '岚');
    const result = mergeIntoPrevious([above, below], below.uid);
    expect(texts(result?.blocks ?? [])).toEqual(['阿岚']);
    expect(result?.blocks[0]).toMatchObject({ id: 'e1', kind: 'char' });
    expect(result?.caret).toEqual({ uid: above.uid, offset: 1 });
  });

  it('does nothing for the first block, and joins the next block upwards on Delete', () => {
    const a = newBlock('action', '甲');
    const b = newBlock('action', '乙');
    expect(mergeIntoPrevious([a, b], a.uid)).toBeNull();
    expect(mergeNextInto([a, b], b.uid)).toBeNull();
    const result = mergeNextInto([a, b], a.uid);
    expect(texts(result?.blocks ?? [])).toEqual(['甲乙']);
    expect(result?.caret.offset).toBe(1);
  });

  it('turns a scene back into 未撰写 when its heading is merged away', () => {
    const blocks = [
      newBlock('action', '前'),
      newBlock('heading', '1', 's1'),
      newBlock('action', '后'),
    ];
    const result = mergeIntoPrevious(blocks, blocks[1]?.uid ?? '');
    expect(kinds(result?.blocks ?? [])).toEqual(['action', 'action']);
  });
});

describe('kind, move, duplicate, remove', () => {
  it('a heading that changes kind stops being a scene heading; its body joins the scene above', () => {
    const blocks = [
      newBlock('heading', '1', 's1'),
      newBlock('action'),
      newBlock('heading', '2', 's2'),
    ];
    const retyped = retype(blocks, blocks[2]?.uid ?? '', 'action');
    expect(retyped[2]).toMatchObject({ kind: 'action', sceneId: null });
    expect(retype(blocks, blocks[0]?.uid ?? '', 'heading')[0]?.sceneId).toBe('s1');
  });

  it('cycles with Tab and Shift+Tab', () => {
    const block = newBlock('char', 'x');
    expect(cycle([block], block.uid, 1)[0]?.kind).toBe('paren');
    expect(cycle([block], block.uid, -1)[0]?.kind).toBe('action');
  });

  it('moves a block one place and refuses to leave the script', () => {
    const [a, b, c] = [newBlock('action', 'a'), newBlock('action', 'b'), newBlock('action', 'c')];
    expect(texts(move([a, b, c], b.uid, -1) ?? [])).toEqual(['b', 'a', 'c']);
    expect(texts(move([a, b, c], b.uid, 1) ?? [])).toEqual(['a', 'c', 'b']);
    expect(move([a, b, c], a.uid, -1)).toBeNull();
    expect(move([a, b, c], c.uid, 1)).toBeNull();
  });

  it('duplicates a block without copying its scene or id', () => {
    const heading = { ...newBlock('heading', '1', 's1'), id: 'e1' };
    const result = duplicate([heading], heading.uid);
    expect(result?.blocks).toHaveLength(2);
    expect(result?.blocks[1]).toMatchObject({
      kind: 'heading',
      text: '1',
      sceneId: null,
      id: null,
    });
    expect(result?.caret.uid).toBe(result?.blocks[1]?.uid);
  });

  it('removes a block and moves the caret to a neighbour; the last block becomes an empty action line', () => {
    const [a, b] = [newBlock('action', 'a'), newBlock('char', 'b')];
    const removed = removeBlock([a, b], a.uid);
    expect(texts(removed?.blocks ?? [])).toEqual(['b']);
    expect(removed?.caret.uid).toBe(b.uid);
    const last = removeBlock([b], b.uid);
    expect(kinds(last?.blocks ?? [])).toEqual(['action']);
    expect(texts(last?.blocks ?? [])).toEqual(['']);
  });
});

describe('scenes', () => {
  it('binds a heading to a scene and only headings', () => {
    const [heading, action] = [newBlock('heading', 'x'), newBlock('action', 'y')];
    expect(bindHeading([heading, action], heading.uid, 's1')[0]?.sceneId).toBe('s1');
    expect(bindHeading([heading, action], action.uid, 's1')[1]?.sceneId).toBeNull();
    expect(bindHeading([{ ...heading, sceneId: 's1' }], heading.uid, null)[0]?.sceneId).toBeNull();
  });

  it('reuses the empty heading and action line of a blank script', () => {
    const blank = [newBlock('heading'), newBlock('action')];
    const result = startScene(blank, 's1', '1　渡轮站', null);
    expect(kinds(result.blocks)).toEqual(['heading', 'action']);
    expect(result.blocks[0]).toMatchObject({
      text: '1　渡轮站',
      sceneId: 's1',
      uid: blank[0]?.uid,
    });
    expect(result.caret.uid).toBe(blank[1]?.uid);
  });

  it('inserts a heading and an action line at the placeholder position', () => {
    const blocks = [
      newBlock('heading', '1', 's1'),
      newBlock('action', '写了'),
      newBlock('heading', '3', 's3'),
    ];
    const result = startScene(blocks, 's2', '2　档案馆', 2);
    expect(texts(result.blocks)).toEqual(['1', '写了', '2　档案馆', '', '3']);
    expect(result.blocks[2]).toMatchObject({ kind: 'heading', sceneId: 's2' });
    expect(result.caret).toEqual({ uid: result.blocks[3]?.uid, offset: 0 });
  });

  it('appends at the end when there is no later block', () => {
    const blocks = [newBlock('heading', '1', 's1'), newBlock('action', '写了')];
    expect(texts(startScene(blocks, 's2', '2', null).blocks)).toEqual(['1', '写了', '2', '']);
  });
});

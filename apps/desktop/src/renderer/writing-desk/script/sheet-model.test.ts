import { describe, expect, it } from 'vitest';
import type { ScriptBlockDto } from '@hairuibo/ipc-contracts';
import { cycleKind, enterKind, kindOfEngineType } from './script-kinds';
import {
  characterCount,
  groupHasBody,
  newBlock,
  scenesOf,
  sceneState,
  sheetFromBlocks,
} from './sheet-model';

const dto = (
  patch: Partial<ScriptBlockDto> & Pick<ScriptBlockDto, 'id' | 'index'>,
): ScriptBlockDto => ({
  documentId: 'd',
  sceneId: null,
  type: 'ACTION',
  text: '',
  attrsJson: null,
  marksJson: null,
  metadataJson: null,
  createdAt: '',
  updatedAt: '',
  ...patch,
});

describe('element kinds', () => {
  it('uses the approved Enter map', () => {
    expect(
      (
        ['heading', 'action', 'char', 'paren', 'dialogue', 'transition', 'shot', 'note'] as const
      ).map(enterKind),
    ).toEqual(['action', 'action', 'dialogue', 'dialogue', 'char', 'heading', 'action', 'action']);
  });

  it('cycles through all eight kinds with Tab and Shift+Tab', () => {
    expect(cycleKind('heading', 1)).toBe('action');
    expect(cycleKind('note', 1)).toBe('heading');
    expect(cycleKind('heading', -1)).toBe('note');
    expect(cycleKind('char', -1)).toBe('action');
  });

  it('maps engine block types both ways', () => {
    expect(kindOfEngineType('SCENE_HEADING')).toBe('heading');
    expect(kindOfEngineType('PARENTHETICAL')).toBe('paren');
  });
});

describe('sheet model', () => {
  it('loads blocks in engine order; only headings carry a scene', () => {
    const sheet = sheetFromBlocks([
      dto({ id: 'b', index: 1, type: 'ACTION', text: '正文', sceneId: 's1' }),
      dto({ id: 'a', index: 0, type: 'SCENE_HEADING', text: '1　渡轮站', sceneId: 's1' }),
    ]);
    expect(sheet.map((block) => [block.id, block.kind, block.sceneId])).toEqual([
      ['a', 'heading', 's1'],
      ['b', 'action', null],
    ]);
  });

  it('reads the scene of a heading from its attributes when the block has none', () => {
    const [heading] = sheetFromBlocks([
      dto({ id: 'a', index: 0, type: 'SCENE_HEADING', attrsJson: '{"sceneId":"s9"}' }),
    ]);
    expect(heading?.sceneId).toBe('s9');
  });

  it('derives the scene of every block from the nearest heading above it', () => {
    const blocks = [
      newBlock('action', '开场'),
      newBlock('heading', '1', 's1'),
      newBlock('action'),
      newBlock('heading', '2'),
      newBlock('action'),
      newBlock('heading', '3', 's3'),
    ];
    expect(scenesOf(blocks)).toEqual([null, 's1', 's1', null, null, 's3']);
  });

  it('finds written scenes, their group end and orphan headings', () => {
    const blocks = [
      newBlock('heading', '1　渡轮站', 's1'),
      newBlock('action', '她抵达。'),
      newBlock('heading', '旧标题'),
      newBlock('action'),
      newBlock('heading', '重复', 's1'),
      newBlock('heading', '2　档案馆', 's2'),
      newBlock('action'),
    ];
    const state = sceneState(blocks, new Set(['s1', 's2', 's3']));
    expect([...state.written.keys()]).toEqual(['s1', 's2']);
    expect(state.written.get('s1')).toMatchObject({ index: 0, end: 1, hasBody: true });
    expect(state.written.get('s2')).toMatchObject({ index: 5, end: 6, hasBody: false });
    expect(state.orphans.map((orphan) => [orphan.index, orphan.title])).toEqual([
      [2, '旧标题'],
      [4, '重复'],
    ]);
  });

  it('treats a heading of an unknown (deleted) scene as an orphan', () => {
    const state = sceneState([newBlock('heading', 'x', 'gone')], new Set(['s1']));
    expect(state.written.size).toBe(0);
    expect(state.orphans).toHaveLength(1);
  });

  it('knows whether a scene group has body text', () => {
    const blocks = [
      newBlock('heading', 'a', 's1'),
      newBlock('action', '  '),
      newBlock('heading', 'b'),
    ];
    expect(groupHasBody(blocks, 0)).toBe(false);
    blocks[1] = newBlock('action', '字');
    expect(groupHasBody(blocks, 0)).toBe(true);
  });

  it('counts characters without whitespace', () => {
    expect(characterCount([newBlock('action', '一 二\n三'), newBlock('char', 'A B')])).toBe(5);
  });
});

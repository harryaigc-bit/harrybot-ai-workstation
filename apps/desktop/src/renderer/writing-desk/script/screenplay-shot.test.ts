// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ScriptBlockDto } from '@hairuibo/ipc-contracts';
import { parseChineseScreenplay, parseCreativeImport } from '../creative-pack/creative-pack-format';
import { parseSceneBody } from '../../../main/agent/ollama-screenplay-format';
import { renderDouyinSubmission } from '../../../main/ipc/douyin-screenplay-export';
import { blockElement, readSheet } from './sheet-dom';
import { newBlock, sheetFromBlocks } from './sheet-model';
import { collapsed, replaceSelection, retype } from './sheet-ops';
import { attrsFor, planSync } from './sheet-sync';

it('validates imported rows and recognizes mislabeled shots in both JSON formats', () => {
  const rows = [
    null,
    { text: 1 },
    { type: 'ACTION', text: '镜头：街角。' },
    { type: {}, text: '车停了。' },
  ];
  for (const data of [
    { format: 'hairuibo-screenplay-json', blocks: rows },
    { format: 'hairuibo-creative-pack', version: 1, screenplay: rows },
  ]) {
    const parsed = parseCreativeImport(JSON.stringify(data));
    const blocks = parsed.kind === 'screenplay' ? parsed.blocks : parsed.screenplayBlocks;
    expect(blocks.map((block) => block.type)).toEqual(['SHOT', 'ACTION']);
  }
});

it('classifies shot labels, short-drama tags and movements without changing dialogue or actions', () => {
  const lines = [
    '第1场 内 教室 - 日',
    '镜头 01：黑板。',
    '【镜头】窗外。',
    '特写（慢镜）：粉笔落下。',
    '〖空镜〗△走廊里空无一人。',
    '△ 镜头缓慢推近。',
    '他看向镜头。',
    '镜头盖掉在地上。',
    '小林：镜头别动！',
    '切至：窗外。',
  ];
  const { blocks } = parseChineseScreenplay(lines.join('\n'));
  expect(blocks.map((block) => block.type)).toEqual([
    'SCENE_HEADING',
    'SHOT',
    'SHOT',
    'SHOT',
    'SHOT',
    'SHOT',
    'ACTION',
    'ACTION',
    'CHARACTER',
    'DIALOGUE',
    'TRANSITION',
  ]);
});

it('preserves shot lines in film and short drama AI output', () => {
  expect(parseSceneBody(['镜头：窗外。', '冷风穿堂。'], 'MOVIE')[0]?.type).toBe('SHOT');
  expect(parseSceneBody(['出场人物：无', '〖特写〗△水珠落下。'], 'SHORT_DRAMA')[1]?.type).toBe(
    'SHOT',
  );
});

it('retains the tagged performance and omits standalone camera instructions from submission', () => {
  const result = renderDouyinSubmission(
    [
      { index: 0, sceneId: null, type: 'SCENE_HEADING', text: '1-1教室日内' },
      { index: 1, sceneId: null, type: 'SHOT', text: '镜头：推近。' },
      { index: 2, sceneId: null, type: 'SHOT', text: '〖特写〗△粉笔落下。' },
    ],
    { acts: [] } as unknown as Parameters<typeof renderDouyinSubmission>[1],
  );
  expect(result).toContain('〖特写〗△粉笔落下。');
  expect(result).not.toContain('镜头：');
});

it('labels typed and pasted cues in the editor and persists SHOT', () => {
  const sheet = document.createElement('div');
  const action = newBlock('action');
  const node = blockElement(action);
  sheet.append(node);
  node.textContent = '镜头：街角。';
  const typed = readSheet(sheet, [action]);
  expect(node.dataset['t']).toBe('shot');
  expect(planSync(new Map(), typed).adds[0]?.type).toBe('SHOT');
  const pasted = replaceSelection(
    [action],
    collapsed({ uid: action.uid, offset: 0 }),
    '镜头：街角。\n车停了。\n近景：一双鞋。',
  );
  expect(pasted?.blocks.map((block) => block.kind)).toEqual(['shot', 'action', 'shot']);
});

it('recognizes old ACTION records and remembers a manual action override', () => {
  const old = { id: 'a', type: 'ACTION', text: '镜头：街角。', attrsJson: null } as ScriptBlockDto;
  const loaded = sheetFromBlocks([old]);
  expect(loaded[0]?.kind).toBe('shot');
  const action = retype(loaded, loaded[0]!.uid, 'action')[0]!;
  expect(sheetFromBlocks([{ ...old, attrsJson: attrsFor(action) }])[0]?.kind).toBe('action');
});

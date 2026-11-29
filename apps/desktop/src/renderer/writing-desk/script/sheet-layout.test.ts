import { describe, expect, it } from 'vitest';
import { newBlock } from './sheet-model';
import { SheetHistory } from './sheet-history';
import { headingTextFor, planAux } from './sheet-layout';
import type { OutlineScene } from './sheet-layout';

const scene = (
  id: string,
  title: string,
  unitId: string,
  extra: Partial<OutlineScene> = {},
): OutlineScene => ({
  id,
  title,
  location: null,
  timeOfDay: null,
  unitId,
  unitTitle: unitId === 'u1' ? '第1集' : '第2集',
  ...extra,
});
const scenes = [
  scene('s1', '场 1 · 渡轮站 清晨', 'u1'),
  scene('s2', '场 2 · 档案馆 夜', 'u1'),
  scene('s3', '场 3 · 旧码头', 'u2'),
];

describe('planAux', () => {
  it('shows a placeholder for every scene and an act divider with its progress when nothing is written', () => {
    const items = planAux(scenes, [newBlock('heading'), newBlock('action')]);
    expect(
      items.filter((item) => item.kind === 'ph').map((item) => item.kind === 'ph' && item.sceneId),
    ).toEqual(['s1', 's2', 's3']);
    const acts = items.filter((item) => item.kind === 'act');
    expect(acts.map((item) => item.kind === 'act' && [item.unitId, item.total, item.done])).toEqual(
      [
        ['u1', 2, 0],
        ['u2', 1, 0],
      ],
    );
    expect(items.some((item) => item.kind === 'cont' || item.kind === 'none')).toBe(false);
  });

  it('offers to continue with the next scene after the last written one', () => {
    const blocks = [newBlock('heading', '1　渡轮站', 's1'), newBlock('action', '她抵达。')];
    const items = planAux(scenes, blocks);
    expect(items.find((item) => item.kind === 'cont')).toMatchObject({ sceneId: 's2' });
    expect(items.find((item) => item.kind === 'act' && item.unitId === 'u1')).toMatchObject({
      done: 1,
      total: 2,
      before: 0,
    });
    expect(
      items.filter((item) => item.kind === 'ph').map((item) => item.kind === 'ph' && item.sceneId),
    ).toEqual(['s2', 's3']);
  });

  it('says it is the last scene when every outline scene has a heading', () => {
    const blocks = [
      newBlock('heading', '1', 's1'),
      newBlock('action'),
      newBlock('heading', '2', 's2'),
      newBlock('heading', '3', 's3'),
      newBlock('action'),
    ];
    const items = planAux(scenes, blocks);
    expect(items.find((item) => item.kind === 'none')).toMatchObject({
      unitId: 'u2',
      before: null,
    });
    expect(items.some((item) => item.kind === 'ph')).toBe(false);
  });

  it('puts a placeholder where its scene belongs in the outline order', () => {
    const blocks = [
      newBlock('heading', '1', 's1'),
      newBlock('action'),
      newBlock('heading', '3', 's3'),
      newBlock('action'),
    ];
    const items = planAux(scenes, blocks);
    expect(items.find((item) => item.kind === 'ph')).toMatchObject({ sceneId: 's2', before: 2 });
  });

  it('shows only dividers for an outline that has no scenes', () => {
    expect(planAux([], [newBlock('heading')])).toEqual([]);
  });
});

describe('headingTextFor', () => {
  it('uses the scene number, the location and the time', () => {
    expect(
      headingTextFor(
        scene('s1', '场 4 · 渡轮站 清晨', 'u1', { location: '渡轮站', timeOfDay: '清晨' }),
        0,
      ),
    ).toBe('4　渡轮站 — 清晨');
  });

  it('falls back to the title without the time, and to the position when unnumbered', () => {
    expect(headingTextFor(scene('s1', '档案馆 夜', 'u1', { timeOfDay: '夜' }), 2)).toBe(
      '3　档案馆 — 夜',
    );
  });
});

describe('SheetHistory', () => {
  const snap = (...texts: string[]) => ({
    blocks: texts.map((text) => newBlock('action', text)),
    caret: null,
  });

  it('undoes and redoes whole steps', () => {
    const history = new SheetHistory(snap(''));
    history.record(snap('a'), null, 0);
    history.record(snap('a', 'b'), null, 10);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['a']);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['']);
    expect(history.undo()).toBeNull();
    expect(history.redo()?.blocks.map((b) => b.text)).toEqual(['a']);
    expect(history.canRedo()).toBe(true);
  });

  it('merges quick typing in one block into one step', () => {
    const history = new SheetHistory(snap(''));
    history.record(snap('a'), 'b1', 0);
    history.record(snap('ab'), 'b1', 100);
    history.record(snap('abc'), 'b1', 200);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['']);
    expect(history.canUndo()).toBe(false);
  });

  it('starts a new step after a pause, in another block or after a seal', () => {
    const history = new SheetHistory(snap(''));
    history.record(snap('a'), 'b1', 0);
    history.record(snap('ab'), 'b1', 2000);
    history.record(snap('ab', 'c'), 'b2', 2100);
    history.record(snap('ab', 'cd'), 'b2', 2200);
    history.seal();
    history.record(snap('ab', 'cde'), 'b2', 2300);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['ab', 'cd']);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['ab']);
    expect(history.undo()?.blocks.map((b) => b.text)).toEqual(['a']);
  });

  it('drops the redo steps when something new is recorded and can be reset', () => {
    const history = new SheetHistory(snap(''));
    history.record(snap('a'), null, 0);
    history.undo();
    history.record(snap('x'), null, 5);
    expect(history.canRedo()).toBe(false);
    history.reset(snap('fresh'));
    expect(history.canUndo()).toBe(false);
  });

  it('does not share block objects with the caller', () => {
    const history = new SheetHistory(snap('a'));
    const live = snap('b');
    history.record(live, null, 0);
    live.blocks[0]!.text = 'changed';
    expect(history.undo()?.blocks[0]?.text).toBe('a');
    expect(history.redo()?.blocks[0]?.text).toBe('b');
  });
});

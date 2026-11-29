import { describe, expect, it } from 'vitest';
import { newBlock } from './sheet-model';
import { navigationTargets, sceneName } from './navigation-targets';

describe('plain screenplay navigation', () => {
  it('distinguishes repeated location names by number and rejects a conflicting numbered title', () => {
    const actual = newBlock('heading', '第2场 院子');
    const blocks = [actual, newBlock('action', '第二场正文')];
    const map = navigationTargets(
      [
        { id: 's1', title: '第1场 院子' },
        { id: 's2', title: '第2场 院子' },
      ],
      blocks,
    );
    expect(map.has('s1')).toBe(false);
    expect(map.get('s2')).toBe(actual.uid);
    expect(navigationTargets([{ id: 's1', title: '第1场 院子' }], blocks).size).toBe(0);
  });
  it('opens legacy numbered body instead of an empty linked heading without changing blocks', () => {
    const empty = newBlock('heading', '1　院子', 'scene-1');
    const actual = newBlock('heading', '第1场 内景 院子 日');
    const blocks = [empty, newBlock('action'), actual, newBlock('dialogue', '我们回家。')];
    const before = JSON.stringify(blocks);
    expect(
      navigationTargets([{ id: 'scene-1', title: '第1场：院子' }], blocks).get('scene-1'),
    ).toBe(actual.uid);
    expect(JSON.stringify(blocks)).toBe(before);
  });
  it('keeps explicit body bindings and rejects ambiguous legacy numbers', () => {
    const bound = newBlock('heading', '1　原稿', 's1');
    const blocks = [
      bound,
      newBlock('action', '已确认正文'),
      newBlock('heading', '第1场 另一稿'),
      newBlock('action', '草稿'),
    ];
    expect(navigationTargets([{ id: 's1', title: '第1场：原稿' }], blocks).get('s1')).toBe(
      bound.uid,
    );
    expect(
      navigationTargets(
        [
          { id: 's1', title: '渡口' },
          { id: 's2', title: '车站' },
        ],
        [
          newBlock('heading', '第1场 甲'),
          newBlock('action', '一'),
          newBlock('heading', '第1场 乙'),
          newBlock('action', '二'),
        ],
      ).size,
    ).toBe(0);
    expect(sceneName('第12场：十年汇款单')).toBe('十年汇款单');
  });
});

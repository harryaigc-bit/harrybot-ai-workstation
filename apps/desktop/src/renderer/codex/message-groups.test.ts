import { describe, expect, it } from 'vitest';
import { groupMessages } from './message-groups';

describe('tool history folding', () => {
  it('folds legacy read/query noise while preserving visible progress, errors and public replies', () => {
    const groups = groupMessages([
      { id: '1', role: 'activity', text: '正在查询创作功能' },
      { id: '2', role: 'activity', text: '查询创作功能完成' },
      { id: '2b', role: 'activity', text: '生成角色声纹与声音资产完成' },
      { id: '2c', role: 'activity', text: '将生成图片保存到作品完成' },
      { id: '2d', role: 'activity', text: 'Nano 真人质感精修完成' },
      { id: '3', role: 'activity', text: '执行创作操作未完成' },
      { id: 'progress:turn:characters', role: 'activity', text: '已建立角色：7 名' },
      { id: '4', role: 'assistant', text: '角色已保存，接下来写第一幕。' },
    ]);
    expect(groups.map((group) => group.collapsed)).toEqual([true, false, false, false]);
    expect(groups[0]?.messages).toHaveLength(5);
  });
});

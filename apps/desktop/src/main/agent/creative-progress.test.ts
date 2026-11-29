import { describe, expect, it } from 'vitest';
import { CreativeProgress } from './creative-progress';

describe('acknowledged creative progress', () => {
  it('counts distinct saved characters and structure, not queries or failures', () => {
    const progress = new CreativeProgress();
    const save = (action: string, id: string) =>
      progress.saved('execute_creative_action', { action }, { completed: true, result: { id } });
    expect(save('listCharactersByProject', 'ignored')).toBeNull();
    expect(
      progress.saved(
        'execute_creative_action',
        { action: 'createCharacter' },
        { completed: false },
      ),
    ).toBeNull();
    expect(save('createCharacter', 'one')?.text).toBe('已建立角色：1 名');
    expect(save('createCharacter', 'one')?.text).toBe('已建立角色：1 名');
    expect(save('createCharacter', 'two')?.text).toBe('已建立角色：2 名');
    expect(save('createAct', 'a')?.text).toBe('作品结构已保存：1 幕');
    expect(save('createScene', 'b')?.text).toBe('作品结构已保存：1 幕 · 1 场');
    expect(progress.saved('write_screenplay', {}, { saved: true, totalBlocks: 120 })?.text).toBe(
      '剧本已保存：120 段',
    );
    expect(progress.saved('write_screenplay', {}, { saved: false, totalBlocks: 120 })).toBeNull();
    expect(
      progress.saved(
        'execute_creative_action',
        { action: 'mapEditor.buildLocation' },
        {
          completed: true,
          result: { applied: true, buildingCount: 3, roadCount: 2, waterCount: 1, landscapeCount: 14 },
        },
      )?.text,
    ).toBe('已构建 3D 故事场景：3 栋建筑 · 2 条道路 · 1 处水系 · 14 处景观构件');
  });
});

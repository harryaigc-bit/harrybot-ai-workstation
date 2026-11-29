/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { setupDesk } from '../testing/desk-harness';

const desk = setupDesk('analysis');

const stats = (): Record<string, string> =>
  Object.fromEntries(
    [...desk.host.querySelectorAll('.grid3 .card')].map((card) => [
      card.children[0]?.textContent ?? '',
      card.children[1]?.textContent ?? '',
    ]),
  );

describe('分析', () => {
  it('shows the ten approved figures read from the service, not stored numbers', async () => {
    await desk.mount((fake) => {
      const work = fake.seedWork('潮汐之下', 'MOVIE');
      fake.seedOutline(work.storyId, [
        { title: '第一幕', scenes: [{ title: '场 1' }, { title: '场 2' }] },
        { title: '第二幕' },
      ]);
      fake.seedWorld(work.storyId, 'RULE', '魔法有代价');
      fake.seedWorld(work.storyId, 'FACTION', '潮汐会');
      fake.seedWorld(work.storyId, 'FACTION', '灯塔守望者');
    });
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('作品统计');
    expect(stats()).toEqual({
      幕: '2',
      序列: '1',
      场: '2',
      Beat: '0',
      剧本字数: '0',
      人物: '0',
      世界规则: '1',
      '阵营 / 组织': '2',
      资料: '0',
      故事事件: '0',
    });
    expect(desk.fake.api.getWritingOverview).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: desk.fake.works[0]?.storyId,
    });
    expect(desk.host.querySelector('.pending')).toBeNull();
  });

  it('says so when there is nothing to analyse yet', async () => {
    await desk.mount((fake) => {
      fake.seedWork('潮汐之下', 'MOVIE');
    });
    expect(desk.host.querySelector('.pending')?.textContent).toContain('当前数据为 0');
  });

  it('names the first unit after the work category: 集 for a short drama, 幕 / 集 before it is chosen', async () => {
    await desk.mount((fake) => {
      fake.seedWork('雾港纪事', 'SHORT_DRAMA');
    });
    expect(Object.keys(stats())[0]).toBe('集');

    await desk.mount((fake) => {
      fake.seedWork('未分类作品');
    });
    expect(Object.keys(stats())[0]).toBe('幕/集');
  });

  it('reports a failed read instead of showing zeros', async () => {
    await desk.mount((fake) => {
      fake.seedWork('潮汐之下', 'MOVIE');
      fake.api.getWritingOverview.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '概览读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('概览读取失败');
    expect(desk.host.querySelector('.grid3')).toBeNull();
  });
});

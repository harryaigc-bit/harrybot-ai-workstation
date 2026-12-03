import { describe, expect, it } from 'vitest';
import { searchWorkstationHelp, workstationHelpContext } from './workstation-help';

describe('built-in workstation help', () => {
  it('indexes the user manual and finds the new location of legacy project facts', () => {
    expect(searchWorkstationHelp('')).toHaveLength(13);
    expect(searchWorkstationHelp('项目事实')[0]?.id).toBe('guide-database-facs');
    const answer = workstationHelpContext('旧版项目事实在哪里？');
    expect(answer).toContain('项目共享资料');
    expect(answer).toContain('数据库 → 专业库 → 作品集');
  });

  it('includes the update steps and omits help context from a creative request', () => {
    expect(workstationHelpContext('怎么检查更新？')).toContain('检查更新');
    expect(workstationHelpContext('写一场关于失去的剧本')).toBeNull();
  });
});

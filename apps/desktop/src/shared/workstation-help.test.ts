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
    expect(workstationHelpContext('怎么检查更新？')).toContain('立即更新');
    expect(workstationHelpContext('写一场关于失去的剧本')).toBeNull();
  });

  it('finds the Gemini MCP setup, public endpoint risks, and revocation in the manual and assistant help', () => {
    expect(searchWorkstationHelp('Tailscale Funnel')[0]?.id).toBe('guide-settings');
    expect(workstationHelpContext('新用户怎么配置 Gemini MCP？')).toContain('tailscale funnel --bg --https=443 43128');
    expect(workstationHelpContext('MCP 的反向代理会被攻击或封号吗？')).toContain('公开可达的地址可能被扫描');
    expect(workstationHelpContext('Gemini MCP 怎么撤销授权？')).toContain('停止并撤销授权');
    expect(workstationHelpContext('写一场攻击 MCP 服务器导致停电的戏')).toBeNull();
  });
});

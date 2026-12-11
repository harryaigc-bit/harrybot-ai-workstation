// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import {
  searchWorkstationHelp,
  workstationHelpChapters,
  workstationHelpContext,
  workstationHelpMarkdown,
} from '../../shared/workstation-help';
import { WorkstationHelp } from './WorkstationHelp';

afterEach(() => vi.restoreAllMocks());

it('provides current chapters and answers Chinese and English help questions', () => {
  expect(workstationHelpChapters[0]?.id).toBe('guide-overview');
  expect(searchWorkstationHelp('续写包').slice(0, 3).map(({ id }) => id)).toContain('guide-exchange');
  expect(workstationHelpContext('哈睿波特 AI 工作站使用指南')).toContain('快速开始');
  expect(workstationHelpContext('Gemini MCP 怎么连接？')).toContain('测试连通性');
  expect(workstationHelpContext('How do I use Tela?')).toContain('本地显卡');
  expect(workstationHelpContext('请直接续写第三场')).toBeNull();
});

it('opens the quick start and copies the complete guide as plain Markdown', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const writeText = vi.fn().mockResolvedValue(undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const initialActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    await act(async () => root.render(<WorkstationHelp />));
    expect(host.querySelector('[aria-expanded="true"]')?.textContent).toContain('快速开始');
    expect(host.textContent).toContain('做完第一场');
    const button = [...host.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === '复制完整指南',
    );
    expect(button).toBeDefined();
    await act(async () => button?.click());
    expect(writeText).toHaveBeenCalledWith(workstationHelpMarkdown);
    expect(workstationHelpMarkdown).toContain('给 AI 的操作与验证规则');
    expect(workstationHelpMarkdown).not.toContain('<!-- id:');
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已复制完整指南');
  } finally {
    await act(async () => root.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = initialActEnvironment;
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
    host.remove();
  }
});

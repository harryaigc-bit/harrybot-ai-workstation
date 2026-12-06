import { describe, expect, it } from 'vitest';
import { formatConversationMarkdown } from './conversation-export';

describe('formatConversationMarkdown', () => {
  it('exports user and humanized assistant messages while dropping raw activity noise', () => {
    const md = formatConversationMarkdown(
      [
        { id: '1', role: 'user', text: '帮我规划第 1 场冲突' },
        {
          id: 'progress:1:error:x',
          role: 'activity',
          text: 'Error invoking remote method IpcRejectionError: {"code":"X"}',
        },
        {
          id: '2',
          role: 'assistant',
          text: '已完成 `SCENE_HEADING` 与第 1 场拆分，返回 saved=true。',
        },
      ],
      {
        title: '十方烬大纲',
        providerLabel: 'Antigravity',
        projectName: '十方烬',
      },
    );
    expect(md).toContain('# 对话记录 · 十方烬大纲');
    expect(md).toContain('**项目**：十方烬');
    expect(md).toContain('## 我');
    expect(md).toContain('帮我规划第 1 场冲突');
    expect(md).toContain('## Antigravity');
    expect(md).toContain('场次标题');
    expect(md).toContain('已保存');
    expect(md).not.toContain('IpcRejectionError');
    expect(md).not.toContain('saved=true');
  });
});

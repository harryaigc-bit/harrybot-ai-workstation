import { describe, expect, it } from 'vitest';
import {
  formatActivityText,
  formatFriendlyError,
  humanizeTechnicalText,
  parseAssistantBlocks,
  summarizeAutoComposedPrompt,
} from './assistant-message-format';

describe('assistant message formatting for creators', () => {
  it('renders review and partial receipts without presenting a pending candidate as a failed save', () => {
    expect(humanizeTechnicalText('回执：`saved=false`，`pendingReview=true`').clean).toBe('回执：待审核');
    expect(humanizeTechnicalText('回执：{ "pendingReview": true, "saved": true }').clean)
      .toBe('回执：{ 部分已保存，部分待审核 }');
    expect(humanizeTechnicalText('回执：`saved=false`').clean).toBe('回执：未保存');
  });

  it('replaces technical flags, tool names, local paths, and raw UUIDs with creator language', () => {
    const raw = [
      '已调用角色声纹工具，返回 `saved=true`，文档 ID：`10000000-0000-4000-8000-000000000011`。',
      '已生成第 4 场的[暴雨停电夜天井](<C:/Users/DemoUser/.codex/generated_images/10000000-0000-4000-8000-000000000012/exec-demo1234.png>)。',
      '请粘贴：`C:\\Users\\DemoUser\\.codex\\generated_images\\exec-1234.png`。',
      '按 `SCENE_HEADING` 与 `DIALOGUE` 写入；音频来自 Windows SAPI；未调用 `save_generated_image`。',
    ].join('\n');
    const result = humanizeTechnicalText(raw);
    expect(result.hadTechnicalArtifacts).toBe(true);
    expect(result.clean).toContain('已保存');
    expect(result.clean).toContain('暴雨停电夜天井');
    expect(result.clean).toContain('本地生成图片');
    expect(result.clean).toContain('场次标题');
    expect(result.clean).toContain('对白');
    expect(result.clean).toContain('系统内置语音');
    expect(result.clean).toContain('图片保存工具');
    expect(result.clean).not.toContain('saved=true');
    expect(result.clean).not.toContain('10000000-0000-4000-8000-000000000011');
    expect(result.clean).not.toContain('C:/Users');
    expect(result.clean).not.toContain('C:\\Users');
    expect(result.clean).not.toContain('Windows SAPI');
  });

  it('parses headings, lists, tables, and fenced code blocks (including unclosed streaming fences)', () => {
    const markdown = [
      '## 本次已完成',
      '',
      '- **陈样本** 已入库',
      '- 老周钥匙已校对',
      '',
      '| 项目 | 状态 |',
      '| --- | --- |',
      '| 剧本 | 已保存 |',
      '',
      '```json',
      '{"status": "ok"}',
      '```',
      '',
      '```python',
      'print("streaming...")',
    ].join('\n');
    const blocks = parseAssistantBlocks(markdown);
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'list', 'table', 'code', 'code']);
    expect(blocks[1]).toEqual({
      kind: 'list',
      ordered: false,
      items: ['**陈样本** 已入库', '老周钥匙已校对'],
    });
    expect(blocks[3]).toEqual({ kind: 'code', lang: 'json', content: '{"status": "ok"}' });
    expect(blocks[4]).toEqual({ kind: 'code', lang: 'python', content: 'print("streaming...")' });
  });

  it.each(['1. ', '- ', '```typescript 示例'])('handles the unfinished streamed line %j', (line) => {
    expect(parseAssistantBlocks('操作步骤\n' + line)).toEqual([
      { kind: 'paragraph', text: '操作步骤' },
      { kind: 'paragraph', text: line },
    ]);
  });

  it('summarizes auto-composed machine prompts while leaving normal user text untouched', () => {
    const autoPrompt =
      '请为作品《雾巷旧事：临河街28号》的数据库条目「陈样本（声纹）」（workEntryId=10000000-0000-4000-8000-000000000013，类型=SOUND）生成并入库「声纹频谱图与音色样本」。1) 先用 agent_context 与 read_writing 查看本作品画风；usageNotes: 基频 104Hz';
    const summary = summarizeAutoComposedPrompt(autoPrompt);
    expect(summary).not.toBeNull();
    expect(summary?.summary).toContain('请为作品《雾巷旧事：临河街28号》的数据库条目「陈样本（声纹）」生成并入库「声纹频谱图与音色样本」');
    expect(summary?.summary).not.toContain('workEntryId');
    expect(summary?.details).toContain('10000000-0000-4000-8000-000000000013');

    const outlineAutoPrompt =
      '请为作品《雾巷旧事》（storyId=10000000-0000-4000-8000-000000000014）补全故事大纲中缺失的「场景目的」和「剧情节拍」。\n1) 先用 read_writing 读取本作品大纲；';
    const outlineSummary = summarizeAutoComposedPrompt(outlineAutoPrompt);
    expect(outlineSummary).not.toBeNull();
    expect(outlineSummary?.summary).toContain('请为作品《雾巷旧事》补全故事大纲中缺失的「场景目的」和「剧情节拍」');
    expect(outlineSummary?.summary).not.toContain('storyId=');

    expect(summarizeAutoComposedPrompt('帮我检查第1场提示词进度')).toBeNull();
  });

  it('strips uppercase technical error prefixes cleanly', () => {
    expect(
      formatFriendlyError('CODEX_TURN_FAILED：Codex 任务未完成，请检查账号额度后重试。'),
    ).toBe('Codex 任务未完成，请检查账号额度后重试。');
    expect(
      formatFriendlyError('GEMINI_DISCONNECTED：Antigravity 连接已断开，请重新连接。'),
    ).toBe('Antigravity 连接已断开，请重新连接。');
  });

  it('turns wrapped IpcRejectionError activity lines into clean creator text', () => {
    const activity =
      "执行创作操作未完成：Error invoking remote method 'hairuibo:writing:world-create': " +
      'IpcRejectionError: {"code":"HAIRUIBO_PROJECT_E_0016","message":"请求参数无效：status 不符合要求","context":{"field":"status"}}';
    const formatted = formatActivityText(activity);
    expect(formatted).toBe('执行创作操作未完成：请求参数无效：status 不符合要求');
    expect(formatted).not.toContain('IpcRejectionError');
    expect(formatted).not.toContain('{');
  });
});

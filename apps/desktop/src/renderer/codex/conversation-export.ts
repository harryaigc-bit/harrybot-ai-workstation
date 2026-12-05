import type { CodexMessage } from '../../shared/codex';
import { humanizeTechnicalText, summarizeAutoComposedPrompt } from './assistant-message-format';

export interface ConversationExportMeta {
  readonly title?: string;
  readonly providerLabel: string;
  readonly projectName?: string;
}

/**
 * Formats an assistant conversation into clean, readable Markdown suitable for archiving or
 * pasting into Web Gemini as creative context, stripping internal tool logs and JSON errors.
 */
export function formatConversationMarkdown(
  messages: readonly CodexMessage[],
  meta: ConversationExportMeta,
): string {
  const title = meta.title?.trim() || '创作对话';
  const exportedAt = new Date().toLocaleString('zh-CN', { hour12: false });
  const visible = messages.filter((m) => m.role === 'user' || m.role === 'assistant');

  const lines: string[] = [
    `# 对话记录 · ${title}`,
    '',
    `- **项目**：${meta.projectName?.trim() || '未命名项目'}`,
    `- **助手引擎**：${meta.providerLabel}`,
    `- **导出时间**：${exportedAt}`,
    `- **有效消息**：${visible.length} 条`,
    '',
    '---',
  ];

  if (visible.length === 0) {
    lines.push('', '（当前对话暂无消息）');
    return lines.join('\n');
  }

  for (const msg of visible) {
    lines.push('');
    if (msg.role === 'user') {
      lines.push('## 我');
      lines.push('');
      const composed = summarizeAutoComposedPrompt(msg.text);
      lines.push(composed ? composed.summary : msg.text.trim());
    } else {
      lines.push(`## ${meta.providerLabel}`);
      lines.push('');
      if (msg.imageId && msg.text === 'GPT Image') {
        lines.push('（已生成图片）');
      } else {
        const cleaned = humanizeTechnicalText(msg.text).clean;
        lines.push(cleaned || msg.text.trim());
      }
    }
  }

  return lines.join('\n');
}

/** Trigger a client-side UTF-8 file download in the desktop renderer without needing host paths. */
export function downloadTextFile(filename: string, content: string): void {
  const safeName = filename.replace(/[\\/:*?"<>|]+/gu, '_').trim() || 'export.md';
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

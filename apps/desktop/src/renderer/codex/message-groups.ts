import type { CodexMessage } from '../../shared/codex';

type MessageGroup = { id: string; messages: CodexMessage[]; collapsed: boolean };

const FOLDED_TOOL_LABELS =
  /^(?:正在)?(读取项目与角色|读取作品与剧本|保存作品资料|写入剧本|查询创作功能|执行创作操作|查询参考库|生成提示词|生成三视图|生成角色声纹与声音资产|生成场景或道具参考|Nano 制作图去噪|将生成图片保存到作品|查看项目图片|读取角色参考图|保存四视图总图、裁切与超分|裁切与超分已有总图|Nano 真人质感精修)(?:中…?|完成)?$/;

const isErrorActivity = (message: CodexMessage): boolean =>
  message.role === 'activity' && message.id.includes(':error:');

/** Fold old low-level activity and bursts of retry errors without changing saved conversation records. */
export function groupMessages(messages: CodexMessage[]): MessageGroup[] {
  const groups: MessageGroup[] = [];
  for (let i = 0; i < messages.length; ) {
    const message = messages[i]!;
    if (isErrorActivity(message)) {
      let end = i + 1;
      while (end < messages.length && isErrorActivity(messages[end]!)) end += 1;
      const run = messages.slice(i, end);
      groups.push({ id: message.id, messages: run, collapsed: run.length >= 2 });
      i = end;
      continue;
    }
    const collapsed =
      message.role === 'activity' &&
      !message.id.startsWith('progress:') &&
      FOLDED_TOOL_LABELS.test(message.text);
    const previous = groups.at(-1);
    if (collapsed && previous?.collapsed && !isErrorActivity(previous.messages[0]!)) {
      previous.messages.push(message);
    } else {
      groups.push({ id: message.id, messages: [message], collapsed });
    }
    i += 1;
  }
  return groups;
}

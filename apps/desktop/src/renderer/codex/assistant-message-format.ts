export type InlineToken =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'bold'; readonly text: string }
  | { readonly kind: 'italic'; readonly text: string }
  | { readonly kind: 'tag'; readonly text: string }
  | { readonly kind: 'link'; readonly label: string; readonly href: string };

export type MessageBlock =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: 'quote'; readonly text: string }
  | { readonly kind: 'table'; readonly headers: readonly string[]; readonly rows: readonly string[][] }
  | { readonly kind: 'code'; readonly lang: string; readonly content: string }
  | { readonly kind: 'hr' };

const CODE_ERROR_PREFIX = /^(?:CODEX|GEMINI|HAIRUIBO)_[A-Z0-9_]+[：:]\s*/u;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SAVED_FLAG = /[`"]?\bsaved[`"]?\s*[:：=]\s*(true|false)\b[`"]?/giu;
const REVIEW_FLAG = /[`"]?\bpendingReview[`"]?\s*[:：=]\s*true\b[`"]?/giu;
const RECEIPT_SEPARATORS = /[\s,，、和与&]+/u;

const TOKEN_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/`?saved\s*[:=]\s*true`?/gi, '已保存'],
  [/`?saved\s*[:=]\s*false`?/gi, '未保存'],
  [/`?completed\s*[:=]\s*true`?/gi, '已完成'],
  [/`?completed\s*[:=]\s*false`?/gi, '未完成'],
  [/`?upscale\.status\s*[:=]\s*complete`?/gi, '超分已完成'],
  [/`?upscale\.status\s*[:=]\s*pending`?/gi, '超分待完成'],
  [/`SCENE_HEADING`/g, '场次标题'],
  [/`ACTION`/g, '动作描写'],
  [/`CHARACTER`/g, '人物'],
  [/`DIALOGUE`/g, '对白'],
  [/`PARENTHETICAL`/g, '表演提示'],
  [/`TRANSITION`/g, '转场'],
  [/`TURNAROUND`/g, '四视图总图'],
  [/`FACE_CLOSEUP`/g, '面部特写'],
  [/`PORTRAIT`/g, '正面图'],
  [/`SIDE_VIEW`/g, '侧面图'],
  [/`BACK_VIEW`/g, '背面图'],
  [/`VOICEPRINT`/g, '声纹图'],
  [/`VOICE_SAMPLE`/g, '试听音频'],
  [/`save_generated_image`/g, '图片保存工具'],
  [/`generate_character_voiceprint`/g, '角色声纹工具'],
  [/`save_character_sheet`/g, '四视图入库工具'],
  [/`process_character_sheet`/g, '四视图重切工具'],
  [/`refine_character_sheet`/g, 'Nano 真人精修工具'],
  [/`agent_context`/g, '项目信息读取'],
  [/`read_writing`/g, '剧本读取'],
  [/`write_screenplay`/g, '剧本写入'],
  [/`write_work`/g, '作品资料保存'],
  [/`execute_creative_action`/g, '创作操作'],
  [/`list_creative_actions`/g, '创作功能目录'],
  [/`portfolio\.(?:LOAD|MUTATE|PREPARATION|SEGMENT_VIEW|WORKSPACE_SAVE)`/g, '作品集工具'],
  [/\bWindows SAPI\b/gi, '系统内置语音'],
];

const LOCAL_FILE_LINK_RE = /\[([^\]\n]+)\]\(\s*<?((?:[a-zA-Z]:[\\/]|\/Users\/|\/home\/|file:\/\/)[^)>\s]+)>?\s*\)/g;
const RAW_LOCAL_PATH_RE = /`?(?:[a-zA-Z]:[\\/][^\s`'"()<>[\]]+|\/(?:Users|home)\/[^\s`'"()<>[\]]+)`?/g;

/** Strip internal uppercase error prefixes (e.g., `CODEX_TURN_FAILED：`) for display. */
export function formatFriendlyError(raw: string): string {
  const cleaned = raw.trim().replace(CODE_ERROR_PREFIX, '');
  return cleaned || '操作未完成，请稍后重试。';
}

const IPC_REJECTION_RE =
  /(?:Error invoking remote method '[^']+':\s*)?IpcRejectionError:\s*(\{[\s\S]*\})/;

/** Format runtime activity lines for creators without exposing raw Electron/IPC JSON blobs. */
export function formatActivityText(raw: string): string {
  let text = raw.trim();
  const match = IPC_REJECTION_RE.exec(text);
  if (match?.[1]) {
    try {
      const parsed = JSON.parse(match[1]) as { message?: unknown };
      const replacement =
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : '请求参数无效，请检查后重试';
      text = text.replace(IPC_REJECTION_RE, replacement);
    } catch {
      text = text.replace(/Error invoking remote method '[^']+':\s*/gu, '');
    }
  } else {
    text = text.replace(/Error invoking remote method '[^']+':\s*/gu, '');
  }
  const { clean } = humanizeTechnicalText(text);
  return clean || raw.trim();
}

/**
 * Summarize long machine-generated prompts dispatched by UI buttons (e.g., WorkLibrary / ThreeViewControl)
 * so the creator sees a clean intent line with expandable technical details.
 */
export function summarizeAutoComposedPrompt(
  text: string,
): { summary: string; details: string } | null {
  const trimmed = text.trim();
  const looksComposed =
    /\b(?:workEntryId|characterId|stateId|assetId|voiceprintAssetId|audioAssetId|storyId)=/i.test(
      trimmed,
    ) ||
    /(?:1\)\s*先用\s*(?:agent_context|read_writing)|先读取该状态适用场次的正文|先读取角色基础资料与相关剧本场次)/u.test(
      trimmed,
    );
  if (!looksComposed) return null;

  const withoutParens = trimmed.replace(
    /[（(]\s*(?:workEntryId|characterId|stateId|assetId|storyId|类型|voiceprintAssetId|audioAssetId)[^）)]*[）)]/gi,
    '',
  );
  const firstClause =
    withoutParens.split(/(?:\n|1\)|先用|先读取|usageNotes[:：]|promptDescription[:：])/u)[0]?.trim() ??
    '';
  const cleanSummary = firstClause
    .replace(UUID_RE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[，、,;；:：\s]+$/u, '');
  const summary =
    cleanSummary.length >= 6
      ? `${cleanSummary}。`
      : '已按软件内所选条目向助手发起自动创作任务。';
  return { summary, details: trimmed };
}

/**
 * Replace internal tool tokens, return flags, local disk paths, and raw UUIDs in creator prose
 * with readable Chinese equivalents.
 */
export function humanizeTechnicalText(raw: string): {
  clean: string;
  hadTechnicalArtifacts: boolean;
} {
  let clean = raw;
  let hadTechnicalArtifacts = false;

  const mark = (before: string, after: string): string => {
    if (after !== before) hadTechnicalArtifacts = true;
    return after;
  };

  clean = mark(
    clean,
    clean.replace(LOCAL_FILE_LINK_RE, (_m, label: string) => label.trim() || '本地文件'),
  );
  clean = mark(
    clean,
    clean.replace(RAW_LOCAL_PATH_RE, (matched) =>
      /\.(?:png|jpe?g|webp|gif|bmp)(?:`?)$/i.test(matched) ? '本地生成图片' : '本地文件',
    ),
  );

  clean = mark(clean, clean.replace(/[^。；;！？\n{}]+/gu, (phrase) => {
    const flags = [...phrase.matchAll(SAVED_FLAG)];
    const reviews = [...phrase.matchAll(REVIEW_FLAG)];
    if (flags.length !== 1 || reviews.length !== 1) return phrase;
    const [saved] = flags;
    const [review] = reviews;
    if (!saved || !review) return phrase;
    const [first, second] = saved.index < review.index ? [saved, review] : [review, saved];
    const between = phrase.slice(first.index + first[0].length, second.index);
    const partial = saved[1]?.toLowerCase() === 'true';
    if (!between || between.replace(RECEIPT_SEPARATORS, '') === '') {
      return phrase.slice(0, first.index) + (partial ? '部分已保存，部分待审核' : '待审核') +
        phrase.slice(second.index + second[0].length);
    }
    return phrase.replace(SAVED_FLAG, partial ? '部分已保存' : '候选已保存').replace(REVIEW_FLAG, '待审核');
  }));

  for (const [pattern, replacement] of TOKEN_REPLACEMENTS) {
    clean = mark(clean, clean.replace(pattern, replacement));
  }

  // Remove parenthetical technical ID clauses first so punctuation stays tidy.
  clean = mark(
    clean,
    clean.replace(
      /[（(][^）)\n]*(?:documentId|storyId|workEntryId|characterId|stateId|assetId|文档\s*ID)\s*[：:=]?\s*`?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`?[^）)\n]*[）)]/gi,
      (full) => {
        const inner = full
          .slice(1, -1)
          .replace(
            /[，,、;；]?\s*(?:文档\s*ID|documentId|storyId|workEntryId|characterId|stateId|assetId)\s*[：:=]?\s*`?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`?/gi,
            '',
          )
          .replace(/^[，,、;；\s]+|[，,、;；\s]+$/gu, '');
        return inner ? `（${inner}）` : '';
      },
    ),
  );

  clean = mark(clean, clean.replace(new RegExp(`\`?${UUID_RE.source}\`?`, 'gi'), ''));
  clean = clean
    .replace(/\(\s*\)|（\s*）/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/([：:])\s*([，,。；;])/g, '$2');

  return { clean: clean.trim(), hadTechnicalArtifacts };
}

function isTableDivider(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim().replace(/\\\|/gu, '|'));
}

/** Parse assistant Markdown into structured display blocks (headings, lists, quotes, tables, fenced code). */
export function parseAssistantBlocks(source: string): MessageBlock[] {
  const normalized = source.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MessageBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = /^```([^\s`]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? '')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: 'code', lang, content: codeLines.join('\n') });
      continue;
    }

    if (/^(?:---+|===+|\*\*\*+)$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        kind: 'heading',
        level: headingMatch[1]?.length ?? 3,
        text: headingMatch[2]?.trim() ?? '',
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', text: quoteLines.join('\n') });
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableDivider(lines[i + 1] ?? '')
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        rows.push(splitTableRow(lines[i] ?? ''));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    const ulMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
    const olMatch = /^\s*\d+[.)、]\s+(.+)$/.exec(line);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      const itemPattern = ordered ? /^\s*\d+[.)、]\s+(.+)$/ : /^\s*[-*•]\s+(.+)$/;
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        const match = itemPattern.exec(cur);
        if (match) {
          items.push((match[1] ?? '').trim());
          i += 1;
        } else if (cur.trim() && /^\s{2,}/.test(cur) && items.length > 0) {
          items[items.length - 1] = `${items[items.length - 1]}\n${cur.trim()}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }

    const paraLines = [line];
    i += 1;
    while (i < lines.length) {
      const cur = lines[i] ?? '';
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^```/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^(?:---+|===+|\*\*\*+)$/.test(curTrim) ||
        /^\s*[-*•]\s+/.test(cur) ||
        /^\s*\d+[.)、]\s+/.test(cur) ||
        (cur.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

const INLINE_PATTERN =
  /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https:\/\/[^)\s]+\)|\*[^*\n]+\*)/g;

/** Tokenize inline bold, italic, soft backtick tag, and safe https links without HTML injection. */
export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const full = match[0];
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ kind: 'text', text: text.slice(lastIndex, start) });
    }
    if (full.startsWith('**') && full.endsWith('**')) {
      tokens.push({ kind: 'bold', text: full.slice(2, -2) });
    } else if (full.startsWith('`') && full.endsWith('`')) {
      tokens.push({ kind: 'tag', text: full.slice(1, -1) });
    } else if (full.startsWith('[')) {
      const linkMatch = /^\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)$/.exec(full);
      if (linkMatch) {
        tokens.push({ kind: 'link', label: linkMatch[1] ?? '', href: linkMatch[2] ?? '' });
      } else {
        tokens.push({ kind: 'text', text: full });
      }
    } else if (full.startsWith('*') && full.endsWith('*')) {
      tokens.push({ kind: 'italic', text: full.slice(1, -1) });
    } else {
      tokens.push({ kind: 'text', text: full });
    }
    lastIndex = start + full.length;
  }
  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', text: text.slice(lastIndex) });
  }
  return tokens;
}

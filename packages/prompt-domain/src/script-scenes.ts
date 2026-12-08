export interface PromptScriptBlock {
  id: string;
  index: number;
  type: string;
  text: string;
  sceneId?: string | null;
}
export interface PromptScriptScene {
  headingBlockId: string;
  title: string;
  headingTextLength: number;
  index: number;
  sceneId: string | null;
  blockIds: string[];
  blocks?: readonly PromptScriptBlock[];
  text: string;
  estimatedDurationSeconds: number | null;
  sceneNumber: number | null;
}
const CN_DIGIT: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
function parseChineseOrArabicNumber(raw: string): number {
  const token = raw.trim();
  if (!token) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token);
  let total = 0;
  let current = 0;
  let seen = false;
  for (const ch of token) {
    if (ch in CN_DIGIT) {
      current = CN_DIGIT[ch]!;
      seen = true;
    } else if (ch === '十') {
      total += (current === 0 && !seen ? 1 : current) * 10;
      current = 0;
      seen = true;
    } else if (ch === '百') {
      total += (current === 0 && !seen ? 1 : current) * 100;
      current = 0;
      seen = true;
    } else {
      return NaN;
    }
  }
  return seen ? total + current : NaN;
}
const NUM_TOKEN = '(?:\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+)';
const DURATION_EXPR =
  `(?:(${NUM_TOKEN})\\s*(?:小时|时|hours?|hrs?|h(?![a-zA-Z]))\\s*)?` +
  `(?:(${NUM_TOKEN})\\s*(?:分钟|分|minutes?|mins?|m(?![a-zA-Z]))\\s*)?` +
  `(?:(${NUM_TOKEN})\\s*(?:秒钟|秒|seconds?|secs?|s(?![a-zA-Z])))?`;
function computeDurationMatch(hours?: string, minutes?: string, seconds?: string): number | null {
  if (!hours && !minutes && !seconds) return null;
  let total = 0;
  if (hours) {
    const h = parseChineseOrArabicNumber(hours);
    if (!Number.isFinite(h) || h < 0) return null;
    total += h * 3600;
  }
  if (minutes) {
    const m = parseChineseOrArabicNumber(minutes);
    if (!Number.isFinite(m) || m < 0) return null;
    total += m * 60;
  }
  if (seconds) {
    const s = parseChineseOrArabicNumber(seconds);
    if (!Number.isFinite(s) || s < 0) return null;
    total += s;
  }
  const rounded = Math.round(total * 10) / 10;
  return Number.isFinite(rounded) && rounded > 0 ? rounded : null;
}
export function parseSceneEstimatedDurationSeconds(text: string): number | null {
  const normalized = text.trim();
  if (!normalized) return null;
  const labelledPatterns = [
    new RegExp(
      `(?:预计(?:视频)?(?:时长|时间)|本场(?:预计)?(?:时长|时间)|目标(?:时长|时间)|estimated|duration)\\s*[:：]?\\s*约?\\s*${DURATION_EXPR}`,
      'iu',
    ),
    new RegExp(`(?:视频|本场)?(?:时长|耗时)\\s*[:：]?\\s*约?\\s*${DURATION_EXPR}`, 'iu'),
  ];
  for (const pattern of labelledPatterns) {
    const match = pattern.exec(normalized);
    if (match) {
      const value = computeDurationMatch(match[1], match[2], match[3]);
      if (value !== null) return value;
    }
  }
  const standalonePattern = new RegExp(
    `(?:^|[\\s（(【\\[,，;；])约?\\s*${DURATION_EXPR}(?=$|[\\s）)】\\],，;；])`,
    'giu',
  );
  let match: RegExpExecArray | null;
  while ((match = standalonePattern.exec(normalized)) !== null) {
    const value = computeDurationMatch(match[1], match[2], match[3]);
    if (value !== null) return value;
    if (match[0].length === 0) break;
  }
  return null;
}
export function parseSceneOrdinal(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const patterns: readonly RegExp[] = [
    new RegExp(`第\\s*(${NUM_TOKEN})\\s*场`, 'u'),
    new RegExp(`^场\\s*(${NUM_TOKEN})(?:\\b|[^\\d])`, 'u'),
    /^scene\s*#?\s*(\d{1,4})\b/i,
    /^(\d{1,4})\s*(?:[.、:：)\]】]|\s+)/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(trimmed);
    if (!match?.[1]) continue;
    const value = parseChineseOrArabicNumber(match[1]);
    if (Number.isInteger(value) && value > 0) return value;
  }
  return null;
}
const EXPLICIT_DURATION_LINE =
  /(?:预计(?:视频)?(?:时长|时间)|本场(?:预计)?(?:时长|时间)|目标(?:时长|时间)|时长\s*[:：]|duration\s*[:：]|estimated\s*[:：])/iu;
const SETUP_LABELS =
  '(?:场景需求|道具需求|美术需求|服装需求|化妆需求|音效需求|灯光需求|出场人物|人物|角色|制作备注|拍摄备注|导演备注|备注)';
const NON_PERFORMABLE_HEADER_RE = new RegExp(
  `^(?:[【〖\\[]\\s*${SETUP_LABELS}\\s*[】〗\\]]|${SETUP_LABELS}\\s*[：:])`,
  'u',
);
const SETUP_BULLET_LINE_RE = /^(?:[-•·*]\s+|\d+[.、]\s+)/u;
const NON_WORD_CHAR_RE = /[\s\p{P}\p{S}]/gu;
export interface EstimatePerformableSceneOptions {
  readonly workKind?: 'MOVIE' | 'SHORT_DRAMA';
  readonly storedEstimatedDurationSeconds?: number | null;
}
function countVisibleChars(text: string): number {
  return text.replace(NON_WORD_CHAR_RE, '').length;
}
function stripSetupLines(text: string): string {
  const kept: string[] = [];
  let inSetupList = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      inSetupList = false;
      continue;
    }
    if (NON_PERFORMABLE_HEADER_RE.test(trimmed)) {
      inSetupList = true;
      continue;
    }
    if (inSetupList && SETUP_BULLET_LINE_RE.test(trimmed)) {
      continue;
    }
    inSetupList = false;
    kept.push(trimmed);
  }
  return kept.join('\n');
}
export function countPerformableSceneChars(
  scene: Pick<PromptScriptScene, 'blocks' | 'text'>,
): number {
  if (scene.blocks && scene.blocks.length > 0) {
    let chars = 0;
    let inSetupBlock = false;
    for (const block of scene.blocks) {
      if (block.type === 'SCENE_HEADING' || block.type === 'NOTE') {
        inSetupBlock = false;
        continue;
      }
      const trimmed = block.text.trim();
      if (!trimmed) {
        inSetupBlock = false;
        continue;
      }
      if (NON_PERFORMABLE_HEADER_RE.test(trimmed)) {
        inSetupBlock = true;
        continue;
      }
      if (inSetupBlock && SETUP_BULLET_LINE_RE.test(trimmed)) {
        continue;
      }
      inSetupBlock = false;
      const cleaned = stripSetupLines(trimmed);
      if (block.type === 'CHARACTER') continue;
      chars += countVisibleChars(cleaned);
    }
    return chars;
  }
  const lines = scene.text.split(/\r?\n/);
  const body = lines.slice(1).join('\n');
  return countVisibleChars(stripSetupLines(body));
}
export function estimatePerformableSceneSeconds(
  scene: Pick<PromptScriptScene, 'blocks' | 'text' | 'estimatedDurationSeconds'>,
  options?: EstimatePerformableSceneOptions,
): number | null {
  if (
    typeof scene.estimatedDurationSeconds === 'number' &&
    Number.isFinite(scene.estimatedDurationSeconds) &&
    scene.estimatedDurationSeconds >= 5
  ) {
    return Math.round(scene.estimatedDurationSeconds * 10) / 10;
  }
  if (
    typeof options?.storedEstimatedDurationSeconds === 'number' &&
    Number.isFinite(options.storedEstimatedDurationSeconds) &&
    options.storedEstimatedDurationSeconds >= 5
  ) {
    return Math.round(options.storedEstimatedDurationSeconds * 10) / 10;
  }
  const isShortDrama = options?.workKind === 'SHORT_DRAMA';
  let rawSeconds = 0;
  let performableChars = 0;
  if (scene.blocks && scene.blocks.length > 0) {
    let inSetupBlock = false;
    for (const block of scene.blocks) {
      if (block.type === 'SCENE_HEADING' || block.type === 'NOTE') {
        inSetupBlock = false;
        continue;
      }
      const trimmed = block.text.trim();
      if (!trimmed) {
        inSetupBlock = false;
        continue;
      }
      if (NON_PERFORMABLE_HEADER_RE.test(trimmed)) {
        inSetupBlock = true;
        continue;
      }
      if (inSetupBlock && SETUP_BULLET_LINE_RE.test(trimmed)) {
        continue;
      }
      inSetupBlock = false;
      if (block.type === 'CHARACTER') {
        rawSeconds += 0.35;
        continue;
      }
      const cleaned = stripSetupLines(trimmed);
      const chars = countVisibleChars(cleaned);
      if (chars === 0) continue;
      performableChars += chars;
      if (block.type === 'DIALOGUE') {
        rawSeconds += chars / (isShortDrama ? 5.0 : 4.2) + 0.4;
      } else if (block.type === 'PARENTHETICAL') {
        rawSeconds += Math.max(0.5, chars / 12);
      } else {
        rawSeconds += chars / (isShortDrama ? 10.0 : 8.0);
      }
    }
  } else {
    performableChars = countPerformableSceneChars(scene);
    rawSeconds = performableChars / (isShortDrama ? 8.5 : 6.5);
  }
  if (performableChars === 0 || !Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    return null;
  }
  const snapped = Math.round(rawSeconds / 5) * 5;
  return Math.min(1800, Math.max(10, snapped));
}
export function promptScriptScenes(blocks: readonly PromptScriptBlock[]): PromptScriptScene[] {
  const ordered = [...blocks].sort((left, right) => left.index - right.index);
  const starts = ordered.flatMap((block, index) => (block.type === 'SCENE_HEADING' ? [index] : []));
  return starts.flatMap((start, index) => {
    const heading = ordered[start];
    if (!heading) return [];
    const scene = ordered.slice(start, starts[index + 1] ?? ordered.length);
    if (
      !scene.some((block) => !['SCENE_HEADING', 'NOTE'].includes(block.type) && block.text.trim())
    )
      return [];
    let estimatedDurationSeconds = parseSceneEstimatedDurationSeconds(heading.text);
    if (estimatedDurationSeconds === null) {
      let inLeadingNotes = true;
      for (let i = 1; i < scene.length; i += 1) {
        const block = scene[i]!;
        if (block.type !== 'NOTE') inLeadingNotes = false;
        if (!inLeadingNotes && i >= 8) break;
        if (block.type === 'NOTE' || EXPLICIT_DURATION_LINE.test(block.text)) {
          estimatedDurationSeconds = parseSceneEstimatedDurationSeconds(block.text);
          if (estimatedDurationSeconds !== null) break;
        }
      }
    }
    const title = heading.text.trim() || `第${index + 1}场`;
    return [
      {
        headingBlockId: heading.id,
        title,
        headingTextLength: heading.text.length,
        index,
        sceneId: heading.sceneId ?? null,
        blockIds: scene.map((block) => block.id),
        blocks: scene,
        text: scene.map((block) => block.text).join('\n'),
        estimatedDurationSeconds,
        sceneNumber: parseSceneOrdinal(title),
      },
    ];
  });
}

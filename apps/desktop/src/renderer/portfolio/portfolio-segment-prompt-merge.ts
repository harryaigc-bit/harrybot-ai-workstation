import type { PortfolioPromptBindingView } from '@hairuibo/portfolio-domain';
import { sanitizeCompiledPromptText } from '@hairuibo/shared-types';

export interface ShotTiming {
  readonly startSeconds?: number;
  readonly endSeconds?: number;
}

export interface BuildMergedSegmentPromptInput {
  readonly bindings: readonly PortfolioPromptBindingView[];
  readonly allowedCharacterNames?: readonly string[];
  readonly segmentDurationSeconds?: number;
}

export interface MergedSegmentPromptResult {
  readonly text: string;
  readonly shotCount: number;
  readonly structured: boolean;
  readonly language: 'zh' | 'en' | 'unknown';
}

interface ParsedShotEntry {
  readonly seconds: number;
  readonly body: string;
}

interface ParsedH3Prompt {
  readonly language: 'zh' | 'en';
  readonly preamble?: string;
  readonly summary?: string;
  readonly retention?: string;
  readonly refPrefix?: string;
  readonly relationsText?: string;
  readonly hadReferenceLine: boolean;
  readonly continuityState?: string;
  readonly shots: readonly ParsedShotEntry[];
  readonly soundscape?: string;
  readonly music?: string;
}

const DEFAULT_SOUNDSCAPES = new Set([
  '以画面内可见动作对应的环境声和必要音效为主，不新增无依据声源。',
  'Use ambience and necessary effects corresponding to visible actions; do not invent unsupported sound sources.',
]);

const DEFAULT_MUSICS = new Set([
  '无；除非用户明确要求非叙事配乐。',
  'None, unless the user explicitly requests non-narrative music.',
]);

const NO_EXTERNAL_MEDIA_RE = /^(无外部参考素材。?|No external reference media\.?)$/i;
const PICTURE_IN_BODY_RE = /<Picture\s+\d+>/i;

/** Formats seconds into H3 timecode `MM:SS.mmm` matching h3-prompt-director. */
export function formatH3Timestamp(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalMilliseconds = Math.max(0, Math.round(safeSeconds * 1000));
  const minutes = Math.floor(totalMilliseconds / 60_000);
  const remaining = totalMilliseconds % 60_000;
  const wholeSeconds = Math.floor(remaining / 1000);
  const milliseconds = remaining % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readFiniteNonNegNumber(
  record: Record<string, unknown> | null,
  keys: readonly string[],
): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return val;
    }
  }
  return undefined;
}

function timingFromShotRecord(shot: Record<string, unknown>): ShotTiming {
  const timing = asRecord(shot['timing']);
  const startSeconds = readFiniteNonNegNumber(timing, ['start', 'startTime', 'startSeconds']);
  let endSeconds = readFiniteNonNegNumber(timing, ['end', 'endTime', 'endSeconds']);
  if (endSeconds === undefined) {
    const duration = readFiniteNonNegNumber(shot, ['durationSeconds', 'duration']);
    if (duration !== undefined && duration > 0) {
      endSeconds = (startSeconds ?? 0) + duration;
    }
  }
  return {
    ...(startSeconds !== undefined ? { startSeconds } : {}),
    ...(endSeconds !== undefined ? { endSeconds } : {}),
  };
}

function findMatchingShotTiming(
  shots: readonly Record<string, unknown>[],
  targetShotId: string | undefined,
): ShotTiming | null {
  if (targetShotId) {
    const exact = shots.find((shot) => shot['id'] === targetShotId);
    if (exact) return timingFromShotRecord(exact);
  } else if (shots.length === 1 && shots[0]) {
    return timingFromShotRecord(shots[0]);
  }
  return null;
}

/** Extracts segment-local shot start/end timestamps from a prompt version's `sourceDirectorIR`. */
export function extractShotTiming(version: PortfolioPromptBindingView['version']): ShotTiming {
  const versionObj = asRecord(version);
  if (!versionObj) return {};

  const targetShotId = typeof versionObj['shotId'] === 'string' ? versionObj['shotId'] : undefined;
  const ir = asRecord(versionObj['sourceDirectorIR']);
  if (!ir) return {};

  const legacy = asRecord(ir['legacy']);
  const legacySegments = Array.isArray(legacy?.['segments']) ? legacy['segments'] : [];
  const legacyShots: Record<string, unknown>[] = [];
  for (const seg of legacySegments) {
    const segObj = asRecord(seg);
    const shots = Array.isArray(segObj?.['shots']) ? segObj['shots'] : [];
    for (const shot of shots) {
      const shotObj = asRecord(shot);
      if (shotObj) legacyShots.push(shotObj);
    }
  }
  const fromLegacy = findMatchingShotTiming(legacyShots, targetShotId);
  if (fromLegacy && (fromLegacy.startSeconds !== undefined || fromLegacy.endSeconds !== undefined)) {
    return fromLegacy;
  }

  const scenes = Array.isArray(ir['scenes']) ? ir['scenes'] : [];
  const sceneShots: Record<string, unknown>[] = [];
  for (const scene of scenes) {
    const sceneObj = asRecord(scene);
    const shots = Array.isArray(sceneObj?.['shots']) ? sceneObj['shots'] : [];
    for (const shot of shots) {
      const shotObj = asRecord(shot);
      if (shotObj) sceneShots.push(shotObj);
    }
  }
  const fromScenes = findMatchingShotTiming(sceneShots, targetShotId);
  return fromScenes ?? {};
}

function parseTimecode(minutes: string, seconds: string, millis: string): number {
  return Number(minutes) * 60 + Number(seconds) + Number(millis) / 1000;
}

function splitSections(groupBody: string): ReadonlyMap<string, string> {
  const headingRe =
    /^(摘要|保留分析|详细描述|整体声景|非叙事配乐|Summary|Retention analysis|Detailed description|Overall soundscape|Non-narrative music):[ \t]*$/gm;
  const matches = [...groupBody.matchAll(headingRe)];
  const sections = new Map<string, string>();
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i]!;
    const name = current[1]!;
    const contentStart = (current.index ?? 0) + current[0].length;
    const nextMatch = matches[i + 1];
    const contentEnd = nextMatch?.index ?? groupBody.length;
    const content = groupBody.slice(contentStart, contentEnd).trim();
    if (!sections.has(name)) {
      sections.set(name, content);
    }
  }
  return sections;
}

function parseDetailedSection(
  detailText: string,
  language: 'zh' | 'en',
): {
  refPrefix?: string;
  relationsText?: string;
  hadReferenceLine: boolean;
  continuityState?: string;
  shots: readonly ParsedShotEntry[];
} | null {
  const shotLineRe = /^\[Shot\s+\d+\]\s+At\s+(\d{2}):(\d{2})\.(\d{3}),\s*/gm;
  const shotMatches = [...detailText.matchAll(shotLineRe)];
  if (shotMatches.length === 0) return null;

  const firstShotIndex = shotMatches[0]!.index ?? 0;
  const headerBlock = detailText.slice(0, firstShotIndex).trim();

  let refPrefix: string | undefined;
  let relationsText: string | undefined;
  let hadReferenceLine = false;
  let continuityState: string | undefined;

  if (headerBlock) {
    const lines = headerBlock
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const refLabelRe = language === 'en' ? /^(.*?)Reference relationships:\s*(.*)$/ : /^(.*?)参考关系：\s*(.*)$/;
    const statePrefixRe = language === 'en' ? /^Continuity state:/ : /^承接状态：/;

    for (const line of lines) {
      const refMatch = line.match(refLabelRe);
      if (refMatch && !hadReferenceLine) {
        hadReferenceLine = true;
        const prefixPart = (refMatch[1] ?? '').trim();
        const relPart = (refMatch[2] ?? '').trim();
        if (prefixPart) refPrefix = prefixPart;
        if (relPart) relationsText = relPart;
        continue;
      }
      if (statePrefixRe.test(line)) {
        continuityState = continuityState ? `${continuityState}\n${line}` : line;
        continue;
      }
      if (!refPrefix && /^\[[^\]]+\]/.test(line)) {
        refPrefix = line;
      }
    }
  }

  const shots: ParsedShotEntry[] = [];
  for (let i = 0; i < shotMatches.length; i += 1) {
    const match = shotMatches[i]!;
    const bodyStart = (match.index ?? 0) + match[0].length;
    const nextMatch = shotMatches[i + 1];
    const bodyEnd = nextMatch?.index ?? detailText.length;
    const body = detailText.slice(bodyStart, bodyEnd).trim();
    const seconds = parseTimecode(match[1]!, match[2]!, match[3]!);
    shots.push({ seconds, body });
  }

  return {
    ...(refPrefix ? { refPrefix } : {}),
    ...(relationsText ? { relationsText } : {}),
    hadReferenceLine,
    ...(continuityState ? { continuityState } : {}),
    shots,
  };
}

function parseH3Prompt(rawPrompt: string): ParsedH3Prompt | null {
  const normalized = rawPrompt.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const zhGroupRe = /^=====\s*提示词组\s+\d+\s*=====\s*$/m;
  const enGroupRe = /^=====\s*Prompt Group\s+\d+\s*=====\s*$/m;

  const enMatch = normalized.match(enGroupRe);
  const zhMatch = normalized.match(zhGroupRe);
  const groupMatch = enMatch ?? zhMatch;
  if (!groupMatch || groupMatch.index === undefined) return null;

  const language: 'zh' | 'en' = enMatch ? 'en' : 'zh';
  const preamble = normalized.slice(0, groupMatch.index).trim();
  const groupBody = normalized.slice(groupMatch.index + groupMatch[0].length).trim();

  const sections = splitSections(groupBody);
  const detailText = sections.get(language === 'en' ? 'Detailed description' : '详细描述');
  if (!detailText) return null;

  const parsedDetail = parseDetailedSection(detailText, language);
  if (!parsedDetail || parsedDetail.shots.length === 0) return null;

  const summary = sections.get(language === 'en' ? 'Summary' : '摘要');
  const retention = sections.get(language === 'en' ? 'Retention analysis' : '保留分析');
  const soundscape = sections.get(language === 'en' ? 'Overall soundscape' : '整体声景');
  const music = sections.get(language === 'en' ? 'Non-narrative music' : '非叙事配乐');

  return {
    language,
    ...(preamble ? { preamble } : {}),
    ...(summary ? { summary } : {}),
    ...(retention ? { retention } : {}),
    ...(parsedDetail.refPrefix ? { refPrefix: parsedDetail.refPrefix } : {}),
    ...(parsedDetail.relationsText ? { relationsText: parsedDetail.relationsText } : {}),
    hadReferenceLine: parsedDetail.hadReferenceLine,
    ...(parsedDetail.continuityState ? { continuityState: parsedDetail.continuityState } : {}),
    shots: parsedDetail.shots,
    ...(soundscape ? { soundscape } : {}),
    ...(music ? { music } : {}),
  };
}

function uniqueNonEmpty(values: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    const trimmed = val?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function dedupeAudioSection(
  values: readonly (string | undefined)[],
  defaults: ReadonlySet<string>,
): string | undefined {
  const unique = uniqueNonEmpty(values);
  if (unique.length === 0) return undefined;
  const nonDefault = unique.filter((item) => !defaults.has(item));
  return (nonDefault.length > 0 ? nonDefault : unique).join('\n');
}

function splitRelationItems(relationsText: string): readonly string[] {
  const trimmed = relationsText.trim();
  if (!trimmed || NO_EXTERNAL_MEDIA_RE.test(trimmed)) return [];
  return trimmed
    .split(/\s*[；;]\s*(?=<(?:Picture|Video|Audio|Media|Ref)\s+\d+>)/i)
    .map((item) => item.trim())
    .filter(Boolean);
}

function canonicalRelationKey(item: string, ignorePictureIndex: boolean): string {
  return ignorePictureIndex ? item.replace(/^<Picture\s+\d+>/i, '<Picture>') : item;
}

function shouldKeepRelationItem(item: string, allowedSet: ReadonlySet<string>): boolean {
  const zhSupport = item.match(/[，,]\s*支持\s+([^；;\n]+)/);
  const enSupport = item.match(/,\s*supporting\s+([^;；\n]+)/i);
  const supportMatch = zhSupport ?? enSupport;
  if (!supportMatch) return true;
  const targets = supportMatch[1]!
    .split(/\s*\+\s*/)
    .map((name) => name.trim())
    .filter(Boolean);
  return targets.some((target) => allowedSet.has(target));
}

function buildReferenceLine(
  parsedEntries: readonly ParsedH3Prompt[],
  language: 'zh' | 'en',
  allowedCharacterNames: readonly string[] | undefined,
  mergedShotsText: string,
): string | undefined {
  const prefixes = uniqueNonEmpty(parsedEntries.map((entry) => entry.refPrefix));
  let combinedPrefix = prefixes.join(' ');

  const canFilterByCharacters =
    allowedCharacterNames !== undefined && !PICTURE_IN_BODY_RE.test(mergedShotsText);

  const seenKeys = new Set<string>();
  const collectedItems: string[] = [];
  let hadNoExternalPlaceholder = false;

  for (const entry of parsedEntries) {
    if (!entry.relationsText) continue;
    if (NO_EXTERNAL_MEDIA_RE.test(entry.relationsText.trim())) {
      hadNoExternalPlaceholder = true;
      continue;
    }
    for (const item of splitRelationItems(entry.relationsText)) {
      const key = canonicalRelationKey(item, canFilterByCharacters);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      collectedItems.push(item);
    }
  }

  let finalItems = collectedItems;
  if (canFilterByCharacters) {
    const allowedSet = new Set(allowedCharacterNames.map((n) => n.trim()).filter(Boolean));
    finalItems = collectedItems.filter((item) => shouldKeepRelationItem(item, allowedSet));
    let nextPictureIndex = 0;
    finalItems = finalItems.map((item) =>
      /^<Picture\s+\d+>/i.test(item)
        ? item.replace(/^<Picture\s+\d+>/i, () => `<Picture ${++nextPictureIndex}>`)
        : item,
    );
  }

  const label = language === 'en' ? 'Reference relationships: ' : '参考关系：';
  if (finalItems.length > 0) {
    const separator = language === 'en' ? '; ' : '；';
    const relationClause = `${label}${finalItems.join(separator)}`;
    return combinedPrefix ? `${combinedPrefix} ${relationClause}` : relationClause;
  }

  if (canFilterByCharacters) {
    // When no reference items remain after character filtering, strip `[reference generation]`.
    combinedPrefix = combinedPrefix.replace(/\[reference generation\]/gi, '').trim();
    if (combinedPrefix) return combinedPrefix;
    return undefined;
  }

  if (hadNoExternalPlaceholder || parsedEntries.some((entry) => entry.hadReferenceLine)) {
    const fallbackText =
      language === 'en' ? 'No external reference media.' : '无外部参考素材。';
    const relationClause = `${label}${fallbackText}`;
    return combinedPrefix ? `${combinedPrefix} ${relationClause}` : relationClause;
  }

  return combinedPrefix || undefined;
}

function extractSubjectNameByIndex(
  bindings: readonly PortfolioPromptBindingView[],
  parsedEntries?: readonly ParsedH3Prompt[],
): ReadonlyMap<number, string> {
  const map = new Map<number, string>();
  for (const binding of bindings) {
    const ir = asRecord(binding.version?.['sourceDirectorIR']);
    const legacy = asRecord(ir?.['legacy']);
    const subjects = Array.isArray(legacy?.['subjects']) ? legacy['subjects'] : [];
    subjects.forEach((subj, idx) => {
      const subjObj = asRecord(subj);
      const identity = asRecord(subjObj?.['identity']);
      const name = typeof identity?.['name'] === 'string' ? identity['name'].trim() : '';
      if (name && !map.has(idx + 1)) {
        map.set(idx + 1, name);
      }
    });
  }
  for (const entry of parsedEntries ?? []) {
    if (!entry.relationsText) continue;
    for (const item of splitRelationItems(entry.relationsText)) {
      const match = item.match(
        /<Picture\s+(\d+)>[：:].*?(?:[，,]\s*(?:支持|supporting)\s+)([^；;\n+]+)/i,
      );
      if (!match) continue;
      const idx = Number(match[1]);
      const name = match[2]!.trim();
      if (Number.isFinite(idx) && idx > 0 && name && !map.has(idx)) {
        map.set(idx, name);
      }
    }
  }
  return map;
}

/**
 * Structurally merges multiple shot-level H3 prompts within a single segment into one unified H3 group prompt
 * (and cleans unused `<Picture N>` character references on single-shot segments when safe).
 * Falls back to raw concatenation for non-H3 or plain-text prompts.
 */
export function buildMergedSegmentPrompt(
  input: BuildMergedSegmentPromptInput,
): MergedSegmentPromptResult {
  const validEntries = input.bindings
    .map((binding) => ({
      binding,
      rawPrompt: binding.version?.prompt?.trim() ?? '',
    }))
    .filter((entry) => entry.rawPrompt.length > 0);

  if (validEntries.length === 0) {
    return { text: '', shotCount: 0, structured: false, language: 'unknown' };
  }

  const parsedEntries: ParsedH3Prompt[] = [];
  for (const entry of validEntries) {
    const parsed = parseH3Prompt(entry.rawPrompt);
    if (!parsed) {
      const fallbackMap = extractSubjectNameByIndex(input.bindings);
      const cleanedPlain = sanitizeCompiledPromptText(
        validEntries.map((item) => item.rawPrompt).join('\n\n'),
        {
          ...(input.allowedCharacterNames !== undefined
            ? { allowedCharacterNames: input.allowedCharacterNames }
            : {}),
          subjectNameByIndex: fallbackMap,
        },
      );
      return {
        text: cleanedPlain,
        shotCount: validEntries.length,
        structured: false,
        language: 'unknown',
      };
    }
    parsedEntries.push(parsed);
  }

  const subjectNameByIndex = extractSubjectNameByIndex(input.bindings, parsedEntries);

  const language = parsedEntries[0]!.language;

  let globalShotIndex = 0;
  let runningCursor = 0;
  const formattedShots: string[] = [];

  for (let i = 0; i < validEntries.length; i += 1) {
    const parsed = parsedEntries[i]!;
    const timing = extractShotTiming(validEntries[i]!.binding.version);

    let baseStart: number;
    if (timing.startSeconds !== undefined) {
      baseStart =
        i > 0 && timing.startSeconds === 0 && runningCursor > 0 ? runningCursor : timing.startSeconds;
    } else if (i === 0) {
      baseStart = 0;
    } else if (runningCursor > 0) {
      baseStart = runningCursor;
    } else if (input.segmentDurationSeconds !== undefined && input.segmentDurationSeconds > 0) {
      baseStart = (i / validEntries.length) * input.segmentDurationSeconds;
    } else {
      baseStart = 0;
    }

    const firstShotSeconds = parsed.shots[0]!.seconds;
    let lastPlacedShotSeconds = baseStart;

    for (const shot of parsed.shots) {
      const targetSeconds =
        parsed.shots.length === 1 && baseStart === 0 && shot.seconds > 0
          ? shot.seconds
          : baseStart + Math.max(0, shot.seconds - firstShotSeconds);
      lastPlacedShotSeconds = targetSeconds;
      globalShotIndex += 1;
      formattedShots.push(
        `[Shot ${globalShotIndex}] At ${formatH3Timestamp(targetSeconds)}, ${shot.body}`,
      );
    }

    if (timing.endSeconds !== undefined && timing.endSeconds > baseStart) {
      runningCursor = timing.endSeconds;
    } else if (
      timing.startSeconds !== undefined &&
      timing.endSeconds !== undefined &&
      timing.endSeconds > timing.startSeconds
    ) {
      runningCursor = baseStart + (timing.endSeconds - timing.startSeconds);
    } else {
      runningCursor = Math.max(runningCursor, lastPlacedShotSeconds);
    }
  }

  const mergedShotsText = formattedShots.join('\n');
  const preamble = uniqueNonEmpty(parsedEntries.map((entry) => entry.preamble))[0];
  const summaries = uniqueNonEmpty(parsedEntries.map((entry) => entry.summary));
  const retentions = uniqueNonEmpty(parsedEntries.map((entry) => entry.retention));
  const continuityStates = uniqueNonEmpty(parsedEntries.map((entry) => entry.continuityState));

  const referenceLine = buildReferenceLine(
    parsedEntries,
    language,
    input.allowedCharacterNames,
    mergedShotsText,
  );

  const detailBlocks: string[] = [];
  if (referenceLine && continuityStates.length > 0) {
    detailBlocks.push(`${referenceLine}\n${continuityStates.join('\n')}`);
  } else if (referenceLine) {
    detailBlocks.push(referenceLine);
  } else if (continuityStates.length > 0) {
    detailBlocks.push(continuityStates.join('\n'));
  }
  detailBlocks.push(mergedShotsText);

  const soundscape = dedupeAudioSection(
    parsedEntries.map((entry) => entry.soundscape),
    DEFAULT_SOUNDSCAPES,
  );
  const music = dedupeAudioSection(
    parsedEntries.map((entry) => entry.music),
    DEFAULT_MUSICS,
  );

  const groupHeader = language === 'en' ? '===== Prompt Group 1 =====' : '===== 提示词组 1 =====';
  const groupSections: string[] = [groupHeader];

  if (summaries.length > 0) {
    groupSections.push(
      `${language === 'en' ? 'Summary:' : '摘要:'}\n${summaries.join('\n')}`,
    );
  }
  if (retentions.length > 0) {
    groupSections.push(
      `${language === 'en' ? 'Retention analysis:' : '保留分析:'}\n${retentions.join('\n')}`,
    );
  }

  const detailContent =
    referenceLine && continuityStates.length === 0
      ? `${referenceLine}\n\n${mergedShotsText}`
      : detailBlocks.join('\n');

  groupSections.push(
    `${language === 'en' ? 'Detailed description:' : '详细描述:'}\n${detailContent}`,
  );

  if (soundscape !== undefined) {
    groupSections.push(
      `${language === 'en' ? 'Overall soundscape:' : '整体声景:'}\n${soundscape}`,
    );
  }
  if (music !== undefined) {
    groupSections.push(
      `${language === 'en' ? 'Non-narrative music:' : '非叙事配乐:'}\n${music}`,
    );
  }

  const assembledGroup = groupSections.join('\n\n');
  const fullText = preamble ? `${preamble}\n\n${assembledGroup}` : assembledGroup;
  const sanitizedText = sanitizeCompiledPromptText(fullText, {
    ...(input.allowedCharacterNames !== undefined
      ? { allowedCharacterNames: input.allowedCharacterNames }
      : {}),
    subjectNameByIndex,
  });

  return {
    text: sanitizedText,
    shotCount: globalShotIndex,
    structured: true,
    language,
  };
}

import { characterLookScenes } from './character-looks';

export type CharacterBehaviorKind = 'SIGNATURE_SEQUENCE' | 'HABIT_ACTION' | 'MICRO_EXPRESSION';

export interface CharacterBehaviorSceneAnchor {
  readonly scriptId: string;
  readonly headingBlockId: string;
}

export type CharacterBehaviorLookBinding =
  | { readonly mode: 'ALL' }
  | { readonly mode: 'SPECIFIC'; readonly stateIds: readonly string[] }
  | {
      readonly mode: 'FROM_TIMELINE';
      readonly anchorKind: 'STATE' | 'TIMELINE_EVENT' | 'SCENE';
      readonly fromStateId?: string;
      readonly fromTimelineEventId?: string;
      readonly fromScene?: CharacterBehaviorSceneAnchor;
      readonly anchorLabel?: string;
    };

export interface CharacterBehaviorBeat {
  readonly id: string;
  readonly title: string;
  readonly durationHint?: string;
  readonly action: string;
  readonly cameraOrVfx?: string;
}

export interface CharacterBehaviorSource {
  readonly kind: 'CUSTOM' | 'WORK_LIBRARY' | 'GLOBAL_LIBRARY' | 'REFERENCE_LIBRARY';
  readonly id?: string;
  readonly label?: string;
}

export interface CharacterBehavior {
  readonly id: string;
  readonly kind: CharacterBehaviorKind;
  readonly name: string;
  readonly triggers: readonly string[];
  readonly alwaysActive?: boolean;
  readonly triggerContext?: string;
  readonly beats?: readonly CharacterBehaviorBeat[];
  readonly videoPrompt: string;
  readonly targetStateId?: string | null;
  readonly lookBinding?: CharacterBehaviorLookBinding;
  readonly referenceAssetIds?: readonly string[];
  readonly source?: CharacterBehaviorSource;
  readonly syncedWorkEntryId?: string | null;
  readonly syncedGlobalEntryId?: string | null;
  readonly updatedAt?: string;
}

export interface CharacterBehaviorMatch {
  readonly behavior: CharacterBehavior;
  readonly via: 'trigger' | 'name' | 'alwaysActive';
  readonly matched: string;
}

export interface CharacterBehaviorExpansionInput {
  readonly characterName: string;
  readonly behavior: CharacterBehavior;
  readonly matched: string;
  readonly targetStateName?: string | null;
  readonly targetLookSummary?: string | null;
}

const VALID_KINDS = new Set<CharacterBehaviorKind>([
  'SIGNATURE_SEQUENCE',
  'HABIT_ACTION',
  'MICRO_EXPRESSION',
]);

const VALID_SOURCES = new Set<CharacterBehaviorSource['kind']>([
  'CUSTOM',
  'WORK_LIBRARY',
  'GLOBAL_LIBRARY',
  'REFERENCE_LIBRARY',
]);

const VALID_ANCHOR_KINDS = new Set<'STATE' | 'TIMELINE_EVENT' | 'SCENE'>([
  'STATE',
  'TIMELINE_EVENT',
  'SCENE',
]);

const LIMITS = {
  MAX_BEHAVIORS: 80,
  ID_MAX: 128,
  NAME_MAX: 100,
  TRIGGERS_MAX: 20,
  TRIGGER_MAX: 40,
  CONTEXT_MAX: 200,
  BEATS_MAX: 12,
  BEAT_TITLE_MAX: 80,
  BEAT_DURATION_MAX: 40,
  BEAT_ACTION_MAX: 600,
  BEAT_VFX_MAX: 400,
  VIDEO_PROMPT_MAX: 3000,
  ASSET_IDS_MAX: 20,
  SOURCE_LABEL_MAX: 200,
  BOUND_STATES_MAX: 100,
} as const;

const charLen = (value: string): number => Array.from(value).length;

function requireShortString(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`${field}格式无效。`);
  const trimmed = value.trim();
  if (!trimmed || charLen(trimmed) > max)
    throw new Error(`${field}须为 1～${max} 字以内的文字。`);
  return trimmed;
}

function optionalShortString(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`${field}格式无效。`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (charLen(trimmed) > max) throw new Error(`${field}须在 ${max} 字以内。`);
  return trimmed;
}

function normalizeBeat(raw: unknown): CharacterBehaviorBeat {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('特征行为分拍格式无效。');
  const row = raw as Record<string, unknown>;
  const id = requireShortString(row['id'], '分拍标识', LIMITS.ID_MAX);
  const title = requireShortString(row['title'], '分拍标题', LIMITS.BEAT_TITLE_MAX);
  const durationHint = optionalShortString(row['durationHint'], '分拍时长', LIMITS.BEAT_DURATION_MAX);
  const action = requireShortString(row['action'], '分拍动作描述', LIMITS.BEAT_ACTION_MAX);
  const cameraOrVfx = optionalShortString(row['cameraOrVfx'], '镜头与特效说明', LIMITS.BEAT_VFX_MAX);
  return {
    id,
    title,
    ...(durationHint !== undefined ? { durationHint } : {}),
    action,
    ...(cameraOrVfx !== undefined ? { cameraOrVfx } : {}),
  };
}

function normalizeSource(raw: unknown): CharacterBehaviorSource | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('特征行为来源格式无效。');
  const row = raw as Record<string, unknown>;
  const kind = row['kind'];
  if (typeof kind !== 'string' || !VALID_SOURCES.has(kind as CharacterBehaviorSource['kind']))
    throw new Error('特征行为来源类型无效。');
  const id = optionalShortString(row['id'], '来源标识', LIMITS.ID_MAX);
  const label = optionalShortString(row['label'], '来源名称', LIMITS.SOURCE_LABEL_MAX);
  return {
    kind: kind as CharacterBehaviorSource['kind'],
    ...(id !== undefined ? { id } : {}),
    ...(label !== undefined ? { label } : {}),
  };
}

function normalizeLookBinding(raw: unknown): CharacterBehaviorLookBinding | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('特征行为形象绑定格式无效。');
  const row = raw as Record<string, unknown>;
  const mode = row['mode'];
  if (mode === 'ALL') return { mode: 'ALL' };
  if (mode === 'SPECIFIC') {
    const rawIds = row['stateIds'];
    if (!Array.isArray(rawIds) || rawIds.length > LIMITS.BOUND_STATES_MAX)
      throw new Error(`指定形象最多 ${LIMITS.BOUND_STATES_MAX} 项。`);
    const ids = new Set<string>();
    for (const item of rawIds) {
      ids.add(requireShortString(item, '指定形象标识', LIMITS.ID_MAX));
    }
    return { mode: 'SPECIFIC', stateIds: [...ids] };
  }
  if (mode === 'FROM_TIMELINE') {
    const anchorKind = row['anchorKind'];
    if (
      typeof anchorKind !== 'string' ||
      !VALID_ANCHOR_KINDS.has(anchorKind as 'STATE' | 'TIMELINE_EVENT' | 'SCENE')
    ) {
      throw new Error('特征行为时间线起点类型无效。');
    }
    const kind = anchorKind as 'STATE' | 'TIMELINE_EVENT' | 'SCENE';
    const anchorLabel = optionalShortString(row['anchorLabel'], '时间线起点名称', LIMITS.CONTEXT_MAX);
    const fromStateId = optionalShortString(row['fromStateId'], '起始形象标识', LIMITS.ID_MAX);
    const fromTimelineEventId = optionalShortString(
      row['fromTimelineEventId'],
      '起始时间线节点标识',
      LIMITS.ID_MAX,
    );
    let fromScene: CharacterBehaviorSceneAnchor | undefined;
    if (row['fromScene'] !== undefined && row['fromScene'] !== null) {
      if (typeof row['fromScene'] !== 'object' || Array.isArray(row['fromScene']))
        throw new Error('起始场次锚点格式无效。');
      const sc = row['fromScene'] as Record<string, unknown>;
      fromScene = {
        scriptId: requireShortString(sc['scriptId'], '起始场次剧本文档标识', LIMITS.ID_MAX),
        headingBlockId: requireShortString(sc['headingBlockId'], '起始场次标题块标识', LIMITS.ID_MAX),
      };
    }
    if (kind === 'STATE' && !fromStateId) throw new Error('请选择时间线起始形象。');
    if (kind === 'TIMELINE_EVENT' && !fromTimelineEventId)
      throw new Error('请选择时间线起始节点。');
    if (kind === 'SCENE' && !fromScene) throw new Error('请选择时间线起始剧本场次。');
    return {
      mode: 'FROM_TIMELINE',
      anchorKind: kind,
      ...(fromStateId !== undefined ? { fromStateId } : {}),
      ...(fromTimelineEventId !== undefined ? { fromTimelineEventId } : {}),
      ...(fromScene !== undefined ? { fromScene } : {}),
      ...(anchorLabel !== undefined ? { anchorLabel } : {}),
    };
  }
  throw new Error('特征行为形象绑定模式无效。');
}

export function characterBehaviorDisplayName(visualAction: string): string {
  const firstAction = visualAction.trim().split(/[。！？；，、\n]/u, 1)[0] ?? '';
  return /\p{Script=Han}/u.test(firstAction) ? Array.from(firstAction).slice(0, 24).join('') : '特征动作';
}

export function readableCharacterBehavior(behavior: CharacterBehavior): CharacterBehavior {
  return behavior.name === behavior.id && /^[a-z0-9][\w-]*$/iu.test(behavior.id)
    ? { ...behavior, name: characterBehaviorDisplayName(behavior.videoPrompt) } : behavior;
}

function normalizeBehavior(raw: unknown): CharacterBehavior {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('特征行为条目格式无效。');
  const row = raw as Record<string, unknown>;
  const id = requireShortString(row['id'], '特征行为标识', LIMITS.ID_MAX);
  const rawKind = row['kind'];
  if (typeof rawKind !== 'string' || !VALID_KINDS.has(rawKind as CharacterBehaviorKind))
    throw new Error('特征行为类型无效。');
  const kind = rawKind as CharacterBehaviorKind;
  const name = requireShortString(row['name'], '特征行为名称', LIMITS.NAME_MAX);

  const rawTriggers = row['triggers'] ?? [];
  if (!Array.isArray(rawTriggers) || rawTriggers.length > LIMITS.TRIGGERS_MAX)
    throw new Error(`触发词最多 ${LIMITS.TRIGGERS_MAX} 个。`);
  const triggerSet = new Set<string>();
  for (const item of rawTriggers) {
    if (typeof item !== 'string') throw new Error('触发词格式无效。');
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (charLen(trimmed) > LIMITS.TRIGGER_MAX)
      throw new Error(`单个触发词须在 ${LIMITS.TRIGGER_MAX} 字以内。`);
    triggerSet.add(trimmed);
  }

  let alwaysActive: boolean | undefined;
  if (row['alwaysActive'] !== undefined && row['alwaysActive'] !== null) {
    if (typeof row['alwaysActive'] !== 'boolean')
      throw new Error('常驻习惯开关格式无效。');
    alwaysActive = row['alwaysActive'];
  }

  const triggerContext = optionalShortString(row['triggerContext'], '触发情境', LIMITS.CONTEXT_MAX);

  let beats: CharacterBehaviorBeat[] | undefined;
  if (row['beats'] !== undefined && row['beats'] !== null) {
    if (!Array.isArray(row['beats']) || row['beats'].length > LIMITS.BEATS_MAX)
      throw new Error(`分拍数量最多 ${LIMITS.BEATS_MAX} 拍。`);
    beats = row['beats'].map((beat) => normalizeBeat(beat));
  }

  const rawVideoPrompt = row['videoPrompt'] ?? '';
  if (typeof rawVideoPrompt !== 'string') throw new Error('生视频提示词格式无效。');
  const videoPrompt = rawVideoPrompt.trim();
  if (charLen(videoPrompt) > LIMITS.VIDEO_PROMPT_MAX)
    throw new Error(`生视频提示词须在 ${LIMITS.VIDEO_PROMPT_MAX} 字以内。`);

  const targetStateId =
    row['targetStateId'] === null
      ? null
      : optionalShortString(row['targetStateId'], '变化后形象', LIMITS.ID_MAX);

  const lookBinding = normalizeLookBinding(row['lookBinding']);

  let referenceAssetIds: string[] | undefined;
  if (row['referenceAssetIds'] !== undefined && row['referenceAssetIds'] !== null) {
    if (
      !Array.isArray(row['referenceAssetIds']) ||
      row['referenceAssetIds'].length > LIMITS.ASSET_IDS_MAX
    )
      throw new Error(`关联参考素材最多 ${LIMITS.ASSET_IDS_MAX} 项。`);
    const ids = new Set<string>();
    for (const item of row['referenceAssetIds']) {
      ids.add(requireShortString(item, '参考素材标识', LIMITS.ID_MAX));
    }
    referenceAssetIds = [...ids];
  }

  const source = normalizeSource(row['source']);
  const syncedWorkEntryId =
    row['syncedWorkEntryId'] === null
      ? null
      : optionalShortString(row['syncedWorkEntryId'], '作品库条目标识', LIMITS.ID_MAX);
  const syncedGlobalEntryId =
    row['syncedGlobalEntryId'] === null
      ? null
      : optionalShortString(row['syncedGlobalEntryId'], '通用总库条目标识', LIMITS.ID_MAX);
  const updatedAt = optionalShortString(row['updatedAt'], '更新时间', 64);

  return {
    id,
    kind,
    name,
    triggers: [...triggerSet],
    ...(alwaysActive !== undefined ? { alwaysActive } : {}),
    ...(triggerContext !== undefined ? { triggerContext } : {}),
    ...(beats && beats.length > 0 ? { beats } : {}),
    videoPrompt,
    ...(targetStateId !== undefined ? { targetStateId } : {}),
    ...(lookBinding !== undefined ? { lookBinding } : {}),
    ...(referenceAssetIds && referenceAssetIds.length > 0 ? { referenceAssetIds } : {}),
    ...(source !== undefined ? { source } : {}),
    ...(syncedWorkEntryId !== undefined ? { syncedWorkEntryId } : {}),
    ...(syncedGlobalEntryId !== undefined ? { syncedGlobalEntryId } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

/** Parse and validate `characterBehaviors` stored in `CharacterState.metadata`. */
export function characterBehaviors(metadata: string | null): CharacterBehavior[] {
  if (!metadata) return [];
  let value: unknown;
  try {
    value = JSON.parse(metadata);
  } catch {
    return [];
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const raw = (value as Record<string, unknown>)['characterBehaviors'];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.MAX_BEHAVIORS)
    throw new Error(`特征行为格式无效或超过上限（最多 ${LIMITS.MAX_BEHAVIORS} 条）。`);
  const result = raw.map((item) => normalizeBehavior(item));
  const ids = new Set<string>();
  for (const item of result) {
    if (ids.has(item.id)) throw new Error('存在重复的特征行为标识。');
    ids.add(item.id);
  }
  return result;
}

/** Return updated `CharacterState.metadata` JSON preserving sibling keys such as `sceneLooks` and `appearanceNotes`. */
export function withCharacterBehaviors(
  metadata: string | null,
  behaviors: readonly CharacterBehavior[],
): string {
  const value: unknown = metadata ? JSON.parse(metadata) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('角色状态元数据必须是对象。');
  if (behaviors.length > LIMITS.MAX_BEHAVIORS)
    throw new Error(`特征行为最多 ${LIMITS.MAX_BEHAVIORS} 条。`);
  const normalized = behaviors.map((item) => normalizeBehavior(item));
  const result = JSON.stringify({
    ...(value as Record<string, unknown>),
    characterBehaviors: normalized,
  });
  characterBehaviors(result);
  return result;
}

/** Compose a concrete beat-by-beat visual prompt string suitable for video generation models. */
export function composeBehaviorVideoPrompt(
  behavior: Pick<CharacterBehavior, 'name' | 'beats' | 'videoPrompt' | 'triggerContext'>,
): string {
  if (behavior.beats && behavior.beats.length > 0) {
    return behavior.beats
      .map((beat, index) => {
        const duration = beat.durationHint?.trim() ? `（${beat.durationHint.trim()}）` : '';
        const head = `第${index + 1}拍 · ${beat.title.trim()}${duration}`;
        const vfx = beat.cameraOrVfx?.trim() ? `；镜头/特效：${beat.cameraOrVfx.trim()}` : '';
        return `${head}：${beat.action.trim()}${vfx}`;
      })
      .join('\n');
  }
  return behavior.videoPrompt.trim();
}

/** Match character signature behaviors against script/brief/prompt text. */
export function matchCharacterBehaviorsInText(
  text: string,
  behaviors: readonly CharacterBehavior[],
  options?: { readonly includeAlwaysActive?: boolean },
): CharacterBehaviorMatch[] {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const includeAlways = options?.includeAlwaysActive !== false;
  const matches: CharacterBehaviorMatch[] = [];

  for (const behavior of behaviors) {
    if (trimmed) {
      const sortedTriggers = [...behavior.triggers]
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
        .sort((a, b) => charLen(b) - charLen(a));
      const hitTrigger = sortedTriggers.find((trigger) => lower.includes(trigger.toLowerCase()));
      if (hitTrigger) {
        matches.push({ behavior, via: 'trigger', matched: hitTrigger });
        continue;
      }
      const name = behavior.name.trim();
      if (charLen(name) >= 2 && lower.includes(name.toLowerCase())) {
        matches.push({ behavior, via: 'name', matched: name });
        continue;
      }
    }
    if (includeAlways && behavior.alwaysActive === true) {
      matches.push({
        behavior,
        via: 'alwaysActive',
        matched: behavior.triggerContext?.trim() || '常驻习惯',
      });
    }
  }
  return matches;
}

/**
 * Expand a prompt string idempotently with matched character signature behavior details so the resulting prompt is
 * ready for video generation tools.
 */
export function expandPromptWithCharacterBehaviors(
  promptText: string,
  items: readonly CharacterBehaviorExpansionInput[],
): { readonly expandedText: string; readonly applied: readonly string[] } {
  const compactPrompt = promptText.replace(/\s+/gu, '').toLowerCase();
  const seen = new Set<string>();
  const blocks: string[] = [];
  const applied: string[] = [];

  for (const item of items) {
    const key = `${item.characterName}::${item.behavior.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const header = `【特征行为展开 · ${item.characterName}「${item.behavior.name}」】`;
    if (compactPrompt.includes(header.replace(/\s+/gu, '').toLowerCase())) continue;

    const beatsText = item.behavior.beats?.length
      ? composeBehaviorVideoPrompt({
          name: item.behavior.name,
          beats: item.behavior.beats,
          videoPrompt: item.behavior.videoPrompt,
        })
      : '';
    const promptBody = item.behavior.videoPrompt.trim() || beatsText;
    if (!promptBody) continue;

    const compactBody = promptBody.replace(/\s+/gu, '').toLowerCase();
    const signature = compactBody.slice(0, Math.min(18, compactBody.length));
    const firstBeatSig =
      item.behavior.beats?.[0]?.action.replace(/\s+/gu, '').toLowerCase().slice(0, 16) ?? '';
    if (
      (signature.length >= 6 && compactPrompt.includes(signature)) ||
      (firstBeatSig.length >= 6 && compactPrompt.includes(firstBeatSig))
    ) {
      continue;
    }

    const lines = [header, `视觉与动作描述：${promptBody}`];
    if (
      beatsText &&
      item.behavior.videoPrompt.trim() &&
      !item.behavior.videoPrompt.replace(/\s+/gu, '').includes(beatsText.replace(/\s+/gu, '').slice(0, 14))
    ) {
      lines.push(`分拍拆解：\n${beatsText}`);
    }
    if (item.targetStateName) {
      const summary = item.targetLookSummary ? `（${item.targetLookSummary}）` : '';
      lines.push(`形态变化：动作完成后切换至「${item.targetStateName}」${summary}`);
    }

    blocks.push(lines.join('\n'));
    applied.push(`${item.characterName} · ${item.behavior.name}`);
  }

  if (blocks.length === 0) return { expandedText: promptText, applied: [] };
  const base = promptText.trim();
  const expandedText = base ? `${base}\n\n${blocks.join('\n\n')}` : blocks.join('\n\n');
  return { expandedText, applied };
}

export interface CharacterBehaviorStateSummary {
  readonly id: string;
  readonly name: string;
  readonly ageLabel?: string | null;
  readonly sortOrder?: number;
  readonly createdAt?: string;
  readonly metadata: string | null;
  readonly birthDateOverride?: string | null;
}

export interface CharacterBehaviorScriptSceneSummary {
  readonly scriptId: string;
  readonly headingBlockId: string;
  readonly title?: string;
}

export interface CharacterBehaviorTimelineEventSummary {
  readonly id: string;
  readonly title: string;
  readonly eventType?: string;
  readonly storyTimeLabel?: string | null;
  readonly exactDate?: string | null;
  readonly orderIndex?: number;
  readonly createdAt?: string;
}

export interface CharacterBehaviorTimelineContext {
  readonly defaultStateId: string;
  readonly states: readonly CharacterBehaviorStateSummary[];
  readonly scriptScenes?: readonly CharacterBehaviorScriptSceneSummary[];
  readonly timelineEvents?: readonly CharacterBehaviorTimelineEventSummary[];
}

export interface OrderedCharacterStateEntry {
  readonly state: CharacterBehaviorStateSummary;
  readonly isDefault: boolean;
  readonly age: number | null;
  readonly sceneIndices: readonly number[];
  readonly firstSceneIndex: number | null;
  readonly bucket: number;
  readonly primary: number;
}

const AGE_STAGE_WORDS: readonly [RegExp, number][] = [
  [/出生|诞生|降生|呱呱坠地/u, 0],
  [/婴儿|襁褓/u, 0.5],
  [/幼年|幼儿|幼时/u, 4],
  [/童年|儿时|小时候|小学/u, 9],
  [/少年|初中|中学/u, 14],
  [/高中/u, 16],
  [/大学/u, 20],
  [/青年|青春/u, 25],
  [/成年/u, 30],
  [/中年/u, 45],
  [/老年|晚年|暮年/u, 72],
];

const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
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

function parseChineseAgeNumber(text: string): number | null {
  if (!/^[零一二两三四五六七八九十]+$/u.test(text)) return null;
  if (!text.includes('十')) return text.length === 1 ? (CN_DIGITS[text] ?? null) : null;
  const [tens, ones] = text.split('十');
  return (tens ? (CN_DIGITS[tens] ?? 0) : 1) * 10 + (ones ? (CN_DIGITS[ones] ?? 0) : 0);
}

/** Parse approximate age in years from look/event time labels for chronological ordering. */
export function parseChronologicalAge(
  labels: readonly (string | null | undefined)[],
  birthYear: number | null = null,
): number | null {
  for (const raw of labels) {
    const label = raw?.trim();
    if (!label) continue;
    const digits = /(\d+(?:\.\d+)?)\s*(?:多|来|余)?\s*[岁歲]/u.exec(label);
    if (digits) return Number(digits[1]);
    const chinese = /([零一二两三四五六七八九十]+)\s*(?:多|来|余)?\s*[岁歲]/u.exec(label);
    const cn = chinese?.[1] ? parseChineseAgeNumber(chinese[1]) : null;
    if (cn !== null) return cn;
    const year = /(1[89]\d{2}|20\d{2})/u.exec(label);
    if (year && birthYear !== null && Number(year[1]) >= birthYear) {
      return Number(year[1]) - birthYear;
    }
    for (const [pattern, age] of AGE_STAGE_WORDS) {
      if (pattern.test(label)) return age;
    }
  }
  return null;
}

function safeStateSceneLooks(metadata: string | null): readonly { scriptId: string; headingBlockId: string }[] {
  try {
    return characterLookScenes(metadata);
  } catch {
    return [];
  }
}

function safeParseBehaviorsForCollection(metadata: string | null): readonly CharacterBehavior[] {
  try {
    return characterBehaviors(metadata);
  } catch {
    return [];
  }
}

/**
 * Order a character's states chronologically across flashback looks, script scene appearance order,
 * life-stage age progression, and newly added/undated looks.
 */
export function orderCharacterStatesChronologically(
  ctx: CharacterBehaviorTimelineContext,
): OrderedCharacterStateEntry[] {
  const defaultState = ctx.states.find((item) => item.id === ctx.defaultStateId);
  const birthYearMatch = /(1[89]\d{2}|20\d{2})/u.exec(defaultState?.birthDateOverride ?? '');
  const birthYear = birthYearMatch ? Number(birthYearMatch[1]) : null;
  const defaultAge = defaultState
    ? parseChronologicalAge([defaultState.ageLabel, defaultState.name], birthYear)
    : null;
  const scriptScenes = ctx.scriptScenes ?? [];

  const nonDefaultSceneIndices = new Map<string, number[]>();
  const nonDefaultOwnedScenes = new Set<number>();
  for (const state of ctx.states) {
    if (state.id === ctx.defaultStateId) continue;
    const links = safeStateSceneLooks(state.metadata);
    const matched: number[] = [];
    scriptScenes.forEach((sc, index) => {
      if (links.some((link) => link.scriptId === sc.scriptId && link.headingBlockId === sc.headingBlockId)) {
        matched.push(index);
        nonDefaultOwnedScenes.add(index);
      }
    });
    nonDefaultSceneIndices.set(state.id, matched);
  }

  const rawEntries = ctx.states.map((state, originalIndex) => {
    const isDefault = state.id === ctx.defaultStateId;
    const age = parseChronologicalAge([state.ageLabel, state.name], birthYear);
    let sceneIndices: number[];
    if (isDefault) {
      const explicitLinks = safeStateSceneLooks(state.metadata);
      sceneIndices = [];
      scriptScenes.forEach((sc, index) => {
        const explicitlyAssigned = explicitLinks.some(
          (link) => link.scriptId === sc.scriptId && link.headingBlockId === sc.headingBlockId,
        );
        if (explicitlyAssigned || !nonDefaultOwnedScenes.has(index)) {
          sceneIndices.push(index);
        }
      });
    } else {
      sceneIndices = nonDefaultSceneIndices.get(state.id) ?? [];
    }

    const firstSceneIndex = sceneIndices.length > 0 ? sceneIndices[0]! : null;
    let bucket: number;
    let primary: number;
    if (firstSceneIndex !== null) {
      bucket = 1;
      primary = firstSceneIndex;
    } else if (isDefault) {
      bucket = 1;
      primary = -1;
    } else if (age !== null && defaultAge !== null && age < defaultAge) {
      bucket = 0;
      primary = age;
    } else if (age !== null && defaultAge !== null && age > defaultAge) {
      bucket = 2;
      primary = age;
    } else {
      bucket = 2;
      primary = age ?? Number.MAX_SAFE_INTEGER;
    }

    return {
      state,
      isDefault,
      age,
      sceneIndices,
      firstSceneIndex,
      bucket,
      primary,
      sortOrder: state.sortOrder ?? 0,
      createdAt: state.createdAt ?? '',
      originalIndex,
    };
  });

  rawEntries.sort(
    (a, b) =>
      a.bucket - b.bucket ||
      a.primary - b.primary ||
      a.sortOrder - b.sortOrder ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.originalIndex - b.originalIndex,
  );

  return rawEntries.map(({ sortOrder: _s, createdAt: _c, originalIndex: _i, ...entry }) => entry);
}

/**
 * Collect a character's unified behavior library across all states, deduplicated by id.
 * Legacy behaviors saved on a non-default state without `lookBinding` automatically preserve
 * `{ mode: 'SPECIFIC', stateIds: [originState.id] }` so existing authoring never silently broadens.
 */
export function collectCharacterBehaviors(
  states: readonly Pick<CharacterBehaviorStateSummary, 'id' | 'metadata'>[],
  defaultStateId: string,
): CharacterBehavior[] {
  const defaultState = states.find((item) => item.id === defaultStateId);
  const orderedStates = [
    ...(defaultState ? [defaultState] : []),
    ...states.filter((item) => item.id !== defaultStateId),
  ];
  const seenIds = new Set<string>();
  const collected: CharacterBehavior[] = [];

  for (const state of orderedStates) {
    for (const behavior of safeParseBehaviorsForCollection(state.metadata)) {
      if (seenIds.has(behavior.id)) continue;
      seenIds.add(behavior.id);
      if (!behavior.lookBinding && state.id !== defaultStateId) {
        collected.push({
          ...behavior,
          lookBinding: { mode: 'SPECIFIC', stateIds: [state.id] },
        });
      } else {
        collected.push(behavior);
      }
    }
  }
  return collected;
}

export function summarizeBehaviorProfile(behaviors: readonly CharacterBehavior[], maxLength: number): string | undefined {
  if (!behaviors.length) return undefined;
  const text = behaviors.map((item) => {
    const name = readableCharacterBehavior(item).name;
    const context = (item.triggerContext || item.triggers.join('、')).trim().replace(/[。；！？]+$/u, '');
    const action = item.videoPrompt.trim().replace(/[。；！？]+$/u, '');
    return name + (context || action ? '：' + [context, action].filter(Boolean).join('，') : '');
  }).join('；');
  return text.length < maxLength ? text + '。' : text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…';
}

export function characterBehaviorProfileFields(behaviors: readonly CharacterBehavior[]) {
  return {
    habits: summarizeBehaviorProfile(behaviors, 600),
    emotionActions: summarizeBehaviorProfile(behaviors.filter(({ kind }) => kind === 'MICRO_EXPRESSION'), 500),
    signatureActions: summarizeBehaviorProfile(behaviors.filter(({ kind }) => kind === 'SIGNATURE_SEQUENCE' || kind === 'HABIT_ACTION'), 500),
  };
}

interface TimelineAnchorResolution {
  readonly stateIds: readonly string[];
  readonly anchorSceneIndex: number | null;
  readonly anchorLabel: string;
  readonly autoInheritsFuture: boolean;
  readonly unresolvedAnchor: boolean;
}

function sceneNumberFromText(value: string | null | undefined): number | null {
  if (!value) return null;
  const cnMatch = /第\s*(\d+)\s*场/u.exec(value);
  if (cnMatch?.[1]) return Number(cnMatch[1]);
  const enMatch = /\bScene\s*(\d+)\b/iu.exec(value);
  if (enMatch?.[1]) return Number(enMatch[1]);
  return null;
}

function resolveStatesFromSceneIndex(
  anchorSceneIdx: number,
  ordered: readonly OrderedCharacterStateEntry[],
  ctx: CharacterBehaviorTimelineContext,
): string[] {
  const scriptScenes = ctx.scriptScenes ?? [];
  const defaultEntry = ordered.find((item) => item.isDefault);
  const defaultAge = defaultEntry?.age ?? null;

  const nonDefaultOwnedScenes = new Set<number>();
  for (const item of ordered) {
    if (item.isDefault) continue;
    for (const idx of item.sceneIndices) nonDefaultOwnedScenes.add(idx);
  }

  return ordered
    .filter((item) => {
      if (item.isDefault) {
        // Default state applies only if explicitly or fallback-worn at or after anchorSceneIdx
        for (let idx = anchorSceneIdx; idx < scriptScenes.length; idx += 1) {
          if (item.sceneIndices.includes(idx) || !nonDefaultOwnedScenes.has(idx)) {
            return true;
          }
        }
        return false;
      }
      if (item.sceneIndices.some((idx) => idx >= anchorSceneIdx)) return true;
      if (item.sceneIndices.length === 0) {
        // Future / newly created looks without scene links auto-inherit unless explicitly pre-story age
        if (item.age !== null && defaultAge !== null && item.age < defaultAge) return false;
        return true;
      }
      return false;
    })
    .map((item) => item.state.id);
}

function resolveTimelineAnchor(
  behavior: CharacterBehavior,
  ordered: readonly OrderedCharacterStateEntry[],
  ctx: CharacterBehaviorTimelineContext,
): TimelineAnchorResolution {
  const binding = behavior.lookBinding;
  if (!binding || binding.mode === 'ALL') {
    return {
      stateIds: ordered.map((item) => item.state.id),
      anchorSceneIndex: null,
      anchorLabel: '全部形象',
      autoInheritsFuture: true,
      unresolvedAnchor: false,
    };
  }
  if (binding.mode === 'SPECIFIC') {
    const allowed = new Set(binding.stateIds);
    return {
      stateIds: ordered.filter((item) => allowed.has(item.state.id)).map((item) => item.state.id),
      anchorSceneIndex: null,
      anchorLabel: '指定形象',
      autoInheritsFuture: false,
      unresolvedAnchor: false,
    };
  }

  const scriptScenes = ctx.scriptScenes ?? [];
  const defaultEntry = ordered.find((item) => item.isDefault);
  const birthYearMatch = /(1[89]\d{2}|20\d{2})/u.exec(
    defaultEntry?.state.birthDateOverride ?? '',
  );
  const birthYear = birthYearMatch ? Number(birthYearMatch[1]) : null;
  const defaultAge = defaultEntry?.age ?? null;

  const resolveFromStateFallback = (
    fromStateId: string | undefined,
    fallbackLabel: string,
  ): TimelineAnchorResolution | null => {
    if (!fromStateId) return null;
    const anchorIdx = ordered.findIndex((item) => item.state.id === fromStateId);
    if (anchorIdx < 0) return null;
    const anchorEntry = ordered[anchorIdx]!;
    return {
      stateIds: ordered.slice(anchorIdx).map((item) => item.state.id),
      anchorSceneIndex: anchorEntry.firstSceneIndex,
      anchorLabel: anchorEntry.state.name || fallbackLabel,
      autoInheritsFuture: true,
      unresolvedAnchor: false,
    };
  };

  if (binding.anchorKind === 'STATE') {
    const resolved = resolveFromStateFallback(
      binding.fromStateId,
      binding.anchorLabel ?? binding.fromStateId ?? '指定起始形象',
    );
    if (resolved) return resolved;
    return {
      stateIds: [],
      anchorSceneIndex: null,
      anchorLabel: binding.anchorLabel ?? binding.fromStateId ?? '未找到起始形象',
      autoInheritsFuture: true,
      unresolvedAnchor: true,
    };
  }

  if (binding.anchorKind === 'SCENE') {
    const anchorSceneIdx = binding.fromScene
      ? scriptScenes.findIndex(
          (sc) =>
            sc.scriptId === binding.fromScene!.scriptId &&
            sc.headingBlockId === binding.fromScene!.headingBlockId,
        )
      : -1;
    if (anchorSceneIdx >= 0) {
      const matchedScene = scriptScenes[anchorSceneIdx]!;
      return {
        stateIds: resolveStatesFromSceneIndex(anchorSceneIdx, ordered, ctx),
        anchorSceneIndex: anchorSceneIdx,
        anchorLabel: matchedScene.title?.trim() || binding.anchorLabel || `第 ${anchorSceneIdx + 1} 场`,
        autoInheritsFuture: true,
        unresolvedAnchor: false,
      };
    }
    const fallback = resolveFromStateFallback(
      binding.fromStateId,
      binding.anchorLabel ?? '未定位剧本场次',
    );
    if (fallback) return fallback;
    return {
      stateIds: [],
      anchorSceneIndex: null,
      anchorLabel: binding.anchorLabel ?? '未定位剧本场次',
      autoInheritsFuture: true,
      unresolvedAnchor: true,
    };
  }

  // anchorKind === 'TIMELINE_EVENT'
  const event = (ctx.timelineEvents ?? []).find((item) => item.id === binding.fromTimelineEventId);
  if (!event) {
    const fallback = resolveFromStateFallback(
      binding.fromStateId,
      binding.anchorLabel ?? '时间线节点',
    );
    if (fallback) return fallback;
    return {
      stateIds: [],
      anchorSceneIndex: null,
      anchorLabel: binding.anchorLabel ?? binding.fromTimelineEventId ?? '未找到时间线节点',
      autoInheritsFuture: true,
      unresolvedAnchor: true,
    };
  }

  const eventLabel = event.storyTimeLabel
    ? `${event.title}（${event.storyTimeLabel}）`
    : event.title;

  const sceneNum =
    sceneNumberFromText(event.storyTimeLabel) ?? sceneNumberFromText(event.title);
  if (sceneNum !== null && scriptScenes.length > 0) {
    const byTitle = scriptScenes.findIndex((sc) => sceneNumberFromText(sc.title) === sceneNum);
    const sceneIdx = byTitle >= 0 ? byTitle : sceneNum >= 1 && sceneNum <= scriptScenes.length ? sceneNum - 1 : -1;
    if (sceneIdx >= 0) {
      return {
        stateIds: resolveStatesFromSceneIndex(sceneIdx, ordered, ctx),
        anchorSceneIndex: sceneIdx,
        anchorLabel: eventLabel,
        autoInheritsFuture: true,
        unresolvedAnchor: false,
      };
    }
  }

  const companionIds = new Set<string>();
  if (binding.fromStateId) {
    const companionIdx = ordered.findIndex((item) => item.state.id === binding.fromStateId);
    if (companionIdx >= 0) {
      for (const item of ordered.slice(companionIdx)) companionIds.add(item.state.id);
    }
  }

  const eventAge = parseChronologicalAge(
    [event.storyTimeLabel, event.exactDate, event.title],
    birthYear,
  );
  if (eventAge !== null) {
    const stateIds = ordered
      .filter((item) => {
        if (companionIds.has(item.state.id)) return true;
        if (item.age !== null && item.age >= eventAge) return true;
        if (defaultAge !== null && eventAge <= defaultAge) {
          return item.bucket >= 1;
        }
        return item.bucket >= 2 && item.age === null && item.sceneIndices.length === 0;
      })
      .map((item) => item.state.id);
    return {
      stateIds,
      anchorSceneIndex: null,
      anchorLabel: eventLabel,
      autoInheritsFuture: true,
      unresolvedAnchor: false,
    };
  }

  if (companionIds.size > 0) {
    const anchorEntry = ordered.find((item) => item.state.id === binding.fromStateId);
    return {
      stateIds: ordered.filter((item) => companionIds.has(item.state.id)).map((item) => item.state.id),
      anchorSceneIndex: anchorEntry?.firstSceneIndex ?? null,
      anchorLabel: eventLabel,
      autoInheritsFuture: true,
      unresolvedAnchor: false,
    };
  }

  if (event.createdAt) {
    const matchedByCreated = ordered.filter(
      (item) =>
        (!item.isDefault || ordered.length === 1) &&
        Boolean(item.state.createdAt) &&
        item.state.createdAt! >= event.createdAt!,
    );
    if (matchedByCreated.length > 0) {
      return {
        stateIds: matchedByCreated.map((item) => item.state.id),
        anchorSceneIndex: null,
        anchorLabel: eventLabel,
        autoInheritsFuture: true,
        unresolvedAnchor: false,
      };
    }
  }

  return {
    stateIds: [],
    anchorSceneIndex: null,
    anchorLabel: eventLabel,
    autoInheritsFuture: true,
    unresolvedAnchor: true,
  };
}

/** Resolve all state IDs currently bound by a behavior (including future auto-inherited looks). */
export function resolveBehaviorBoundStateIds(
  behavior: CharacterBehavior,
  ctx: CharacterBehaviorTimelineContext,
): {
  readonly stateIds: readonly string[];
  readonly autoInheritsFuture: boolean;
  readonly unresolvedAnchor: boolean;
} {
  const ordered = orderCharacterStatesChronologically(ctx);
  const resolved = resolveTimelineAnchor(behavior, ordered, ctx);
  return {
    stateIds: resolved.stateIds,
    autoInheritsFuture: resolved.autoInheritsFuture,
    unresolvedAnchor: resolved.unresolvedAnchor,
  };
}

/** Determine whether a behavior applies for a given state and optional current script scene. */
export function isBehaviorActiveForContext(
  behavior: CharacterBehavior,
  ctx: CharacterBehaviorTimelineContext,
  target: {
    readonly stateId: string;
    readonly scene?: CharacterBehaviorSceneAnchor;
  },
): boolean {
  const ordered = orderCharacterStatesChronologically(ctx);
  const resolved = resolveTimelineAnchor(behavior, ordered, ctx);

  if (
    target.scene &&
    behavior.lookBinding?.mode === 'FROM_TIMELINE' &&
    resolved.anchorSceneIndex !== null &&
    ctx.scriptScenes?.length
  ) {
    const currentSceneIndex = ctx.scriptScenes.findIndex(
      (sc) =>
        sc.scriptId === target.scene!.scriptId &&
        sc.headingBlockId === target.scene!.headingBlockId,
    );
    if (currentSceneIndex >= 0) {
      return currentSceneIndex >= resolved.anchorSceneIndex;
    }
  }

  return resolved.stateIds.includes(target.stateId);
}

/** Filter a character's behavior list down to those effective for a target state (and optional scene). */
export function resolveEffectiveBehaviorsForState(
  behaviors: readonly CharacterBehavior[],
  ctx: CharacterBehaviorTimelineContext,
  target: {
    readonly stateId: string;
    readonly scene?: CharacterBehaviorSceneAnchor;
  },
): CharacterBehavior[] {
  return behaviors.filter((behavior) => isBehaviorActiveForContext(behavior, ctx, target));
}

/** Human-readable summary of a behavior's look bindings for UI badges and live previews. */
export function describeBehaviorLookBinding(
  behavior: CharacterBehavior,
  ctx: CharacterBehaviorTimelineContext,
): {
  readonly mode: 'ALL' | 'SPECIFIC' | 'FROM_TIMELINE';
  readonly summary: string;
  readonly anchorLabel?: string;
  readonly boundStates: readonly { readonly id: string; readonly name: string; readonly isDefault: boolean }[];
  readonly autoInheritsFuture: boolean;
  readonly unresolvedAnchor: boolean;
} {
  const ordered = orderCharacterStatesChronologically(ctx);
  const resolved = resolveTimelineAnchor(behavior, ordered, ctx);
  const allowed = new Set(resolved.stateIds);
  const boundStates = ordered
    .filter((item) => allowed.has(item.state.id))
    .map((item) => ({
      id: item.state.id,
      name: item.state.name,
      isDefault: item.isDefault,
    }));

  const mode = behavior.lookBinding?.mode ?? 'ALL';
  if (mode === 'ALL') {
    return {
      mode,
      summary: '全形象生效',
      boundStates,
      autoInheritsFuture: true,
      unresolvedAnchor: false,
    };
  }
  if (mode === 'SPECIFIC') {
    const names = boundStates.map((item) => item.name).join('、');
    return {
      mode,
      summary: boundStates.length > 0 ? `绑定 ${boundStates.length} 个形象：${names}` : '暂未绑定形象',
      boundStates,
      autoInheritsFuture: false,
      unresolvedAnchor: false,
    };
  }

  const summary = resolved.unresolvedAnchor
    ? `时间线起点「${resolved.anchorLabel}」待补充关联形象`
    : `自「${resolved.anchorLabel}」起延续（已绑定 ${boundStates.length} 个形象，后续新增自动继承）`;

  return {
    mode,
    summary,
    anchorLabel: resolved.anchorLabel,
    boundStates,
    autoInheritsFuture: resolved.autoInheritsFuture,
    unresolvedAnchor: resolved.unresolvedAnchor,
  };
}

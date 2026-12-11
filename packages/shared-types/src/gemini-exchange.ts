import { z } from 'zod';
import {
  CHARACTER_GROUP_MAX,
  CHARACTER_TAG_PRESETS,
  CHARACTER_TRAIT_MAX,
  CHARACTER_TRAITS_MAX_COUNT,
  inferCharacterTagTier,
  splitLegacyRoleLabel,
} from './character-tags';
import { CHARACTER_LOOK_PROFILE_KEYS, CHARACTER_PROFILE_FIELDS, type CharacterProfileFieldKey } from './character-profile-fields';
export const CHARACTER_PROFILE_TIERS = ['CORE', 'SUPPORT', 'EXTRAS'] as const;
export type CharacterProfileTier = (typeof CHARACTER_PROFILE_TIERS)[number];
const CORE_PROFILE_ROLE_LABELS = new Set([
  '核心',
  '领衔',
  '主线',
  '主力',
  '要角',
  '对手',
  '主角',
  '男主',
  '女主',
  '双男主',
  '双女主',
  '男二',
  '女二',
  '反派',
]);
const EXTRAS_PROFILE_ROLE_LABELS = new Set(['客串', '背景', '群演', '龙套', '路人']);
export function isCharacterProfileTier(value: unknown): value is CharacterProfileTier {
  return value === 'CORE' || value === 'SUPPORT' || value === 'EXTRAS';
}
export function inferCharacterProfileTier(input: {
  readonly profileTier?: CharacterProfileTier | null;
  readonly roleLabel?: string | null;
  readonly subtitleTag?: string | null;
}): CharacterProfileTier {
  if (isCharacterProfileTier(input.profileTier)) return input.profileTier;
  const candidate =
    input.roleLabel?.trim() ||
    splitLegacyRoleLabel(input.subtitleTag)?.roleText ||
    input.subtitleTag?.trim() ||
    '';
  if (!candidate) return 'SUPPORT';
  if (CORE_PROFILE_ROLE_LABELS.has(candidate)) return 'CORE';
  if (EXTRAS_PROFILE_ROLE_LABELS.has(candidate)) return 'EXTRAS';
  const tagTier = inferCharacterTagTier(candidate);
  if (tagTier === 'LEAD' || tagTier === 'MAIN') return 'CORE';
  if (tagTier === 'MINOR') return 'EXTRAS';
  return 'SUPPORT';
}
export function characterProfileTierFromMetadata(
  metadata: string | null | undefined,
): CharacterProfileTier | null {
  if (!metadata) return null;
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const raw = (parsed as Record<string, unknown>)['geminiProfileTier'];
    return isCharacterProfileTier(raw) ? raw : null;
  } catch {
    return null;
  }
}
export function withCharacterProfileTier(
  metadata: string | null | undefined,
  tier: CharacterProfileTier,
): string {
  let base: Record<string, unknown> = {};
  if (metadata) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(metadata);
    } catch {
      throw new Error('角色状态元数据必须是有效的 JSON 对象。');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('角色状态元数据必须是对象。');
    }
    base = { ...(parsed as Record<string, unknown>) };
  }
  base['geminiProfileTier'] = tier;
  return JSON.stringify(base);
}
export const EXCHANGE_PROTOCOL = 'harrybot-exchange/v1';
export const EXCHANGE_SOP_VERSION = 'SOP-HB-SYNC-1.0';
export const EXCHANGE_SOP_STAGES = [
  'SOP-01', 'SOP-02', 'SOP-03', 'SOP-04', 'SOP-05',
  'SOP-06', 'SOP-07', 'SOP-08', 'SOP-09', 'SOP-10',
] as const;
export const EXCHANGE_AUTOFILL_STAGES = [
  'SOP-02', 'SOP-03', 'SOP-04', 'SOP-05', 'SOP-06', 'SOP-07', 'SOP-09',
] as const;
export const EXCHANGE_TASK_TYPES = [
  'work_brief',
  'outline_and_scenes',
  'screenplay_scenes',
  'characters_and_wardrobe',
  'world_bible_and_map',
  'segments_and_prompts',
  'full_pipeline',
] as const;
const formatTrack = z.enum(['MOVIE', 'SHORT_DRAMA']);
const taskType = z.enum(EXCHANGE_TASK_TYPES);
const generationMode = z.enum(['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v']);
const targetVideoModel = z.enum([
  'minimax_h3',
  'seedance_2_0',
  'seedance_2_5',
  'kling_3_0',
  'veo_3_1',
  'google_omni_flash_1_2',
]);
const key = z.string().trim().min(1).max(256);
const title = z.string().trim().min(1).max(200);
const smallText = z.string().max(4_000);
const longText = z.string().max(250_000);
const requiredText = z.string().min(1).max(250_000).refine((value) => /\S/u.test(value));
const smallList = z.array(smallText).max(512);
const keys = z.array(key).max(1_000);
const index = z.number().int().nonnegative().max(100_000);
const positiveIndex = index.min(1);
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const timestamp = z.string().datetime({ offset: true });
const sopStage = z.enum(EXCHANGE_SOP_STAGES);
const autofillStage = z.enum(EXCHANGE_AUTOFILL_STAGES);
const slotText = z.string().trim().min(1).max(4_000);
const scenePointer = z.object({
  episodeIndex: positiveIndex.optional(),
  actIndex: positiveIndex.optional(),
  sceneCode: key,
  sceneId: key,
}).strict();
export const breakpointCursorSchema = z.object({
  sopVersion: z.literal(EXCHANGE_SOP_VERSION),
  completedSopStages: z.array(sopStage).max(EXCHANGE_SOP_STAGES.length),
  earliestIncompleteSopStage: sopStage.nullable(),
  missingSlotsToFill: smallList,
  lastCompletedPointer: scenePointer.nullable(),
  nextUnwrittenPointer: scenePointer.optional(),
  carryoverState: z.object({
    storyDayIndex: index.nullable(),
    weather: smallText.nullable(),
    characterStates: z.array(z.object({
      characterId: key,
      name: title,
      activeLookKey: key.nullable(),
      location: smallText.nullable(),
      damageAndInjury: smallText.nullable(),
      emotionalCarryover: smallText.nullable(),
    }).strict()).max(1_000),
    knownFactsLedger: smallList,
    unresolvedHooks: smallList,
  }).strict(),
}).strict();
export const assistantAutofillPlanSchema = z.object({
  sopVersion: z.literal(EXCHANGE_SOP_VERSION),
  steps: z.array(z.object({
    stage: autofillStage,
    dependsOn: z.array(autofillStage).max(EXCHANGE_AUTOFILL_STAGES.length).optional(),
    tempSceneKeys: keys.optional(),
    readbackChecks: z.array(slotText).min(1).max(128),
  }).strict()).min(1).max(EXCHANGE_AUTOFILL_STAGES.length),
}).strict().superRefine(({ steps }, ctx) => {
  const visited = new Set<z.infer<typeof autofillStage>>();
  let previous = -1;
  for (const [offset, step] of steps.entries()) {
    const position = EXCHANGE_AUTOFILL_STAGES.indexOf(step.stage);
    if (position <= previous) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', offset, 'stage'], message: '回填阶段重复或顺序错误。' });
    }
    if (step.dependsOn?.some((dependency) => !visited.has(dependency))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', offset, 'dependsOn'], message: '回填阶段依赖尚未完成。' });
    }
    visited.add(step.stage);
    previous = position;
  }
});
export const exchangeTaskSchema = z.object({
  taskType,
  mode: z.enum(['continuation', 'new_work']).optional(),
  targetScope: z.object({
    actIds: keys,
    episodeNumbers: z.array(positiveIndex).max(1_000),
    sceneIds: keys,
    characterIds: keys,
  }).strict(),
  strictBeatCheck: z.boolean(),
  targetVideoModel,
  generationMode,
  directorDepth: key,
  userPrompt: requiredText,
}).strict();
const project = z.object({ id: key, title, formatTrack }).strict();
export const exchangeRequestManifestSchema = z.object({
  protocol: z.literal(EXCHANGE_PROTOCOL),
  sopVersion: z.literal(EXCHANGE_SOP_VERSION).optional(),
  packageType: z.literal('creative_request'),
  requestId: key,
  exportedAt: timestamp,
  workstationVersion: key,
  referenceDbVersion: key,
  project: project.extend({ baseRevision: revision }),
  task: exchangeTaskSchema,
}).strict();
export const exchangeReplyManifestSchema = z.object({
  protocol: z.literal(EXCHANGE_PROTOCOL),
  sopVersion: z.literal(EXCHANGE_SOP_VERSION).optional(),
  packageType: z.literal('creative_reply'),
  replyId: key,
  inReplyTo: key.nullish(),
  generatedAt: timestamp,
  project: project.extend({ expectedRevision: revision.nullable() }),
  projectTarget: z.object({ createIfNew: z.boolean() }).strict().optional(),
  nextBreakpoint: breakpointCursorSchema.nullish(),
  summary: smallText,
  downstreamImpacts: smallList,
  validationReport: z.object({
    passed: z.boolean(),
    checkedAt: timestamp,
    checksRun: keys,
    warnings: smallList,
  }).strict(),
}).strict().superRefine((value, ctx) => {
  const fresh = value.project.id === 'new_project';
  if (!fresh && value.project.expectedRevision === null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['project', 'expectedRevision'], message: '续写回执必须提供原请求的基线版本。' });
  }
  if (!fresh && !value.inReplyTo) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['inReplyTo'], message: '续写回执必须引用原请求。' });
  }
  if (!fresh && value.projectTarget?.createIfNew) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['projectTarget', 'createIfNew'], message: '只有新作回执可以新建作品。' });
  }
}).transform((value) => ({ ...value, inReplyTo: value.inReplyTo ?? 'new_project' }));
const briefPatch = z.object({
  title: title.optional(),
  genre: z.string().max(200).optional(),
  tone: z.string().max(200).optional(),
  synopsis: longText.optional(),
  logline: z.string().max(2_000).optional(),
  theme: z.string().max(2_000).optional(),
  coreTheme: z.string().max(2_000).optional(),
  coreConflict: z.string().max(2_000).optional(),
  targetEpisodeCount: z.number().int().min(1).max(10_000).optional(),
  targetDurationMinutes: z.number().int().min(1).max(100_000).optional(),
  targetAudience: z.string().max(200).optional(),
  targetLength: smallText.optional(),
  pendingFields: smallList.optional(),
}).strict();
const worldBiblePatch = z.object({
  spacetimeBackground: longText.optional(),
  socialDailyLife: longText.optional(),
  powerOrder: longText.optional(),
  specialMechanics: longText.optional(),
  conflictPressure: longText.optional(),
  audiovisualTone: longText.optional(),
  continuityHardRules: smallList.optional(),
  pendingItems: smallList.optional(),
}).strict();
const mapPatch = z.object({
  nodes: z.array(z.object({
    nodeKey: key,
    name: title,
    relativePosition: smallText,
    elevationOrFloor: smallText.optional(),
    connectedTo: keys,
  }).strict()).max(1_000),
  characterRoutes: z.array(z.object({
    characterRef: key,
    sceneRef: key,
    pathNodeKeys: keys,
    notes: smallText.optional(),
  }).strict()).max(1_000).optional(),
}).strict();
const upsert = z.literal('upsert');
const PROFILE_FIELD_DESCRIPTIONS: Readonly<Record<CharacterProfileFieldKey, string>> = {
  gender: '生理性别（必填中文：男 / 女 / 其他 / 未知），最多100字',
  identity: '核心职业、称谓或社会身份（如：刑侦支队法医 / 前遗产清算师），最多200字',
  height: '仅填精确身高（如：182cm / 1.72m），严禁混入体态形容词或塞进 bodyType，最多100字',
  bodyType: '体型与体态轮廓（如：瘦削修长、宽肩窄腰，勿混写具体身高数字），最多100字',
  skinTone: '肤色与质感（如：冷白偏苍、常年日晒的麦芽色），最多100字',
  hairStyle: '仅写发型轮廓与长度（如：齐肩微卷碎发、利落低马尾，勿混写发色或雨雾潮气），最多200字',
  hairColor: '仅填发色词（如：乌黑 / 墨黑 / 深棕 / 银白），严禁留空或混入 hairStyle，最多100字',
  face: '脸型轮廓、骨相与整体气质神态（如：下颌线利落、轮廓冷峻；勿把五官堆在此格），最多500字',
  features: '五官细节（眉眼、鼻梁、唇形、耳廓或标志胎记，必须独立必填，勿混入 face），最多500字',
  bodyTraits: '先天或长期稳定的身体特征（如：左锁骨陈旧疤痕、修长骨节；defaultState 严禁写单场瞬时伤污），最多500字',
  topWear: '默认常态上衣/外套（不含单场临时淋湿/血污），最多500字',
  bottomWear: '默认常态裤/裙装，最多500字',
  shoes: '默认常态鞋履，最多500字',
  accessories: '默认常态随身饰品（腕表/眼镜/耳饰等），最多500字',
  props: '默认常态标志性随身道具，最多500字',
  strengths: '性格优点与核心长处（性格5子项之一），最多500字',
  weaknesses: '性格缺点与性格盲区（性格5子项之一），最多500字',
  fears: '核心恐惧、禁忌或创伤软肋（性格5子项之一），最多500字',
  desires: '深层渴望与情感诉求（性格5子项之一），最多500字',
  motives: '外在行动动机与驱动力（性格5子项之一），最多500字',
  speechPace: '语速、停顿与重音节奏特征，最多100字',
  catchphrase: '标志性口头禅或常用措辞，最多200字',
  voiceTimbre: '音域声部、共鸣腔体、声带颗粒/清亮/沙哑质感与气息特征，最多200字',
  emotionActions: '情绪变化时的典型外显动作，最多500字',
  signatureActions: '高频标志性微动作或肢体习惯，最多500字',
};
const PROFILE_FIELD_MAX = new Map<string, number>(
  CHARACTER_PROFILE_FIELDS.map(({ key, maxLength }) => [key, maxLength]),
);
const PROFILE_FIELD_KEYS_SET = new Set<string>(CHARACTER_PROFILE_FIELDS.map(({ key }) => key));
const PROFILE_SYNONYM_MAP: Readonly<Record<string, CharacterProfileFieldKey>> = {
  facialFeatures: 'features',
  complexion: 'skinTone',
  physique: 'bodyType',
  flaws: 'weaknesses',
  motivation: 'motives',
  body: 'bodyType',
  hairstyle: 'hairStyle',
  carriedItems: 'props',
};
const HOIST_STATE_KEY_MAP: Readonly<Record<string, string>> = {
  personality: 'personality',
  corePersonality: 'personality',
  corePersonalityOverride: 'personality',
  age: 'age',
  ageLabel: 'age',
  biography: 'biography',
  coreBiographyOverride: 'biography',
  background: 'background',
  backgroundStoryOverride: 'background',
  speechStyle: 'speechStyle',
  baseSpeechStyleOverride: 'speechStyle',
  behaviorHabits: 'behaviorHabits',
  baseBehaviorHabitsOverride: 'behaviorHabits',
};
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function hasMeaningfulValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  return value !== undefined && value !== null;
}
function clipAtSentenceBoundary(raw: string, maxLength: number): string {
  const trimmed = raw.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxLength) return trimmed;
  const slice = chars.slice(0, maxLength).join('');
  const minSentence = Math.floor(maxLength * 0.5);
  let lastSentence = -1;
  for (let i = minSentence; i < slice.length; i += 1) {
    if ('。！？；.!?;'.includes(slice[i]!)) lastSentence = i;
  }
  if (lastSentence >= minSentence) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const minClause = Math.floor(maxLength * 0.65);
  let lastClause = -1;
  for (let i = minClause; i < slice.length; i += 1) {
    if ('，、,'.includes(slice[i]!)) lastClause = i;
  }
  if (lastClause >= minClause) {
    return slice.slice(0, lastClause).replace(/[，、,\s]+$/u, '').trim();
  }
  return slice.replace(/[，、,\s]+$/u, '').trim();
}
function normalizeRawCharacterPatch(raw: unknown): unknown {
  if (!isPlainRecord(raw)) return raw;
  const patch: Record<string, unknown> = { ...raw };
  const profileFields: Record<string, unknown> = isPlainRecord(patch['profileFields'])
    ? { ...patch['profileFields'] }
    : {};
  const setProfile = (key: string, val: unknown): void => {
    if (!PROFILE_FIELD_KEYS_SET.has(key) || val === undefined || val === null) return;
    if (!hasMeaningfulValue(profileFields[key]) && hasMeaningfulValue(val)) {
      profileFields[key] = val;
    } else if (!(key in profileFields)) {
      profileFields[key] = val;
    }
  };
  const setTop = (key: string, val: unknown): void => {
    if (!hasMeaningfulValue(patch[key]) && hasMeaningfulValue(val)) {
      patch[key] = val;
    }
  };

  if (isPlainRecord(patch['personality'])) {
    const pObj = patch['personality'];
    const coreText = pObj['core'] ?? pObj['corePersonality'] ?? pObj['corePersonalityOverride'];
    if (typeof coreText === 'string' && coreText.trim()) {
      patch['personality'] = coreText;
    } else {
      delete patch['personality'];
    }
    for (const [k, v] of Object.entries(pObj)) {
      if (k === 'core' || k === 'corePersonality' || k === 'corePersonalityOverride') continue;
      const mapped = PROFILE_SYNONYM_MAP[k] ?? (PROFILE_FIELD_KEYS_SET.has(k) ? k : undefined);
      if (mapped) setProfile(mapped, v);
    }
  }

  for (const containerKey of ['appearance', 'clothing', 'personalityDetail'] as const) {
    const container = patch[containerKey];
    if (container === undefined) continue;
    if (isPlainRecord(container)) {
      for (const [k, v] of Object.entries(container)) {
        if (k === 'core' || k === 'corePersonality' || k === 'corePersonalityOverride') {
          setTop('personality', v);
          continue;
        }
        const mapped = PROFILE_SYNONYM_MAP[k] ?? (PROFILE_FIELD_KEYS_SET.has(k) ? k : undefined);
        if (mapped) setProfile(mapped, v);
      }
    }
    delete patch[containerKey];
  }

  for (const [k, v] of Object.entries(patch)) {
    if (k === 'gender' || k === 'identity') continue;
    const mapped = PROFILE_SYNONYM_MAP[k] ?? (PROFILE_FIELD_KEYS_SET.has(k) ? k : undefined);
    if (mapped) {
      setProfile(mapped, v);
      delete patch[k];
    }
  }

  for (const [k, v] of Object.entries({ ...profileFields })) {
    if (k in HOIST_STATE_KEY_MAP) {
      setTop(HOIST_STATE_KEY_MAP[k]!, v);
      delete profileFields[k];
      continue;
    }
    const mapped = PROFILE_SYNONYM_MAP[k];
    if (mapped) {
      setProfile(mapped, v);
      delete profileFields[k];
    }
  }

  for (const [k, v] of Object.entries(profileFields)) {
    const maxLen = PROFILE_FIELD_MAX.get(k);
    if (maxLen !== undefined && typeof v === 'string') {
      profileFields[k] = clipAtSentenceBoundary(v, maxLen);
    }
  }

  if (Object.keys(profileFields).length > 0 || raw['profileFields'] !== undefined) {
    patch['profileFields'] = profileFields;
  }
  return patch;
}
type OptionalProfileField = z.ZodOptional<z.ZodString>;
const profileFieldShape = Object.fromEntries(CHARACTER_PROFILE_FIELDS.map(({ key, maxLength }) => [
  key,
  z.string().trim().max(maxLength).describe(PROFILE_FIELD_DESCRIPTIONS[key]).optional(),
])) as Record<CharacterProfileFieldKey, OptionalProfileField>;
const lookProfileShape = Object.fromEntries(CHARACTER_LOOK_PROFILE_KEYS.map((key) =>
  [key, profileFieldShape[key]])) as Pick<typeof profileFieldShape, (typeof CHARACTER_LOOK_PROFILE_KEYS)[number]>;
const lookProfileFields = z.object({
  ...lookProfileShape,
  body: profileFieldShape.bodyType,
  hairstyle: profileFieldShape.hairStyle,
  carriedItems: profileFieldShape.props,
  appearanceNotes: smallText.optional(),
}).strict();
const characterTimelineEvent = z.object({
  eventKey: key.optional(),
  eventType: key,
  title,
  description: longText.optional(),
  storyTimeLabel: smallText.optional(),
  exactDate: smallText.optional(),
  orderIndex: index.optional(),
  resultingLookKey: key.optional(),
  sceneRef: key.optional(),
}).strict();
const characterPatchItemObject = z.object({
  op: upsert,
  characterId: key.nullable(),
  tempCharacterKey: key.nullish(),
  stage: z.enum(['draft', 'formal_archive']),
  name: title,
  profileTier: z.enum(CHARACTER_PROFILE_TIERS).optional(),
  gender: smallText.optional(),
  age: smallText.optional(),
  identity: smallText.optional(),
  roleLabel: z.enum([...new Set(Object.values(CHARACTER_TAG_PRESETS).flatMap((presets) =>
    presets.map(({ label }) => label)))] as [string, ...string[]]).optional(),
  group: z.string().trim().min(1).max(CHARACTER_GROUP_MAX).optional(),
  traits: z.array(z.string().trim().min(1).max(CHARACTER_TRAIT_MAX)).max(CHARACTER_TRAITS_MAX_COUNT).optional(),
  subtitleTag: smallText.optional(),
  positioning: smallText.optional(),
  goal: smallText.optional(),
  background: longText.optional(),
  coreGoal: smallText.optional(),
  relationships: z.array(z.object({
    targetName: title,
    relation: smallText,
  }).strict()).max(1_000).optional(),
  personality: smallText.optional(),
  speechStyle: smallText.optional(),
  behaviorHabits: smallText.optional(),
  baseBehaviorHabitsOverride: smallText.optional(),
  baseVoiceReferenceOverride: smallText.optional(),
  profileFields: z.object(profileFieldShape).strict().optional(),
  biography: smallText.optional(),
  voiceProfile: z.object({
    timbre: smallText,
    pace: smallText,
    habitualTone: smallText,
    catchphrase: smallText.optional(),
  }).strict().optional(),
  characterBehaviors: z.array(z.object({
    behaviorKey: key,
    displayName: z
      .string()
      .trim()
      .min(1, '不能为空')
      .max(24, '超过 24 字上限')
      .regex(/[\u3400-\u9FFF]/, '必须包含中文')
      .optional(),
    kind: z.enum(['SIGNATURE_SEQUENCE', 'HABIT_ACTION', 'MICRO_EXPRESSION']).optional(),
    triggerContext: smallText,
    visualAction: smallText,
    applicableLookKeys: keys,
  }).strict()).max(1_000).optional(),
  timelineEvents: z.array(characterTimelineEvent).max(1_000).optional(),
  sceneLooks: z.array(z.object({
    stateId: key.optional(),
    lookKey: key,
    label: title,
    costumeDbId: id.nullish(),
    visualPromptZh: longText.optional(),
    profileFields: lookProfileFields.optional(),
    continuityState: z.object({
      dayIndex: index.optional(),
      weatherState: smallText.optional(),
      generalState: slotText.optional(),
      damageState: smallText.optional(),
      injuryState: smallText.optional(),
    }).strict().optional(),
    boundSceneRefs: keys,
  }).strict()).max(1_000).optional(),
}).strict();
const characterPatchItem = z.preprocess(normalizeRawCharacterPatch, characterPatchItemObject);
const outlineScenePatchItem = z.object({
  op: upsert,
  sceneId: key.nullable(),
  tempSceneKey: key.nullish(),
  parentContainerRef: key,
  sceneCode: key,
  title,
  location: smallText,
  intExt: z.enum(['内', '外', '内外']),
  timeOfDay: smallText,
  summary: longText,
  purpose: smallText,
  spatialAnchor: z.object({
    sceneDbId: id.nullish(),
    north: smallText,
    south: smallText,
    east: smallText,
    west: smallText,
  }).strict().optional(),
  beats: smallList,
}).strict();
const outlinePatch = z.object({
  phaseSummaries: z.array(z.object({
    rangeLabel: key,
    summary: longText,
    paywallHookEpisode: positiveIndex.nullish(),
    paywallHookReason: smallText.nullish(),
  }).strict()).max(1_000).optional(),
  containers: z.array(z.object({
    op: upsert,
    containerType: z.enum(['ACT', 'EPISODE']),
    containerId: key.nullable(),
    tempContainerKey: key.nullish(),
    index,
    title,
    summary: longText.optional(),
  }).strict()).max(1_000).optional(),
  scenes: z.array(outlineScenePatchItem).max(1_000).optional(),
}).strict().superRefine((value, ctx) => {
  const totalBeats = (value.scenes ?? []).reduce((sum, scene) => sum + (scene.beats?.length ?? 0), 0);
  if (totalBeats > 10_000) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['scenes'],
      message: `大纲全部场次的节拍总数不能超过 10000 条（当前 ${totalBeats} 条）`,
    });
  }
});
const screenplayPatchItem = z.object({
  op: upsert,
  sceneId: key.nullable(),
  tempSceneKey: key.nullish(),
  episodeHeader: smallText.nullish(),
  slugline: key,
  castList: smallList,
  continuityCheck: z.object({
    characterGoals: smallText,
    previousSceneCarryover: smallText,
    informationBoundary: smallText,
  }).strict().optional(),
  sceneRequirements: smallList.optional(),
  propRequirements: smallList.optional(),
  wardrobeBindings: smallList.optional(),
  workstationFormattedText: requiredText.optional(),
  rawFormattedText: requiredText,
  isEpisodeEnd: z.boolean().optional(),
  cliffhangerType: z.enum(['动作将发生', '危险逼近', '信息揭示', '关系误判', '反击前置']).nullish(),
}).strict();
const directorEightDimensionsSchema = z.object({
  narrative: smallText,
  space: smallText,
  subject: smallText,
  pacing: smallText,
  cinematography: smallText,
  lighting: smallText,
  performance: smallText,
  sound: smallText,
}).strict();
export const coverageSetupPromptPatchItem = z.object({
  setupIndex: index,
  label: title,
  coverageRole: z.enum(['MASTER', 'WIDE', 'OTS', 'MCU', 'CU', 'REACTION', 'INSERT', 'CUSTOM']),
  cameraSlot: z.string().trim().min(1).max(64).optional(),
  lensMm: z.number().int().min(12).max(300).optional(),
  axisSide: z.enum(['LEFT', 'RIGHT', 'NEUTRAL']).optional(),
  coverageStartOffsetSec: z.number().min(0).max(300).default(0),
  coverageDurationSec: z.number().min(3).max(30),
  generationMode,
  targetVideoModel,
  referenceBindings: z.object({
    sceneAndPropsFirst: keys,
    charactersAndLooksSecond: keys,
  }).strict().optional(),
  directorEightDimensions: directorEightDimensionsSchema.optional(),
  finalCompiledPromptZh: requiredText,
}).strict();
const segmentAndPromptPatchItem = z.object({
  sceneRef: key,
  segmentIndex: index,
  durationSec: z.number().min(3).max(30).finite(),
  generationMode,
  targetVideoModel,
  overwriteExistingVideos: z.boolean().optional(),
  referenceBindings: z.object({
    sceneAndPropsFirst: keys,
    charactersAndLooksSecond: keys,
  }).strict(),
  directorEightDimensions: directorEightDimensionsSchema.optional(),
  finalCompiledPromptZh: requiredText,
  setups: z.array(coverageSetupPromptPatchItem).min(2).max(6).optional(),
}).strict();
const referenceCitation = z.object({ table: key, id, reason: smallText }).strict();
const assetPlanItem = z.object({
  assetKey: key,
  name: title,
  status: z.enum(['reuse', 'new', 'supplement_image']),
  existingAssetId: key.nullish().describe('ID of a usable image asset in this project. A scene, prop or design card ID is not an image ID. Omit if no image is available and use supplement_image.'),
  boundSceneRefs: keys,
}).strict();
const assetPlanPatch = z.object({
  scenes: z.array(assetPlanItem.extend({
    sceneDbId: id.nullish(),
    spatialDesign: z.object({
      doorWindowOrientation: slotText,
      keyLightPosition: slotText,
      landmarkProps: z.union([slotText, z.array(slotText).min(1).max(512)]),
      colorAndMaterial: slotText,
    }).strict(),
  })).max(1_000).optional(),
  props: z.array(assetPlanItem.extend({
    holderCharacterName: slotText,
    styleAndEra: slotText,
    material: slotText,
    scaleProportion: slotText,
    physicalState: slotText,
  })).max(1_000).optional(),
}).strict();
export const sceneDpLockPatchItem = z.object({
  sceneId: z.string().trim().min(1),
  enabled: z.boolean().optional(),
  keyLightDirection: z.string().trim().max(200).optional(),
  contrastRatio: z.string().trim().max(120).optional(),
  colorTempKelvin: z.number().int().min(1500).max(15_000).optional(),
  lutPresetId: z.string().trim().max(120).optional(),
  colorPaletteNotes: z.string().trim().max(1_000).optional(),
  defaultFocalMm: z.number().int().min(12).max(300).optional(),
  dofStyle: z.enum(['SHALLOW', 'MEDIUM', 'DEEP']).optional(),
  aspectRatio: z.enum(['21:9', '2.39:1', '1.85:1', '16:9', '9:16']).optional(),
  axisRuleNote: z.string().trim().max(500).optional(),
}).strict();
export const creativeReplyPatchesSchema = z.object({
  briefPatch: briefPatch.nullish(),
  worldBiblePatch: worldBiblePatch.nullish(),
  mapPatch: mapPatch.nullish(),
  characterPatches: z.array(characterPatchItem).max(1_000).nullish().transform((items) => items ?? undefined),
  outlinePatch: outlinePatch.nullish(),
  screenplayPatches: z.array(screenplayPatchItem).max(1_000).nullish().transform((items) => items ?? undefined),
  assetPlanPatches: assetPlanPatch.nullish(),
  segmentAndPromptPatches: z.array(segmentAndPromptPatchItem).max(1_000).nullish().transform((items) => items ?? undefined),
  referenceCitations: z.array(referenceCitation).max(1_000).nullish().transform((items) => items ?? undefined),
  sceneDpLockPatches: z.array(sceneDpLockPatchItem).max(60).nullish().transform((items) => items ?? undefined),
}).strict();
export const creativeMcpPatchesSchema = creativeReplyPatchesSchema.extend({
  screenplayPatches: z.array(screenplayPatchItem.omit({ workstationFormattedText: true }))
    .max(1).nullish().transform((items) => items ?? undefined),
}).strict();
export const creativeMcpBatchPatchesSchema = creativeReplyPatchesSchema.extend({
  screenplayPatches: z.array(screenplayPatchItem.omit({ workstationFormattedText: true }))
    .max(3).nullish().transform((items) => items ?? undefined),
}).strict();
export type ExchangeFormatTrack = z.infer<typeof formatTrack>;
export type ExchangeTaskType = z.infer<typeof taskType>;
export type BreakpointCursor = z.infer<typeof breakpointCursorSchema>;
export type AssistantAutofillPlan = z.infer<typeof assistantAutofillPlanSchema>;
export type ExchangeTask = z.infer<typeof exchangeTaskSchema>;
export type ExchangeRequestManifest = z.infer<typeof exchangeRequestManifestSchema>;
export type ExchangeReplyManifest = z.infer<typeof exchangeReplyManifestSchema>;
export type CreativeRequestManifest = ExchangeRequestManifest;
export type CreativeReplyManifest = ExchangeReplyManifest;
export type BriefPatch = z.infer<typeof briefPatch>;
export type WorldBiblePatch = z.infer<typeof worldBiblePatch>;
export type MapPatch = z.infer<typeof mapPatch>;
export type CharacterPatchItem = z.infer<typeof characterPatchItem>;
export type CharacterLookProfileFields = z.infer<typeof lookProfileFields>;
export type CharacterTimelineEventPatch = z.infer<typeof characterTimelineEvent>;
export type OutlineScenePatchItem = z.infer<typeof outlineScenePatchItem>;
export type OutlinePatch = z.infer<typeof outlinePatch>;
export type ScreenplayPatchItem = z.infer<typeof screenplayPatchItem>;
export type AssetPlanPatch = z.infer<typeof assetPlanPatch>;
export type CoverageSetupPromptPatchItem = z.infer<typeof coverageSetupPromptPatchItem>;
export type SegmentAndPromptPatchItem = z.infer<typeof segmentAndPromptPatchItem>;
export type SceneDpLockPatchItem = z.infer<typeof sceneDpLockPatchItem>;
export type CreativeReplyPatches = z.infer<typeof creativeReplyPatchesSchema>;

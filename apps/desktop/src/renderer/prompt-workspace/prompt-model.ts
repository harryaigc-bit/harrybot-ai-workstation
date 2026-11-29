/**
 * What the 提示词 page needs to know about generation modes, reference materials and the models of
 * the frozen design — pure data and rules, no UI.
 *
 * - The six generation modes decide which reference material a request can carry (design: 参考素材
 *   的启用规则). The material kinds and their counts per mode are the frozen design's structural
 *   limits; a model's own verified capability may only lower them, never raise them.
 * - The design's five video models are always shown. Whether one can be chosen is decided by the
 *   real registry (`MODEL_OPTIONS`): a model that is registered and has a compiler is selectable; any
 *   other is shown disabled with the reason. Nothing is marked as working by the page itself.
 */
import type { PromptModelOptions, PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import type { PromptMaterialPlacement } from '@hairuibo/prompt-domain';

export type GenerationMode = 't2v' | 'i2v' | 'fl2v' | 'r2v' | 'v2v' | 'rv2v';
export type MaterialKind = 'image' | 'video';

export const GENERATION_MODES: readonly GenerationMode[] = [
  't2v',
  'i2v',
  'fl2v',
  'r2v',
  'v2v',
  'rv2v',
];

export const MODE_NAMES: Readonly<Record<GenerationMode, string>> = {
  t2v: '文生视频',
  i2v: '图生视频',
  fl2v: '首尾帧',
  r2v: '主体参考',
  v2v: '视频转视频',
  rv2v: '综合参考',
};

/** Most reference images / videos of the frozen design (the 图片 slots expand 3 → 6 → 9). */
export const MAX_MATERIALS: Readonly<Record<MaterialKind, number>> = { image: 9, video: 3 };

/** How many materials of each kind a mode takes (0 = the whole block is disabled). */
const CAPS: Readonly<Record<GenerationMode, Readonly<Record<MaterialKind, number>>>> = {
  t2v: { image: 0, video: 0 },
  i2v: { image: 9, video: 0 },
  fl2v: { image: 2, video: 0 },
  r2v: { image: 9, video: 3 },
  v2v: { image: 0, video: 1 },
  rv2v: { image: 9, video: 1 },
};

export function capOf(kind: MaterialKind, mode: GenerationMode): number {
  return CAPS[mode][kind];
}

export function reasonOf(mode: GenerationMode, kind: MaterialKind): string {
  if (capOf(kind, mode) === 0) {
    return mode === 't2v'
      ? '当前模式无需参考素材'
      : `当前模式不支持${kind === 'image' ? '图片' : '视频'}素材`;
  }
  if (kind === 'image') return '当前模式仅支持首帧与尾帧';
  return mode === 'v2v' ? '当前模式仅支持一个源视频' : '当前模式仅支持一个目标视频';
}

// ---- Material roles ---------------------------------------------------------------------------

export interface RoleDefinition {
  readonly key: string;
  readonly label: string;
  readonly slot: PromptMaterialPlacement['slot'];
  readonly referencePurpose?: PromptMaterialPlacement['referencePurpose'];
  readonly sourceVideoUsage?: PromptMaterialPlacement['sourceVideoUsage'];
  /** Only one material of the mode may hold this role; a new binding replaces the old one. */
  readonly unique: boolean;
}

const role = (
  key: string,
  label: string,
  slot: PromptMaterialPlacement['slot'],
  unique: boolean,
  extra: Pick<RoleDefinition, 'referencePurpose' | 'sourceVideoUsage'> = {},
): RoleDefinition => ({ key, label, slot, unique, ...extra });

/** Roles a material can take, per kind and mode (design: 素材用途按模式合法). */
const ROLES: Readonly<
  Record<MaterialKind, Readonly<Partial<Record<GenerationMode, readonly RoleDefinition[]>>>>
> = {
  image: {
    i2v: [role('base', '基础图', 'inputImage', true)],
    fl2v: [role('first', '首帧', 'firstFrame', true), role('last', '尾帧', 'lastFrame', true)],
    r2v: [
      role('subject', '主体参考图', 'referenceImages', false, { referencePurpose: 'identity' }),
    ],
    rv2v: [
      role('char', '角色参考', 'referenceImages', false, { referencePurpose: 'identity' }),
      role('scene', '场景参考', 'referenceImages', false, { referencePurpose: 'environment' }),
      role('other', '其他参考', 'referenceImages', false, { referencePurpose: 'other' }),
    ],
  },
  video: {
    v2v: [role('source', '源视频', 'sourceVideo', true, { sourceVideoUsage: 'editing' })],
    rv2v: [role('target', '目标视频', 'sourceVideo', true, { sourceVideoUsage: 'editing' })],
  },
};

export function rolesOf(kind: MaterialKind, mode: GenerationMode): readonly RoleDefinition[] {
  return ROLES[kind][mode] ?? [];
}

/**
 * The slot a material without an explicit role takes in a mode: reference materials are references;
 * the single video of v2v / rv2v is the source video. Only an explicit role makes an image the input
 * image or a frame, so the author's choice is never guessed.
 */
export function defaultSlot(
  kind: MaterialKind,
  mode: GenerationMode,
): PromptMaterialPlacement['slot'] | null {
  if (capOf(kind, mode) === 0) return null;
  if (kind === 'image') return 'referenceImages';
  return mode === 'v2v' || mode === 'rv2v' ? 'sourceVideo' : 'referenceVideos';
}

// ---- Models -----------------------------------------------------------------------------------

export interface FrozenModel {
  readonly id: string;
  readonly label: string;
}

/** The video models of the frozen design, in its order. */
export const FROZEN_MODELS: readonly FrozenModel[] = [
  { id: 'minimax_h3', label: 'MiniMax H3' },
  { id: 'seedance_2_5', label: 'Seedance 2.5' },
  { id: 'seedance_2_0', label: 'Seedance 2.0' },
  { id: 'kling_3_0', label: 'Kling 3.0' },
  { id: 'veo_3_1', label: 'Veo 3.1' },
  { id: 'google_omni_flash_1_2', label: 'Gemini Omni 1.2 Flash' },
];

export interface ModelChoice {
  readonly id: string;
  readonly label: string;
  readonly enabled: boolean;
  /** Chinese reason a disabled model cannot be chosen. */
  readonly reason: string | null;
  readonly version: string | null;
}

/** The five frozen models with what the real registry says about each (unknown models are unavailable). */
export function modelChoices(options: PromptModelOptions | null): readonly ModelChoice[] {
  return FROZEN_MODELS.map((frozen): ModelChoice => {
    if (options === null) {
      return { ...frozen, enabled: false, reason: '模型能力尚未载入', version: null };
    }
    const found = options.targets.find((target) => target.definition.id === frozen.id);
    if (!found) {
      return {
        ...frozen,
        enabled: false,
        reason: '当前版本没有登记这个模型，暂不可用。',
        version: null,
      };
    }
    if (!found.compileAvailable) {
      return {
        ...frozen,
        enabled: false,
        reason: found.unavailableReason ?? '该模型的提示词编译器尚未实现，暂不可用。',
        version: found.definition.version,
      };
    }
    return { ...frozen, enabled: true, reason: null, version: found.definition.version };
  });
}

const DEFAULT_MODEL_CLIP_LIMITS: Readonly<Record<string, number>> = {
  minimax_h3: 15,
  seedance_2_5: 15,
  seedance_2_0: 15,
  kling_3_0: 10,
  veo_3_1: 8,
  google_omni_flash_1_2: 15,
};

export function modelDisplayLabel(targetModel: string): string {
  return FROZEN_MODELS.find((item) => item.id === targetModel)?.label ?? targetModel;
}

export function defaultMaxSegmentSecondsForModel(
  targetModel: string,
  options: PromptModelOptions | null,
  generationMode?: GenerationMode,
): number {
  const modeCap =
    targetModel === 'google_omni_flash_1_2' && generationMode === 'fl2v' ? 10 : undefined;
  const fromRegistry = options?.targets.find((item) => item.definition.id === targetModel)
    ?.capability?.maxSingleClipDurationSeconds;
  if (typeof fromRegistry === 'number' && Number.isFinite(fromRegistry) && fromRegistry >= 5) {
    const resolved = Math.min(30, Math.max(5, Math.round(fromRegistry)));
    return modeCap !== undefined ? Math.min(resolved, modeCap) : resolved;
  }
  const base = DEFAULT_MODEL_CLIP_LIMITS[targetModel] ?? 15;
  return modeCap !== undefined ? Math.min(base, modeCap) : base;
}

export const LEVELS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'quick', label: '快速生成' },
  { id: 'director', label: '导演增强' },
  { id: 'professional', label: '专业导演' },
  { id: 'precision', label: '精准控制' },
];

export const PLATFORMS = {
  MOVIE: { label: '电影台', ratio: '21:9' },
  SHORT_DRAMA: { label: '短剧台', ratio: '16:9' },
} as const;
export type PromptPlatform = keyof typeof PLATFORMS;

export function platformOf(draft: PromptWorkspaceDraft): PromptPlatform {
  return draft.configuration.creativeProfile === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
}

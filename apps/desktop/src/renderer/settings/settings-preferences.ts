import type { CharacterTagPresetMode } from '@hairuibo/shared-types';
import { DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
export type TokenMode = 'quality' | 'balanced' | 'economy';
export const TOKEN_MODES: readonly TokenMode[] = ['quality', 'balanced', 'economy'];
export const TOKEN_MODE_LABELS: Record<TokenMode, string> = {
  quality: '质量优先',
  balanced: '均衡',
  economy: '节省用量',
};
export const DEFAULT_TOKEN_MODE: TokenMode = 'balanced';
const TOKEN_MODE_KEY = 'hairuibo.settings.tokenMode';
export function readTokenMode(): TokenMode {
  try {
    const stored = window.localStorage.getItem(TOKEN_MODE_KEY);
    return TOKEN_MODES.find((mode) => mode === stored) ?? DEFAULT_TOKEN_MODE;
  } catch {
    return DEFAULT_TOKEN_MODE;
  }
}
export function writeTokenMode(mode: TokenMode): boolean {
  try {
    window.localStorage.setItem(TOKEN_MODE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}
export type CharacterListGroupMode = 'tier' | 'group' | 'flat';
export const CHARACTER_LIST_GROUP_MODES: readonly CharacterListGroupMode[] = [
  'tier',
  'group',
  'flat',
];
export const CHARACTER_LIST_GROUP_LABELS: Readonly<Record<CharacterListGroupMode, string>> = {
  tier: '按番位',
  group: '按阵营',
  flat: '平铺',
};
export type CharacterListDensity = 'two-line' | 'compact';
export const CHARACTER_LIST_DENSITIES: readonly CharacterListDensity[] = ['two-line', 'compact'];
export const CHARACTER_LIST_DENSITY_LABELS: Readonly<Record<CharacterListDensity, string>> = {
  'two-line': '双行详显',
  compact: '单行紧凑',
};
export const CHARACTER_TAG_PRESET_MODES: readonly CharacterTagPresetMode[] = [
  'ENSEMBLE',
  'PROTAGONIST',
];
export interface CharacterPrefs {
  readonly listGroupMode: CharacterListGroupMode;
  readonly listDensity: CharacterListDensity;
  readonly tagPresetMode: CharacterTagPresetMode;
}
export const DEFAULT_CHARACTER_PREFS: CharacterPrefs = {
  listGroupMode: 'tier',
  listDensity: 'two-line',
  tagPresetMode: 'ENSEMBLE',
};
export const CHARACTER_PREFS_EVENT = 'hairuibo:character-prefs-changed';
const CHAR_GROUP_MODE_KEY = 'hairuibo.settings.charListGroupMode';
const CHAR_DENSITY_KEY = 'hairuibo.settings.charListDensity';
const CHAR_PRESET_MODE_KEY = 'hairuibo.settings.charTagPresetMode';
export function readCharacterPrefs(): CharacterPrefs {
  try {
    const rawGroup = window.localStorage.getItem(CHAR_GROUP_MODE_KEY);
    const rawDensity = window.localStorage.getItem(CHAR_DENSITY_KEY);
    const rawPreset = window.localStorage.getItem(CHAR_PRESET_MODE_KEY);
    return {
      listGroupMode:
        CHARACTER_LIST_GROUP_MODES.find((item) => item === rawGroup) ??
        DEFAULT_CHARACTER_PREFS.listGroupMode,
      listDensity:
        CHARACTER_LIST_DENSITIES.find((item) => item === rawDensity) ??
        DEFAULT_CHARACTER_PREFS.listDensity,
      tagPresetMode:
        CHARACTER_TAG_PRESET_MODES.find((item) => item === rawPreset) ??
        DEFAULT_CHARACTER_PREFS.tagPresetMode,
    };
  } catch {
    return DEFAULT_CHARACTER_PREFS;
  }
}
export function writeCharacterPrefs(patch: Partial<CharacterPrefs>): boolean {
  let ok = true;
  try {
    if (patch.listGroupMode !== undefined) {
      window.localStorage.setItem(CHAR_GROUP_MODE_KEY, patch.listGroupMode);
    }
    if (patch.listDensity !== undefined) {
      window.localStorage.setItem(CHAR_DENSITY_KEY, patch.listDensity);
    }
    if (patch.tagPresetMode !== undefined) {
      window.localStorage.setItem(CHAR_PRESET_MODE_KEY, patch.tagPresetMode);
    }
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(CHARACTER_PREFS_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
export function subscribeCharacterPrefs(listener: (prefs: CharacterPrefs) => void): () => void {
  const onChange = (): void => {
    listener(readCharacterPrefs());
  };
  window.addEventListener(CHARACTER_PREFS_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHARACTER_PREFS_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
export type PromptSegmentationMode = 'story_beat' | 'fixed_duration';
export type MaxSegmentSecondsMode = 'model' | 'custom';
export type ExistingSegmentPolicy = 'ask' | 'reuse' | 'overwrite';
export const SEGMENT_MAX_CAP_PRESETS = [5, 10, 15, 30] as const;
export type SegmentMaxCapPreset = (typeof SEGMENT_MAX_CAP_PRESETS)[number];
export const PROMPT_SEGMENTATION_MODES: readonly PromptSegmentationMode[] = [
  'story_beat',
  'fixed_duration',
];
export const PROMPT_SEGMENTATION_MODE_LABELS: Readonly<Record<PromptSegmentationMode, string>> = {
  story_beat: '按剧情节拍自动分段',
  fixed_duration: '按固定时长均匀分段',
};
export const EXISTING_SEGMENT_POLICIES: readonly ExistingSegmentPolicy[] = [
  'ask',
  'reuse',
  'overwrite',
];
export const EXISTING_SEGMENT_POLICY_LABELS: Readonly<Record<ExistingSegmentPolicy, string>> = {
  ask: '生成前可选沿用或覆盖',
  reuse: '默认沿用已有分段',
  overwrite: '默认覆盖重分（可回退）',
};
export interface PromptSegmentationPrefs {
  readonly segmentationMode: PromptSegmentationMode;
  readonly maxSegmentSecondsMode: MaxSegmentSecondsMode;
  readonly customMaxSegmentSeconds: number;
  readonly existingSegmentPolicy: ExistingSegmentPolicy;
}
export const DEFAULT_PROMPT_SEGMENTATION_PREFS: PromptSegmentationPrefs = {
  segmentationMode: 'story_beat',
  maxSegmentSecondsMode: 'custom',
  customMaxSegmentSeconds: 15,
  existingSegmentPolicy: 'ask',
};
export const PROMPT_SEGMENTATION_PREFS_EVENT = 'hairuibo:prompt-segmentation-prefs-changed';
const SEG_MODE_KEY = 'hairuibo.settings.promptSegmentationMode';
const SEG_CAP_MODE_KEY = 'hairuibo.settings.maxSegmentSecondsMode';
const SEG_CAP_VALUE_KEY = 'hairuibo.settings.customMaxSegmentSeconds';
const SEG_EXISTING_POLICY_KEY = 'hairuibo.settings.existingSegmentPolicy';
function clampSegmentCap(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PROMPT_SEGMENTATION_PREFS.customMaxSegmentSeconds;
  return Math.min(30, Math.max(5, Math.round(value)));
}
export function snapSegmentCapPreset(value: number): SegmentMaxCapPreset {
  if (!Number.isFinite(value)) return 15;
  const clamped = clampSegmentCap(value);
  if (clamped <= 7) return 5;
  if (clamped <= 12) return 10;
  if (clamped <= 22) return 15;
  return 30;
}
export function readPromptSegmentationPrefs(): PromptSegmentationPrefs {
  try {
    const rawMode = window.localStorage.getItem(SEG_MODE_KEY);
    const rawCapMode = window.localStorage.getItem(SEG_CAP_MODE_KEY);
    const rawCapStr = window.localStorage.getItem(SEG_CAP_VALUE_KEY);
    const rawCapVal =
      rawCapStr !== null && rawCapStr.trim() !== '' ? Number(rawCapStr) : Number.NaN;
    const rawPolicy = window.localStorage.getItem(SEG_EXISTING_POLICY_KEY);
    return {
      segmentationMode:
        PROMPT_SEGMENTATION_MODES.find((item) => item === rawMode) ??
        DEFAULT_PROMPT_SEGMENTATION_PREFS.segmentationMode,
      maxSegmentSecondsMode:
        rawCapMode === 'custom' || rawCapMode === 'model'
          ? rawCapMode
          : DEFAULT_PROMPT_SEGMENTATION_PREFS.maxSegmentSecondsMode,
      customMaxSegmentSeconds: Number.isFinite(rawCapVal)
        ? clampSegmentCap(rawCapVal)
        : DEFAULT_PROMPT_SEGMENTATION_PREFS.customMaxSegmentSeconds,
      existingSegmentPolicy:
        EXISTING_SEGMENT_POLICIES.find((item) => item === rawPolicy) ??
        DEFAULT_PROMPT_SEGMENTATION_PREFS.existingSegmentPolicy,
    };
  } catch {
    return DEFAULT_PROMPT_SEGMENTATION_PREFS;
  }
}
export function writePromptSegmentationPrefs(patch: Partial<PromptSegmentationPrefs>): boolean {
  let ok = true;
  try {
    if (patch.segmentationMode !== undefined) {
      window.localStorage.setItem(SEG_MODE_KEY, patch.segmentationMode);
    }
    if (patch.maxSegmentSecondsMode !== undefined) {
      window.localStorage.setItem(SEG_CAP_MODE_KEY, patch.maxSegmentSecondsMode);
    }
    if (patch.customMaxSegmentSeconds !== undefined) {
      window.localStorage.setItem(
        SEG_CAP_VALUE_KEY,
        String(clampSegmentCap(patch.customMaxSegmentSeconds)),
      );
    }
    if (patch.existingSegmentPolicy !== undefined) {
      window.localStorage.setItem(SEG_EXISTING_POLICY_KEY, patch.existingSegmentPolicy);
    }
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(PROMPT_SEGMENTATION_PREFS_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
export function subscribePromptSegmentationPrefs(
  listener: (prefs: PromptSegmentationPrefs) => void,
): () => void {
  const onChange = (): void => {
    listener(readPromptSegmentationPrefs());
  };
  window.addEventListener(PROMPT_SEGMENTATION_PREFS_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(PROMPT_SEGMENTATION_PREFS_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
export function resolveEffectiveMaxSegmentSeconds(
  prefs: PromptSegmentationPrefs,
  fallbackModelCap = 15,
): number {
  if (prefs.maxSegmentSecondsMode === 'model') {
    return clampSegmentCap(fallbackModelCap);
  }
  return clampSegmentCap(prefs.customMaxSegmentSeconds);
}
const ANTIGRAVITY_PLANNING_MODEL_KEY = 'hairuibo.prompt.antigravityModel';
export const ANTIGRAVITY_PLANNING_MODEL_EVENT = 'hairuibo:antigravity-planning-model-changed';
export function readAntigravityPlanningModel(): string {
  try {
    const stored = window.localStorage.getItem(ANTIGRAVITY_PLANNING_MODEL_KEY)?.trim();
    return stored || DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID;
  } catch {
    return DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID;
  }
}
export function writeAntigravityPlanningModel(modelId: string): boolean {
  const trimmed = modelId.trim();
  if (!trimmed) return false;
  let ok = true;
  try {
    window.localStorage.setItem(ANTIGRAVITY_PLANNING_MODEL_KEY, trimmed);
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(ANTIGRAVITY_PLANNING_MODEL_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
export function subscribeAntigravityPlanningModel(listener: (modelId: string) => void): () => void {
  const onChange = (): void => {
    listener(readAntigravityPlanningModel());
  };
  window.addEventListener(ANTIGRAVITY_PLANNING_MODEL_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(ANTIGRAVITY_PLANNING_MODEL_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

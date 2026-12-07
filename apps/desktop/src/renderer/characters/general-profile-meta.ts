import {
  INNATE_PHYSIQUE_PROFILE_KEYS,
  OPTIONAL_STYLING_PROFILE_KEYS,
  characterLookNotes,
  readArchivedLegacyLook,
  type CharacterState,
} from '@hairuibo/shared-types';
import { parseJsonRecord } from './character-visual-meta';

export const IP_CASTING_FIT_PRESETS = [
  '悬疑犯罪',
  '古装权谋',
  '都市情感',
  '科幻末世',
  '武侠动作',
  '现实主义',
  '奇幻仙侠',
  '喜剧日常',
] as const;

export const IP_APPEARANCE_PROFILE_KEYS = [
  'gender',
  'height',
  'bodyType',
  'skinTone',
  'hairStyle',
  'hairColor',
  'face',
  'features',
  'bodyTraits',
  'voiceTimbre',
] as const;

export const IP_INNATE_PHYSIQUE_KEYS = INNATE_PHYSIQUE_PROFILE_KEYS;
export const IP_OPTIONAL_STYLING_KEYS = OPTIONAL_STYLING_PROFILE_KEYS;

export function isArchivedLegacyLook(state: CharacterState | null | undefined): boolean {
  return state ? readArchivedLegacyLook(state.metadata) : false;
}

export const IP_CASTING_FIT_MAX = 400;

export function readIpCastingFit(metadata: string | null | undefined): string {
  const parsed = parseJsonRecord(metadata ?? null);
  const raw = parsed?.['ipCastingFit'];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function withIpCastingFit(
  metadata: string | null | undefined,
  castingFit: string,
): string {
  const base = parseJsonRecord(metadata ?? null) ?? {};
  const next: Record<string, unknown> = { ...base };
  const clean = castingFit.trim();
  if (clean) next['ipCastingFit'] = clean;
  else delete next['ipCastingFit'];
  return JSON.stringify(next);
}

export function summarizeIpAppearance(state: CharacterState | null | undefined): string {
  if (!state) return '';
  const profile = state.profileFields ?? {};
  const parts = [
    profile['gender'],
    state.ageLabel,
    profile['height'],
    profile['bodyType'],
    profile['face'],
    profile['voiceTimbre'],
  ]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));
  const summary = parts.slice(0, 5).join(' · ');
  if (summary) return summary;
  const notes = characterLookNotes(state.metadata)?.trim() ?? '';
  return notes.length > 48 ? `${notes.slice(0, 48)}…` : notes;
}

export function togglePresetToken(current: string, preset: string): string {
  const tokens = current
    .split(/[、，,/]/u)
    .map((item) => item.trim())
    .filter(Boolean);
  const exists = tokens.includes(preset);
  const next = exists ? tokens.filter((item) => item !== preset) : [...tokens, preset];
  return next.join('、');
}

export const IP_LIFE_STAGE_PRESETS = [
  { key: 'childhood', label: '童年', defaultAge: '6-10岁', order: 10 },
  { key: 'teen', label: '少年', defaultAge: '14-18岁', order: 20 },
  { key: 'youth', label: '青年', defaultAge: '20-35岁', order: 30 },
  { key: 'middle', label: '中年', defaultAge: '40-55岁', order: 40 },
  { key: 'elder', label: '老年', defaultAge: '65岁+', order: 50 },
  { key: 'custom', label: '自定义阶段', defaultAge: '', order: 35 },
] as const;

export type IpLifeStageKey = (typeof IP_LIFE_STAGE_PRESETS)[number]['key'];

export interface IpGrowthStageMeta {
  readonly stageKey: IpLifeStageKey;
  readonly stageLabel: string;
  readonly stageOrder: number;
  readonly stageSummary: string;
}

const VALID_STAGE_KEYS = new Set<string>(IP_LIFE_STAGE_PRESETS.map((item) => item.key));

export function readIpGrowthStage(metadata: string | null | undefined): IpGrowthStageMeta | null {
  const parsed = parseJsonRecord(metadata ?? null);
  const raw = parsed?.['ipGrowthStage'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const rawKey = typeof rec['stageKey'] === 'string' && VALID_STAGE_KEYS.has(rec['stageKey'])
    ? (rec['stageKey'] as IpLifeStageKey)
    : 'custom';
  const preset = IP_LIFE_STAGE_PRESETS.find((item) => item.key === rawKey) ?? IP_LIFE_STAGE_PRESETS[5];
  const stageLabel =
    typeof rec['stageLabel'] === 'string' && rec['stageLabel'].trim()
      ? rec['stageLabel'].trim()
      : preset.label;
  const stageOrder =
    typeof rec['stageOrder'] === 'number' && Number.isFinite(rec['stageOrder'])
      ? rec['stageOrder']
      : preset.order;
  const stageSummary = typeof rec['stageSummary'] === 'string' ? rec['stageSummary'].trim() : '';
  return { stageKey: rawKey, stageLabel, stageOrder, stageSummary };
}

export function withIpGrowthStage(
  metadata: string | null | undefined,
  stage: IpGrowthStageMeta | null,
): string {
  const base = parseJsonRecord(metadata ?? null) ?? {};
  const next: Record<string, unknown> = { ...base };
  if (stage) {
    next['ipGrowthStage'] = {
      stageKey: stage.stageKey,
      stageLabel: stage.stageLabel.trim(),
      stageOrder: stage.stageOrder,
      stageSummary: stage.stageSummary.trim(),
    };
  } else {
    delete next['ipGrowthStage'];
  }
  return JSON.stringify(next);
}

export function parseAgeSortValue(ageLabel: string | null | undefined): number | null {
  if (!ageLabel) return null;
  const match = ageLabel.match(/(\d{1,3})/u);
  if (!match || !match[1]) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

export function sortGrowthStates(
  states: readonly CharacterState[],
  defaultStateId: string,
): CharacterState[] {
  return [...states].sort((a, b) => {
    const aMeta = readIpGrowthStage(a.metadata);
    const bMeta = readIpGrowthStage(b.metadata);
    const aIsDefault = a.id === defaultStateId;
    const bIsDefault = b.id === defaultStateId;
    const aAge = parseAgeSortValue(a.ageLabel);
    const bAge = parseAgeSortValue(b.ageLabel);
    const aOrder = aMeta?.stageOrder ?? (aIsDefault ? (aAge ?? 25) : 60);
    const bOrder = bMeta?.stageOrder ?? (bIsDefault ? (bAge ?? 25) : 60);
    if (aOrder !== bOrder) return aOrder - bOrder;
    if (aAge !== null && bAge !== null && aAge !== bAge) return aAge - bAge;
    if (aIsDefault !== bIsDefault) return Number(bIsDefault) - Number(aIsDefault);
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function summarizeWorkLook(state: CharacterState): string {
  const pf = state.profileFields ?? {};
  const parts = [
    pf['topWear'],
    pf['bottomWear'],
    pf['hairStyle'],
    pf['accessories'],
    pf['face'],
  ]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));
  const fieldSummary = parts.slice(0, 4).join(' · ');
  if (fieldSummary) return fieldSummary;
  const lookNotes = characterLookNotes(state.metadata)?.trim();
  if (lookNotes) return lookNotes.length > 110 ? `${lookNotes.slice(0, 110)}…` : lookNotes;
  const parsed = parseJsonRecord(state.metadata);
  const geminiLook = parsed?.['geminiExchangeLook'];
  if (geminiLook && typeof geminiLook === 'object' && !Array.isArray(geminiLook)) {
    const prompt = (geminiLook as Record<string, unknown>)['visualPromptZh'];
    if (typeof prompt === 'string' && prompt.trim()) {
      const clean = prompt.trim();
      return clean.length > 110 ? `${clean.slice(0, 110)}…` : clean;
    }
  }
  return '';
}

/**
 * Structured, backward-compatible character tag helpers (tier + identity + faction/group + traits).
 *
 * `Character.roleLabel` stores only the short primary role/tier badge (e.g. "核心", "男主", "反派"),
 * `identity` syncs with the default state's `t_char_profile.identity` (e.g. "退伍修表匠"), and
 * `tagMeta` is stored under `characterTags` inside the default state's `metadata` JSON.
 */

export type CharacterTagTier = 'LEAD' | 'MAIN' | 'SUPPORT' | 'MINOR';

export type CharacterTagPresetMode = 'ENSEMBLE' | 'PROTAGONIST';

export interface CharacterTagMeta {
  readonly tier: CharacterTagTier | null;
  readonly group: string | null;
  readonly traits: readonly string[];
}

export interface CharacterTagPreset {
  readonly label: string;
  readonly tier: CharacterTagTier;
}

export interface LegacyRoleLabelSplit {
  readonly roleText: string;
  readonly identity: string;
  readonly tier: CharacterTagTier | null;
}

export interface ResolvedCharacterTags {
  readonly tier: CharacterTagTier | null;
  readonly tierLabel: string | null;
  readonly roleLabel: string | null;
  readonly identity: string | null;
  readonly group: string | null;
  readonly traits: readonly string[];
  readonly legacySplit: LegacyRoleLabelSplit | null;
}

export const CHARACTER_TAG_TIERS: readonly CharacterTagTier[] = ['LEAD', 'MAIN', 'SUPPORT', 'MINOR'];

export const CHARACTER_TAG_TIER_LABELS: Readonly<Record<CharacterTagTier, string>> = {
  LEAD: '核心领衔',
  MAIN: '主要角色',
  SUPPORT: '配角支线',
  MINOR: '客串群演',
};

export const CHARACTER_TAG_TIER_SHORT_LABELS: Readonly<Record<CharacterTagTier, string>> = {
  LEAD: '核心',
  MAIN: '主要',
  SUPPORT: '配角',
  MINOR: '客串',
};

export const CHARACTER_TAG_PRESET_MODE_LABELS: Readonly<Record<CharacterTagPresetMode, string>> = {
  ENSEMBLE: '群像向',
  PROTAGONIST: '主角向',
};

export const CHARACTER_TAG_PRESETS: Readonly<
  Record<CharacterTagPresetMode, readonly CharacterTagPreset[]>
> = {
  ENSEMBLE: [
    { label: '核心', tier: 'LEAD' },
    { label: '领衔', tier: 'LEAD' },
    { label: '主线', tier: 'LEAD' },
    { label: '主力', tier: 'MAIN' },
    { label: '要角', tier: 'MAIN' },
    { label: '对手', tier: 'MAIN' },
    { label: '纽带', tier: 'SUPPORT' },
    { label: '支线', tier: 'SUPPORT' },
    { label: '配角', tier: 'SUPPORT' },
    { label: '客串', tier: 'MINOR' },
    { label: '背景', tier: 'MINOR' },
  ],
  PROTAGONIST: [
    { label: '主角', tier: 'LEAD' },
    { label: '男主', tier: 'LEAD' },
    { label: '女主', tier: 'LEAD' },
    { label: '双男主', tier: 'LEAD' },
    { label: '双女主', tier: 'LEAD' },
    { label: '男二', tier: 'MAIN' },
    { label: '女二', tier: 'MAIN' },
    { label: '反派', tier: 'MAIN' },
    { label: '配角', tier: 'SUPPORT' },
    { label: '导师', tier: 'SUPPORT' },
    { label: '盟友', tier: 'SUPPORT' },
    { label: '客串', tier: 'MINOR' },
    { label: '群演', tier: 'MINOR' },
  ],
};

export const CHARACTER_ROLE_RECOMMENDED_MAX = 4;
export const CHARACTER_GROUP_MAX = 20;
export const CHARACTER_TRAIT_MAX = 12;
export const CHARACTER_TRAITS_MAX_COUNT = 5;

const TIER_SORT_WEIGHT: Readonly<Record<CharacterTagTier, number>> = {
  LEAD: 0,
  MAIN: 1,
  SUPPORT: 2,
  MINOR: 3,
};

const TIER_PATTERNS: readonly (readonly [CharacterTagTier, RegExp])[] = [
  ['LEAD', /^(?:双?[男女]主|主角|核心|领衔|主线|一番|群像核心|核心群像|protagonist)/iu],
  ['MAIN', /^(?:[男女][二三]|反派|对手|主力|要角|主演|antagonist)/iu],
  ['SUPPORT', /^(?:配角|纽带|盟友|导师|支线|线人|supporting)/iu],
  ['MINOR', /^(?:客串|龙套|群演|路人|背景|特出|minor)/iu],
];

const TIER_CONTAINS_PATTERNS: readonly (readonly [CharacterTagTier, RegExp])[] = [
  ['LEAD', /(?:双?[男女]主|主角|核心|领衔|一番|protagonist)/iu],
  ['MAIN', /(?:[男女][二三]|反派|对手|主力|要角|antagonist)/iu],
  ['SUPPORT', /(?:配角|纽带|盟友|导师|支线|supporting)/iu],
  ['MINOR', /(?:客串|龙套|群演|路人|背景|minor)/iu],
];

function capChars(text: string, maxChars: number): string {
  const chars = Array.from(text.trim());
  return chars.length <= maxChars ? chars.join('') : chars.slice(0, maxChars).join('');
}

export function isCharacterTagTier(value: unknown): value is CharacterTagTier {
  return value === 'LEAD' || value === 'MAIN' || value === 'SUPPORT' || value === 'MINOR';
}

export function inferCharacterTagTier(roleLabel: string | null | undefined): CharacterTagTier | null {
  const clean = typeof roleLabel === 'string' ? roleLabel.trim() : '';
  if (!clean) return null;
  for (const [tier, pattern] of TIER_PATTERNS) {
    if (pattern.test(clean)) return tier;
  }
  for (const [tier, pattern] of TIER_CONTAINS_PATTERNS) {
    if (pattern.test(clean)) return tier;
  }
  return null;
}

export function splitLegacyRoleLabel(
  roleLabel: string | null | undefined,
): LegacyRoleLabelSplit | null {
  const clean = typeof roleLabel === 'string' ? roleLabel.trim() : '';
  if (!clean) return null;
  const match = /^(.+?)\s*[/／|｜·]\s*(.+)$/.exec(clean);
  if (!match) return null;
  const rawRole = match[1]?.trim() ?? '';
  const identity = match[2]?.trim() ?? '';
  if (!rawRole || !identity) return null;
  const normalizedRole =
    rawRole === '核心群像' || rawRole === '群像核心' ? '核心' : rawRole;
  return {
    roleText: normalizedRole,
    identity,
    tier: inferCharacterTagTier(normalizedRole) ?? inferCharacterTagTier(rawRole),
  };
}

export function normalizeCharacterTagMeta(
  input:
    | {
        readonly tier?: CharacterTagTier | null;
        readonly group?: string | null;
        readonly traits?: readonly string[] | null;
      }
    | null
    | undefined,
): CharacterTagMeta | null {
  if (!input) return null;
  const tier = isCharacterTagTier(input.tier) ? input.tier : null;
  const groupRaw = typeof input.group === 'string' ? capChars(input.group, CHARACTER_GROUP_MAX) : '';
  const group = groupRaw || null;
  const traits: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(input.traits)) {
    for (const raw of input.traits) {
      if (typeof raw !== 'string') continue;
      const item = capChars(raw, CHARACTER_TRAIT_MAX);
      if (!item || seen.has(item)) continue;
      seen.add(item);
      traits.push(item);
      if (traits.length >= CHARACTER_TRAITS_MAX_COUNT) break;
    }
  }
  if (tier === null && group === null && traits.length === 0) return null;
  return { tier, group, traits };
}

export function characterTagMetaFromMetadata(
  metadata: string | null | undefined,
): CharacterTagMeta | null {
  if (!metadata) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(metadata);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const rawTags = (parsed as Record<string, unknown>)['characterTags'];
  if (!rawTags || typeof rawTags !== 'object' || Array.isArray(rawTags)) return null;
  const obj = rawTags as Record<string, unknown>;
  return normalizeCharacterTagMeta({
    tier: isCharacterTagTier(obj['tier']) ? obj['tier'] : null,
    group: typeof obj['group'] === 'string' ? obj['group'] : null,
    traits: Array.isArray(obj['traits'])
      ? obj['traits'].filter((item): item is string => typeof item === 'string')
      : [],
  });
}

export function withCharacterTagMeta(
  metadata: string | null | undefined,
  tagMeta: CharacterTagMeta | null,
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
  const normalized = normalizeCharacterTagMeta(tagMeta);
  if (normalized) {
    base['characterTags'] = {
      tier: normalized.tier,
      group: normalized.group,
      traits: [...normalized.traits],
    };
  } else {
    delete base['characterTags'];
  }
  return JSON.stringify(base);
}

export function resolveCharacterTags(input: {
  readonly roleLabel?: string | null;
  readonly identity?: string | null;
  readonly tagMeta?: CharacterTagMeta | null;
}): ResolvedCharacterTags {
  const storedRole = typeof input.roleLabel === 'string' ? input.roleLabel.trim() || null : null;
  const identity = typeof input.identity === 'string' ? input.identity.trim() || null : null;
  const roleLabel = storedRole && storedRole === identity && Array.from(storedRole).length > CHARACTER_ROLE_RECOMMENDED_MAX
    ? null : storedRole;
  const normalizedMeta = normalizeCharacterTagMeta(input.tagMeta);
  const tier = normalizedMeta?.tier ?? inferCharacterTagTier(roleLabel);
  const tierLabel = tier ? CHARACTER_TAG_TIER_LABELS[tier] : null;
  const group = normalizedMeta?.group ?? null;
  const traits = normalizedMeta?.traits ?? [];
  const legacySplit = !identity ? splitLegacyRoleLabel(roleLabel) : null;
  return {
    tier,
    tierLabel,
    roleLabel,
    identity,
    group,
    traits,
    legacySplit,
  };
}

export function tierSortWeight(tier: CharacterTagTier | null): number {
  return tier ? TIER_SORT_WEIGHT[tier] : 4;
}

export function formatCharacterTagSummary(resolved: ResolvedCharacterTags): string {
  const parts: string[] = [];
  if (resolved.roleLabel) parts.push(resolved.roleLabel);
  if (resolved.identity) parts.push(resolved.identity);
  if (resolved.group) parts.push(`阵营：${resolved.group}`);
  if (resolved.traits.length > 0) parts.push(resolved.traits.join('、'));
  return parts.join(' · ');
}

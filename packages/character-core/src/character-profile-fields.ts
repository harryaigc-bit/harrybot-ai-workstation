/**
 * M14 C-1: the approved 角色库 基础资料 fields that live in `t_char_profile` (one typed row per
 * character state). The other eight approved fields keep using the columns they always had (name,
 * role label, age label and the state's core biography / personality / speech style / behaviour
 * habits / background story), see `APPROVED_PROFILE_FIELDS`.
 *
 * Patch semantics (same as the rest of the Character Engine): a key that is not sent keeps its
 * value; `null` or blank clears it. Unknown keys and over-long values are refused with a Chinese
 * message, never silently cut.
 */
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { CHARACTER_PROFILE_FIELDS } from '@hairuibo/shared-types';
import type { CharacterProfileFieldKey } from '@hairuibo/shared-types';

export interface ProfileFieldDefinition {
  readonly key: ProfileFieldKey;
  /** Column in `t_char_profile`. */
  readonly column: string;
  readonly label: string;
  readonly maxLength: number;
}

export const PROFILE_FIELD_KEYS: readonly ProfileFieldKey[] = CHARACTER_PROFILE_FIELDS.map(
  (field) => field.key,
);

export type ProfileFieldKey = CharacterProfileFieldKey;

/** A character state's extended fields; a field that is not set is absent. */
export type ProfileFields = Readonly<Partial<Record<ProfileFieldKey, string>>>;

/** A patch: a string sets, `null` clears, an absent key keeps. */
export type ProfileFieldsPatch = Readonly<Partial<Record<ProfileFieldKey, string | null>>>;

const snake = (key: string): string =>
  key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** `topWear` / `bottomWear` are stored as `top_wear` / `bottom_wear`; every other key is its own snake_case. */
export const PROFILE_FIELD_DEFINITIONS: readonly ProfileFieldDefinition[] =
  CHARACTER_PROFILE_FIELDS.map((field) => ({ ...field, column: snake(field.key) }));

const BY_KEY = new Map(PROFILE_FIELD_DEFINITIONS.map((definition) => [definition.key, definition]));

/** The approved 基础资料 fields that were already stored, and where (documentation for the binding matrix). */
export const APPROVED_PROFILE_FIELDS = {
  姓名: 'Character.name',
  标签: 'Character.roleLabel',
  年龄: 'CharacterState.ageLabel',
  简介: 'CharacterState.coreBiographyOverride',
  核心性格: 'CharacterState.corePersonalityOverride',
  说话方式: 'CharacterState.baseSpeechStyleOverride',
  动作习惯: 'CharacterState.baseBehaviorHabitsOverride',
  背景故事: 'CharacterState.backgroundStoryOverride',
} as const;

export function isProfileFieldKey(value: string): value is ProfileFieldKey {
  return BY_KEY.has(value as ProfileFieldKey);
}

function invalid(message: string, key?: string): HairuiboError {
  return new HairuiboError(
    CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID,
    `角色资料不符合要求：${message}`,
    key ? { field: key.slice(0, 40) } : undefined,
  );
}

/**
 * Validates a patch and returns it normalised: values trimmed, blank values become `null`.
 * Throws for an unknown key, a non-string value or a value over the field's limit.
 */
export function normalizeProfilePatch(patch: unknown): ProfileFieldsPatch {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw invalid('扩展资料必须是对象');
  }
  const result: Partial<Record<ProfileFieldKey, string | null>> = {};
  for (const [key, value] of Object.entries(patch)) {
    const definition = isProfileFieldKey(key) ? BY_KEY.get(key) : undefined;
    if (!definition) throw invalid('包含不支持的字段', key);
    if (value === null || value === undefined) {
      result[definition.key] = null;
      continue;
    }
    if (typeof value !== 'string') throw invalid(`「${definition.label}」必须是文字`, key);
    const trimmed = value.trim();
    if (Array.from(trimmed).length > definition.maxLength) {
      throw invalid(`「${definition.label}」最多 ${definition.maxLength} 个字符`, key);
    }
    result[definition.key] = trimmed === '' ? null : trimmed;
  }
  return result;
}

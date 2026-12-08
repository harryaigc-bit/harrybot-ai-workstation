import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { CHARACTER_PROFILE_FIELDS } from '@hairuibo/shared-types';
import type { CharacterProfileFieldKey } from '@hairuibo/shared-types';
export interface ProfileFieldDefinition {
  readonly key: ProfileFieldKey;
  readonly column: string;
  readonly label: string;
  readonly maxLength: number;
}
export const PROFILE_FIELD_KEYS: readonly ProfileFieldKey[] = CHARACTER_PROFILE_FIELDS.map(
  (field) => field.key,
);
export type ProfileFieldKey = CharacterProfileFieldKey;
export type ProfileFields = Readonly<Partial<Record<ProfileFieldKey, string>>>;
export type ProfileFieldsPatch = Readonly<Partial<Record<ProfileFieldKey, string | null>>>;
const snake = (key: string): string =>
  key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
export const PROFILE_FIELD_DEFINITIONS: readonly ProfileFieldDefinition[] =
  CHARACTER_PROFILE_FIELDS.map((field) => ({ ...field, column: snake(field.key) }));
const BY_KEY = new Map(PROFILE_FIELD_DEFINITIONS.map((definition) => [definition.key, definition]));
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

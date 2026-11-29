/**
 * The 基础资料 of the frozen 角色库 design: seven sections, 33 fields. Every field is bound to the
 * place that really stores it — the Character itself (姓名, 标签), a CharacterState column (年龄,
 * 简介, 核心性格, 说话方式, 动作习惯, 背景故事) or the M14 C-1 extended profile (the other 25).
 * Nothing is left out and nothing is stored twice.
 */
import { CHARACTER_PROFILE_FIELDS } from '@hairuibo/shared-types';
import type { CharacterProfileFieldKey, CharacterState } from '@hairuibo/shared-types';

export type StateFieldKey =
  | 'ageLabel'
  | 'coreBiographyOverride'
  | 'corePersonalityOverride'
  | 'baseSpeechStyleOverride'
  | 'baseBehaviorHabitsOverride'
  | 'backgroundStoryOverride';

export type FieldStore =
  | { readonly kind: 'name' }
  | { readonly kind: 'label' }
  | { readonly kind: 'state'; readonly key: StateFieldKey }
  | { readonly kind: 'profile'; readonly key: CharacterProfileFieldKey };

export interface FieldDef {
  readonly id: string;
  readonly label: string;
  readonly store: FieldStore;
  readonly maxLength: number;
  readonly multiline: boolean;
}

export type SectionId = 'base' | 'look' | 'cloth' | 'pers' | 'lang' | 'act' | 'story';

export interface SectionDef {
  readonly id: SectionId;
  readonly title: string;
  readonly fields: readonly FieldDef[];
}

/** Longest value of a CharacterState text column and of the name / label (the UI refuses more). */
export const STATE_TEXT_MAX = 4000;
export const NAME_MAX = 100;
export const LABEL_MAX = 50;
export const AGE_MAX = 50;

function profileField(key: CharacterProfileFieldKey): FieldDef {
  const definition = CHARACTER_PROFILE_FIELDS.find((item) => item.key === key);
  if (!definition) throw new Error(`unknown profile field ${key}`);
  return {
    id: key,
    label: definition.label,
    store: { kind: 'profile', key },
    maxLength: definition.maxLength,
    multiline: definition.maxLength > 200,
  };
}

function stateField(id: string, label: string, key: StateFieldKey, maxLength: number): FieldDef {
  return {
    id,
    label,
    store: { kind: 'state', key },
    maxLength,
    multiline: maxLength > 200,
  };
}

export const SECTIONS: readonly SectionDef[] = [
  {
    id: 'base',
    title: '基础资料',
    fields: [
      { id: 'name', label: '姓名', store: { kind: 'name' }, maxLength: NAME_MAX, multiline: false },
      profileField('gender'),
      stateField('age', '年龄', 'ageLabel', AGE_MAX),
      profileField('identity'),
      {
        id: 'label',
        label: '标签',
        store: { kind: 'label' },
        maxLength: LABEL_MAX,
        multiline: false,
      },
      stateField('brief', '简介', 'coreBiographyOverride', STATE_TEXT_MAX),
    ],
  },
  {
    id: 'look',
    title: '外貌',
    fields: [
      profileField('height'),
      profileField('bodyType'),
      profileField('skinTone'),
      profileField('hairStyle'),
      profileField('hairColor'),
      profileField('face'),
      profileField('features'),
      profileField('bodyTraits'),
    ],
  },
  {
    id: 'cloth',
    title: '服装',
    fields: [
      profileField('topWear'),
      profileField('bottomWear'),
      profileField('shoes'),
      profileField('accessories'),
      profileField('props'),
    ],
  },
  {
    id: 'pers',
    title: '性格',
    fields: [
      stateField('personality', '核心性格', 'corePersonalityOverride', STATE_TEXT_MAX),
      profileField('strengths'),
      profileField('weaknesses'),
      profileField('fears'),
      profileField('desires'),
      profileField('motives'),
    ],
  },
  {
    id: 'lang',
    title: '语言',
    fields: [
      stateField('speech', '说话方式', 'baseSpeechStyleOverride', STATE_TEXT_MAX),
      profileField('speechPace'),
      profileField('catchphrase'),
      profileField('voiceTimbre'),
    ],
  },
  {
    id: 'act',
    title: '行为',
    fields: [
      stateField('habits', '动作习惯', 'baseBehaviorHabitsOverride', STATE_TEXT_MAX),
      profileField('emotionActions'),
      profileField('signatureActions'),
    ],
  },
  {
    id: 'story',
    title: '故事',
    fields: [stateField('background', '背景故事', 'backgroundStoryOverride', STATE_TEXT_MAX)],
  },
];

export const ALL_FIELDS: readonly FieldDef[] = SECTIONS.flatMap((section) => section.fields);

/** The text a field currently shows, taken from the character and its default state. */
export function readField(
  field: FieldDef,
  character: { readonly name: string; readonly roleLabel: string | null },
  state: CharacterState,
): string {
  switch (field.store.kind) {
    case 'name':
      return character.name;
    case 'label':
      return character.roleLabel ?? '';
    case 'state':
      return state[field.store.key] ?? '';
    case 'profile':
      return state.profileFields?.[field.store.key] ?? '';
  }
}

/** A problem with a value, in Chinese, or null when it is acceptable. */
export function validateField(field: FieldDef, value: string): string | null {
  if (field.store.kind === 'name' && value.trim() === '') return '角色姓名不能为空。';
  if ([...value].length > field.maxLength) {
    return `「${field.label}」最多 ${field.maxLength} 个字符。`;
  }
  return null;
}

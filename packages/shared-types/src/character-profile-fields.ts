/**
 * The approved 角色库 基础资料 fields stored beside the CharacterState (one typed row per state).
 * Shared so the Character Engine, the IPC layer and the 角色库 page agree on keys, labels and limits.
 */
export const CHARACTER_PROFILE_FIELDS = [
  { key: 'gender', label: '性别', maxLength: 100 },
  { key: 'identity', label: '身份', maxLength: 200 },
  { key: 'height', label: '身高', maxLength: 100 },
  { key: 'bodyType', label: '体型', maxLength: 100 },
  { key: 'skinTone', label: '肤色', maxLength: 100 },
  { key: 'hairStyle', label: '发型', maxLength: 200 },
  { key: 'hairColor', label: '发色', maxLength: 100 },
  { key: 'face', label: '面部', maxLength: 500 },
  { key: 'features', label: '五官', maxLength: 500 },
  { key: 'bodyTraits', label: '身体特征', maxLength: 500 },
  { key: 'topWear', label: '上衣', maxLength: 500 },
  { key: 'bottomWear', label: '裤 / 裙', maxLength: 500 },
  { key: 'shoes', label: '鞋', maxLength: 500 },
  { key: 'accessories', label: '饰品', maxLength: 500 },
  { key: 'props', label: '道具', maxLength: 500 },
  { key: 'strengths', label: '优点', maxLength: 500 },
  { key: 'weaknesses', label: '缺点', maxLength: 500 },
  { key: 'fears', label: '恐惧', maxLength: 500 },
  { key: 'desires', label: '欲望', maxLength: 500 },
  { key: 'motives', label: '动机', maxLength: 500 },
  { key: 'speechPace', label: '语速', maxLength: 100 },
  { key: 'catchphrase', label: '口头禅', maxLength: 200 },
  { key: 'voiceTimbre', label: '音色', maxLength: 200 },
  { key: 'emotionActions', label: '情绪动作', maxLength: 500 },
  { key: 'signatureActions', label: '标志性动作', maxLength: 500 },
] as const;

/** Key of an extended profile field. */
export type CharacterProfileFieldKey = (typeof CHARACTER_PROFILE_FIELDS)[number]['key'];

export const CHARACTER_LOOK_PROFILE_KEYS = [
  'height', 'bodyType', 'skinTone', 'hairStyle', 'hairColor', 'face', 'features', 'bodyTraits',
  'topWear', 'bottomWear', 'shoes', 'accessories', 'props',
] as const satisfies readonly CharacterProfileFieldKey[];

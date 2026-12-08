import { CharacterService, normalizeProfilePatch } from '@hairuibo/character-core';
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { CHARACTER_PROFILE_FIELDS } from '@hairuibo/shared-types';
import { clipProfileFieldText } from '../exchange/character-profile-normalize';
import { AgentError } from './contracts';
import type { agentProject } from './desktop-services';
const aliases = new Map([
  ['body', 'profileFields.bodyType'],
  ['hairstyle', 'profileFields.hairStyle'],
  ['carriedItems', 'profileFields.props'],
  ['appearanceNotes', 'metadata 中的 appearanceNotes'],
]);
const supported = new Set<string>(CHARACTER_PROFILE_FIELDS.map(({ key }) => key));
const fieldMaxMap = new Map<string, number>(
  CHARACTER_PROFILE_FIELDS.map(({ key, maxLength }) => [key, maxLength]),
);
const autoProfileSynonyms = new Map<string, string>([
  ['facialFeatures', 'features'],
  ['complexion', 'skinTone'],
  ['physique', 'bodyType'],
  ['flaws', 'weaknesses'],
  ['motivation', 'motives'],
]);
const topLevelExtraSynonyms = new Map<string, string>([
  ...autoProfileSynonyms,
  ['body', 'bodyType'],
  ['hairstyle', 'hairStyle'],
  ['carriedItems', 'props'],
]);
const stateHoistMap = new Map<string, string>([
  ['personality', 'corePersonalityOverride'],
  ['corePersonality', 'corePersonalityOverride'],
  ['corePersonalityOverride', 'corePersonalityOverride'],
  ['age', 'ageLabel'],
  ['ageLabel', 'ageLabel'],
  ['biography', 'coreBiographyOverride'],
  ['coreBiographyOverride', 'coreBiographyOverride'],
  ['background', 'backgroundStoryOverride'],
  ['backgroundStoryOverride', 'backgroundStoryOverride'],
  ['speechStyle', 'baseSpeechStyleOverride'],
  ['baseSpeechStyleOverride', 'baseSpeechStyleOverride'],
  ['behaviorHabits', 'baseBehaviorHabitsOverride'],
  ['baseBehaviorHabitsOverride', 'baseBehaviorHabitsOverride'],
]);
function isPlainObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isNonEmpty(value: unknown): boolean {
  return typeof value === 'string' ? value.trim().length > 0 : value !== undefined && value !== null;
}
export function normalizeCreativeCharacterProfileParameters(
  action: string,
  parameters: Record<string, unknown>,
): void {
  if (!isCharacterProfileAction(action)) return;
  const profile: Record<string, unknown> = isPlainObj(parameters['profileFields'])
    ? { ...parameters['profileFields'] }
    : {};
  let touchedProfile = isPlainObj(parameters['profileFields']);
  const putProfile = (key: string, value: unknown): void => {
    if (!supported.has(key) || value === undefined || value === null) return;
    if (!isNonEmpty(profile[key]) && isNonEmpty(value)) {
      profile[key] = value;
      touchedProfile = true;
    } else if (!(key in profile)) {
      profile[key] = value;
      touchedProfile = true;
    }
  };
  const putTop = (key: string, value: unknown): void => {
    if (!isNonEmpty(parameters[key]) && isNonEmpty(value)) {
      parameters[key] = value;
    }
  };

  for (const pKey of ['personality', 'corePersonalityOverride'] as const) {
    if (isPlainObj(parameters[pKey])) {
      const pObj = parameters[pKey];
      const coreText = pObj['core'] ?? pObj['corePersonality'] ?? pObj['corePersonalityOverride'];
      if (typeof coreText === 'string' && coreText.trim()) {
        parameters['corePersonalityOverride'] = coreText;
      } else if (pKey === 'corePersonalityOverride') {
        delete parameters['corePersonalityOverride'];
      }
      if (pKey === 'personality') delete parameters['personality'];
      for (const [k, v] of Object.entries(pObj)) {
        if (k === 'core' || k === 'corePersonality' || k === 'corePersonalityOverride') continue;
        const target = topLevelExtraSynonyms.get(k) ?? (supported.has(k) ? k : undefined);
        if (target) putProfile(target, v);
      }
    }
  }

  for (const containerKey of ['appearance', 'clothing', 'personalityDetail'] as const) {
    if (containerKey in parameters) {
      const container = parameters[containerKey];
      if (isPlainObj(container)) {
        for (const [k, v] of Object.entries(container)) {
          if (k === 'core' || k === 'corePersonality' || k === 'corePersonalityOverride') {
            putTop('corePersonalityOverride', v);
            continue;
          }
          const target = topLevelExtraSynonyms.get(k) ?? (supported.has(k) ? k : undefined);
          if (target) putProfile(target, v);
        }
      }
      delete parameters[containerKey];
    }
  }

  for (const [k, v] of Object.entries(parameters)) {
    const target = topLevelExtraSynonyms.get(k) ?? (supported.has(k) ? k : undefined);
    if (target) {
      putProfile(target, v);
      delete parameters[k];
    }
  }

  if (touchedProfile) {
    for (const [k, v] of Object.entries({ ...profile })) {
      const hoistKey = stateHoistMap.get(k);
      if (hoistKey) {
        putTop(hoistKey, v);
        delete profile[k];
        continue;
      }
      const mapped = autoProfileSynonyms.get(k);
      if (mapped) {
        putProfile(mapped, v);
        delete profile[k];
      }
    }
    for (const [k, v] of Object.entries(profile)) {
      const maxLen = fieldMaxMap.get(k);
      if (maxLen !== undefined && typeof v === 'string') {
        profile[k] = clipProfileFieldText(v, maxLen);
      }
    }
    parameters['profileFields'] = profile;
  }
}
export const creativeProfileFieldsSchema = {
  type: 'object',
  additionalProperties: false,
  description: '只提交需修改的字段（外貌8项独立原子拆分：height 与 bodyType 分离、hairColor 与 hairStyle 分离、face 写脸型骨相气质、features 写眉眼鼻唇耳；性格5子项 strengths/weaknesses/fears/desires/motives，顶层 corePersonalityOverride 写核心性格）。省略字段保留原值，传 null 清除。',
  properties: Object.fromEntries(CHARACTER_PROFILE_FIELDS.map(({ key, label, maxLength }) => [
    key, { description: label, anyOf: [{ type: 'string', maxLength }, { type: 'null' }] },
  ])),
};
export function isCharacterProfileAction(action: string): boolean {
  return action === 'createCharacterState' || action === 'updateCharacterState';
}
export function validateCreativeCharacterProfile(
  action: string, parameters: Record<string, unknown>, project: ReturnType<typeof agentProject>,
): void {
  if (!isCharacterProfileAction(action)) return;
  normalizeCreativeCharacterProfileParameters(action, parameters);
  if (parameters['profileFields'] === undefined) return;
  try {
    normalizeProfilePatch(parameters['profileFields']);
  } catch (error) {
    if (!(error instanceof HairuiboError) || error.code !== CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID) throw error;
    const service = new CharacterService(project.db);
    const stateId = parameters['stateId'];
    const characterId = action === 'createCharacterState' ? parameters['characterId'] :
      typeof stateId === 'string' ? service.getState(project.projectId, stateId).characterId : undefined;
    const name = typeof characterId === 'string' ? service.getCharacter(project.projectId, characterId).name : undefined;
    const subject = name ? '角色「' + name.replace(/\s+/gu, ' ').slice(0, 100) + '」' : '本次角色资料';
    const field = error.context?.['field'];
    const key = typeof field === 'string' ? field.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 80) : '';
    const path = key ? 'profileFields.' + key : 'profileFields';
    const issue = key && !supported.has(key)
      ? '不支持字段「' + path + '」。' +
        (aliases.has(key) ? '请改用 ' + aliases.get(key) + '。' : '请按 ' + action + ' 的字段清单填写。')
      : '的「' + path + '」无效。' + error.message.replace(/^角色资料不符合要求：/u, '');
    throw new AgentError(error.code, subject + issue);
  }
}

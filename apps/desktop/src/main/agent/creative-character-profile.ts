import { CharacterService, normalizeProfilePatch } from '@hairuibo/character-core';
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { CHARACTER_PROFILE_FIELDS } from '@hairuibo/shared-types';
import { AgentError } from './contracts';
import type { agentProject } from './desktop-services';

const aliases = new Map([
  ['body', 'profileFields.bodyType'],
  ['hairstyle', 'profileFields.hairStyle'],
  ['carriedItems', 'profileFields.props'],
  ['appearanceNotes', 'metadata 中的 appearanceNotes'],
]);

const supported = new Set<string>(CHARACTER_PROFILE_FIELDS.map(({ key }) => key));

export const creativeProfileFieldsSchema = {
  type: 'object',
  additionalProperties: false,
  description: '只提交需修改的字段。省略字段会保留原值，传 null 清除。年龄及独立文字资料按此操作公布的顶层字段提交。',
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
  if (!isCharacterProfileAction(action) || parameters['profileFields'] === undefined) return;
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

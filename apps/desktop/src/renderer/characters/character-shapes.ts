/**
 * Reads the 角色库 answers of the Character Engine. A few sealed handlers answer in shapes that differ
 * from their declared types (a list nested under `characters`, the effective profile unwrapped …), so
 * every answer is read through a guard that accepts the declared and the observed shape and refuses
 * anything else with a Chinese message.
 */
import type {
  Character,
  CharacterCollection,
  CharacterDeleteGuardResult,
  CharacterState,
  CharacterTimelineEvent,
} from '@hairuibo/shared-types';
import {
  entityFrom,
  guardOf,
  isRecord,
  isString,
  itemsFrom,
} from '../writing-desk/legacy-story-shapes';

const isCollection = guardOf<CharacterCollection>('id', 'name');
const isCharacter = guardOf<Character>('id', 'name', 'collectionId', 'defaultStateId');
const isState = guardOf<CharacterState>('id', 'characterId');
const isEvent = guardOf<CharacterTimelineEvent>('id', 'title');

export interface CharacterReference {
  readonly referenceId: string;
  readonly assetId: string;
  readonly role: string;
}
const isReference = guardOf<CharacterReference>('referenceId', 'assetId', 'role');

export interface ExpressionBinding {
  readonly id: string;
  readonly characterId: string;
  readonly expressionId: string;
  readonly referenceRole: string;
  readonly isDefault: number;
  readonly syncState: string;
  readonly notes: string | null;
}
const isBinding = guardOf<ExpressionBinding>('id', 'characterId', 'expressionId', 'syncState');

export const collectionsFrom = (response: unknown): readonly CharacterCollection[] =>
  itemsFrom(response, 'collections', isCollection, '合集');
export const collectionFrom = (response: unknown): CharacterCollection =>
  entityFrom(response, 'collection', isCollection, '合集');
export const charactersFrom = (response: unknown): readonly Character[] =>
  itemsFrom(response, 'characters', isCharacter, '角色');
export const characterFrom = (response: unknown): Character =>
  entityFrom(response, 'character', isCharacter, '角色');
export const statesFrom = (response: unknown): readonly CharacterState[] =>
  itemsFrom(response, 'states', isState, '角色状态');
export const stateFrom = (response: unknown): CharacterState =>
  entityFrom(response, 'state', isState, '角色状态');
export const eventsFrom = (response: unknown): readonly CharacterTimelineEvent[] =>
  itemsFrom(response, 'events', isEvent, '角色时间线');
export const referencesFrom = (response: unknown): readonly CharacterReference[] =>
  itemsFrom(response, 'references', isReference, '角色资产');

export const isNanoRefinedAssetName = (name: string | null | undefined): boolean =>
  typeof name === 'string' && name.includes('(Nano精修)');

export function bindingsFrom(response: unknown): readonly ExpressionBinding[] {
  const list: unknown = Array.isArray(response) ? response : undefined;
  if (!Array.isArray(list)) throw new Error('无法读取表情联动列表，请重试。');
  const items: ExpressionBinding[] = [];
  for (const item of list as unknown[]) {
    if (!isBinding(item)) throw new Error('无法读取表情联动列表，请重试。');
    items.push(item);
  }
  return items;
}

export function createdFrom(response: unknown): {
  readonly character: Character;
  readonly defaultState: CharacterState;
} {
  if (!isRecord(response)) throw new Error('无法读取新建的角色，请重试。');
  return {
    character: characterFrom({ character: response['character'] }),
    defaultState: stateFrom({ state: response['defaultState'] }),
  };
}

export function copiedFrom(response: unknown): Character {
  if (!isRecord(response)) throw new Error('无法读取复制的角色，请重试。');
  return characterFrom({ character: response['character'] });
}

export function deleteGuardFrom(response: unknown): CharacterDeleteGuardResult {
  const candidate = isRecord(response) && 'result' in response ? response['result'] : response;
  if (
    isRecord(candidate) &&
    typeof candidate['canDelete'] === 'boolean' &&
    Array.isArray(candidate['references'])
  ) {
    return {
      canDelete: candidate['canDelete'],
      references: (candidate['references'] as unknown[]).flatMap((reference) =>
        isRecord(reference) && isString(reference['description'])
          ? [
              {
                sourceType: isString(reference['sourceType']) ? reference['sourceType'] : '',
                sourceId: isString(reference['sourceId']) ? reference['sourceId'] : '',
                description: reference['description'],
              },
            ]
          : [],
      ),
    };
  }
  throw new Error('无法读取删除保护结果，请重试。');
}

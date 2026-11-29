/**
 * The sealed M08 story handlers answer in shapes that differ from their declared contract types
 * (found by the Electron runtime test): a single entity is wrapped (`{ act }`, `{ scene }`, …) and a
 * list is `{ records, total }` (character listing nests it under `characters`). The sealed channels
 * are not changed; the renderer reads both shapes through these guards and refuses anything else.
 */
import type {
  Character,
  SceneCharacterReference,
  Story,
  StoryAct,
  StoryBeat,
  StoryScene,
  StorySequence,
} from '@hairuibo/shared-types';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const isString = (value: unknown): value is string => typeof value === 'string';

export function guardOf<T>(...keys: readonly string[]): (value: unknown) => value is T {
  return (value): value is T => isRecord(value) && keys.every((key) => isString(value[key]));
}

const isStory = guardOf<Story>('id', 'title');
const isAct = guardOf<StoryAct>('id', 'storyId');
const isSequence = guardOf<StorySequence>('id', 'actId');
const isScene = guardOf<StoryScene>('id', 'sequenceId');
const isBeat = guardOf<StoryBeat>('id', 'sceneId');
const isReference = guardOf<SceneCharacterReference>('id', 'sceneId', 'characterId');
const isCharacter = guardOf<Character>('id', 'name');

export function entityFrom<T>(
  response: unknown,
  key: string,
  guard: (value: unknown) => value is T,
  what: string,
): T {
  const candidate = isRecord(response) && key in response ? response[key] : response;
  if (guard(candidate)) return candidate;
  throw new Error(`无法读取${what}数据，请重试。`);
}

export function itemsFrom<T>(
  response: unknown,
  key: string,
  guard: (value: unknown) => value is T,
  what: string,
): readonly T[] {
  const nested = isRecord(response) ? response[key] : undefined;
  const list =
    isRecord(response) && Array.isArray(response['records'])
      ? response['records']
      : Array.isArray(nested)
        ? nested
        : isRecord(nested) && Array.isArray(nested['records'])
          ? nested['records']
          : null;
  if (list === null) throw new Error(`无法读取${what}列表，请重试。`);
  const items: T[] = [];
  for (const item of list) {
    if (!guard(item)) throw new Error(`无法读取${what}列表，请重试。`);
    items.push(item);
  }
  return items;
}

export const storyFromResponse = (response: unknown): Story =>
  entityFrom(response, 'story', isStory, '故事');
export const actFromResponse = (response: unknown): StoryAct =>
  entityFrom(response, 'act', isAct, '幕');
export const sequenceFromResponse = (response: unknown): StorySequence =>
  entityFrom(response, 'sequence', isSequence, '序列');
export const sceneFromResponse = (response: unknown): StoryScene =>
  entityFrom(response, 'scene', isScene, '场景');

export const actsFromResponse = (response: unknown): readonly StoryAct[] =>
  itemsFrom(response, 'acts', isAct, '幕');
export const sequencesFromResponse = (response: unknown): readonly StorySequence[] =>
  itemsFrom(response, 'sequences', isSequence, '序列');
export const scenesFromResponse = (response: unknown): readonly StoryScene[] =>
  itemsFrom(response, 'scenes', isScene, '场景');
export const beatsFromResponse = (response: unknown): readonly StoryBeat[] =>
  itemsFrom(response, 'beats', isBeat, 'Beat');
export const referencesFromResponse = (response: unknown): readonly SceneCharacterReference[] =>
  itemsFrom(response, 'references', isReference, '出场角色');
export const charactersFromResponse = (response: unknown): readonly Character[] =>
  itemsFrom(response, 'characters', isCharacter, '角色');

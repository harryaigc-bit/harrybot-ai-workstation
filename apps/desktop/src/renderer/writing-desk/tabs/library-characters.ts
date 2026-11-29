/**
 * The project's 角色库 characters as the Writing Desk pickers need them (id + name). 电影台 and 短剧台
 * are independent: a work with a category only offers the characters of its own platform; a work
 * that has not chosen a category yet offers all of them.
 */
import { charactersFromResponse } from '../legacy-story-shapes';
import { collectionsFrom } from '../../characters/character-shapes';

export interface LibraryCharacter {
  readonly id: string;
  readonly name: string;
}

export async function loadLibraryCharacters(
  projectId: string,
  platform: 'MOVIE' | 'SHORT_DRAMA' | null = null,
): Promise<readonly LibraryCharacter[]> {
  const api = window.hairuiboAPI;
  const [response, collections] = await Promise.all([
    api.listCharactersByProject({ projectId }),
    platform === null ? Promise.resolve(null) : api.listCharacterCollections({ projectId }),
  ]);
  const platformOf =
    collections === null
      ? null
      : new Map(collectionsFrom(collections).map((item) => [item.id, item.platform]));
  return charactersFromResponse(response)
    .filter(
      (character) => platformOf === null || platformOf.get(character.collectionId) === platform,
    )
    .map((character) => ({ id: character.id, name: character.name }));
}

/** Reads the work's outline and cast. Screenplay completion is not an outline field. */
import type { StoryScene, StorySequence } from '@hairuibo/shared-types';
import {
  actsFromResponse,
  charactersFromResponse,
  referencesFromResponse,
  scenesFromResponse,
  sequencesFromResponse,
} from '../legacy-story-shapes';
import type { Outline, OutlineScene, OutlineUnit, SceneCastEntry } from './outline-model';

const bySortOrder = <T extends { readonly sortOrder: number }>(items: readonly T[]): T[] =>
  [...items].sort((left, right) => left.sortOrder - right.sortOrder);

export async function loadOutline(projectId: string, storyId: string): Promise<Outline> {
  const api = window.hairuiboAPI;
  const [acts, references, characters] = await Promise.all([
    api.listActs({ projectId, storyId }),
    api.listSceneCharacterRefs({ projectId }),
    api.listCharactersByProject({ projectId }),
  ]);

  const nameOf = new Map(
    charactersFromResponse(characters).map((character) => [character.id, character.name]),
  );
  const castOf = new Map<string, SceneCastEntry[]>();
  for (const reference of referencesFromResponse(references)) {
    const list = castOf.get(reference.sceneId) ?? [];
    list.push({
      refId: reference.id,
      characterId: reference.characterId,
      name: nameOf.get(reference.characterId) ?? '未知角色',
    });
    castOf.set(reference.sceneId, list);
  }

  const units: OutlineUnit[] = await Promise.all(
    bySortOrder(actsFromResponse(acts)).map(async (act): Promise<OutlineUnit> => {
      const sequences: StorySequence[] = bySortOrder(
        sequencesFromResponse(await api.listSequences({ projectId, actId: act.id })),
      );
      const perSequence = await Promise.all(
        sequences.map(async (sequence) => ({
          sequence,
          scenes: bySortOrder<StoryScene>(
            scenesFromResponse(await api.listScenes({ projectId, sequenceId: sequence.id })),
          ),
        })),
      );
      const scenes: OutlineScene[] = perSequence.flatMap(({ sequence, scenes: inSequence }) =>
        inSequence.map((scene): OutlineScene => {
          return {
            scene,
            sequence,
            cast: castOf.get(scene.id) ?? [],
          };
        }),
      );
      return { act, sequences, scenes };
    }),
  );
  return { units };
}

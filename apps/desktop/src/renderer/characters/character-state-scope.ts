import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { characterFrom, stateFrom } from './character-shapes';

/** Resolve a concrete work before submitting a state mutation, including legacy callers. */
export async function characterStateScope(
  projectId: string, target: { characterId?: string; stateId?: string },
): Promise<string> {
  if (projectId === GENERAL_LIBRARY_PROJECT_ID) return GENERAL_LIBRARY_PROJECT_ID;
  const api = window.hairuiboAPI;
  const characterId = target.characterId ?? stateFrom(await api.getCharacterState({
    projectId, stateId: target.stateId!,
  })).characterId;
  const character = characterFrom(await api.getCharacter({ projectId, characterId }));
  const { records } = await api.listWorks({ projectId });
  const storyId = records.find((work) => work.collectionId === character.collectionId)?.storyId;
  if (!storyId) throw new Error('请先将角色集绑定到作品，再修改角色状态。');
  return storyId;
}

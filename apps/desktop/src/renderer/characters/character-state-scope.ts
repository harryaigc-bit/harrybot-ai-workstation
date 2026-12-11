import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { characterFrom, stateFrom } from './character-shapes';

/** Resolve a concrete work before submitting a state mutation, including legacy callers. */
export async function characterStateScope(
  projectId: string,
  target: string | { characterId?: string; stateId?: string; collectionId?: string },
): Promise<string> {
  if (projectId === GENERAL_LIBRARY_PROJECT_ID) return GENERAL_LIBRARY_PROJECT_ID;
  const api = window.hairuiboAPI;
  const targetObj = typeof target === 'string' ? { collectionId: target } : target;
  const collectionId =
    targetObj.collectionId ??
    characterFrom(
      await api.getCharacter({
        projectId,
        characterId:
          targetObj.characterId ??
          stateFrom(
            await api.getCharacterState({
              projectId,
              stateId: targetObj.stateId!,
            }),
          ).characterId,
      }),
    ).collectionId;
  const { records } = await api.listWorks({ projectId });
  const storyId = records.find((work) => work.collectionId === collectionId)?.storyId;
  if (!storyId) throw new Error('请先将角色集绑定到作品，再修改角色状态。');
  return storyId;
}

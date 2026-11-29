import {
  promptScriptScenes,
  matchCharacterNames,
  validatePromptFactSelection,
} from '@hairuibo/prompt-domain';
import type { PromptInput, PromptFactSelection } from '@hairuibo/prompt-domain';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { characterLookScenes } from '@hairuibo/shared-types';
import type { M08PromptFactReaders } from './fact-contract';
/** Main resolves the current authored cast before canonical facts enter the Director. */
export function resolveScriptCharacterSelection(
  projectId: string,
  input: PromptInput,
  selection: PromptFactSelection,
  readers: M08PromptFactReaders,
): PromptFactSelection {
  if (
    input.kind !== 'SCRIPT' ||
    !input.sceneHeadingBlockId ||
    !selection.scriptId ||
    !readers.characterCandidates
  )
    return selection;
  validatePromptFactSelection(projectId, selection);
  const document = readers.script(selection.scriptId, projectId),
    scene = promptScriptScenes(document.blocks).find(
      (item) => item.headingBlockId === input.sceneHeadingBlockId,
    );
  if (!scene) return selection;
  const sceneId = scene.sceneId ?? selection.sceneId;
  const explicit = sceneId ? (readers.sceneCharacterIds?.(projectId, sceneId) ?? []) : [];
  const candidates = readers.characterCandidates(projectId);
  const matched = matchCharacterNames(scene.text.slice(scene.headingTextLength), candidates, [
    ...explicit,
    ...selection.characters.map((item) => item.characterId),
  ]);
  if (matched.ambiguous.length)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
      `剧本中的“${matched.ambiguous.join('、')}”对应多个角色，请先选择明确的角色。`,
    );
  const ids = [...new Set([...matched.characters.map((item) => item.id), ...explicit])];
  return {
    ...selection,
    characters: ids.map((characterId) => {
      if (!readers.characterStates)
        return (
          selection.characters.find((item) => item.characterId === characterId) ?? { characterId }
        );
      const matches = readers
        .characterStates(projectId, characterId)
        .filter((state) =>
          characterLookScenes(state.metadata).some(
            (item) =>
              item.scriptId === selection.scriptId &&
              item.headingBlockId === input.sceneHeadingBlockId,
          ),
        );
      if (matches.length > 1)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
          '该场角色存在多个形象状态，请先在角色时间线明确适用场次。',
        );
      return {
        characterId,
        stateId: matches[0]?.id ?? readers.character(projectId, characterId).state.id,
      };
    }),
  };
}

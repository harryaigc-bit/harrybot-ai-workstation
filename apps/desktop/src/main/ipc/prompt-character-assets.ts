import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import type { M08PromptFactReaders } from '@hairuibo/prompt-engine';
import {
  characterLookScenes,
  collectCharacterBehaviors,
  matchCharacterBehaviorsInText,
  resolveEffectiveBehaviorsForState,
  type CharacterBehaviorSceneAnchor,
  type CharacterBehaviorScriptSceneSummary,
} from '@hairuibo/shared-types';
const MARKER = '角色状态参考：';
/** Rebuild automatic references on every scene/state change; keep explicit user materials. */
export function withCharacterReferenceAssets(
  projectId: string,
  draft: PromptWorkspaceDraft,
  readers: Pick<M08PromptFactReaders, 'character' | 'characterReferences'> &
    Partial<Pick<M08PromptFactReaders, 'characterStates' | 'characterTimelineEvents' | 'characterVoiceSeed'>>,
  searchText = '',
  sceneContext?: {
    readonly activeScene?: CharacterBehaviorSceneAnchor;
    readonly scriptScenes?: readonly CharacterBehaviorScriptSceneSummary[];
  },
): PromptWorkspaceDraft {
  const isScript = draft.input.kind === 'SCRIPT';
  const old = draft.assetSelections.filter((item) => item.role.purpose?.startsWith(MARKER)),
    oldIds = new Set(old.map((item) => item.id)),
    // 剧本转提示词模式完全不使用左侧手动上传/选择的参考素材，改为按分段自动匹配人物三视图、场景与道具
    selections = isScript
      ? []
      : structuredClone(draft.assetSelections.filter((item) => !old.includes(item))),
    manualIds = new Set(selections.map((item) => item.id)),
    placements = isScript
      ? []
      : draft.materialPlacements.filter(
          (item) => !oldIds.has(item.materialId) || manualIds.has(item.materialId),
        ),
    assets = isScript
      ? []
      : draft.selection.assets.filter((id) => !oldIds.has(id) || manualIds.has(id));
  const attachRefs = (characterId: string, stateId: string, note: string): void => {
    for (const ref of readers.characterReferences?.(projectId, characterId, stateId) ?? []) {
      if (!assets.includes(ref.assetId)) assets.push(ref.assetId);
      const existing = selections.find(
        (item) => item.owner === 'asset' && item.id === ref.assetId,
      );
      if (existing)
        existing.subjectBindings = [
          ...new Set([...(existing.subjectBindings ?? []), characterId]),
        ];
      else
        selections.push({
          owner: 'asset',
          id: ref.assetId,
          type: 'image',
          role: {
            role: 'character-reference',
            purpose: `${MARKER}${stateId}；${ref.purpose === 'identity' ? '固定面部身份' : note}`,
          },
          subjectBindings: [characterId],
        });
      if (!placements.some((item) => item.materialId === ref.assetId))
        placements.push({
          materialId: ref.assetId,
          slot: 'referenceImages',
          referencePurpose: ref.purpose,
        });
    }
  };
  if (draft.input.kind === 'SCRIPT')
    for (const choice of draft.selection.characters) {
      const needCharFacts = !choice.stateId || searchText.trim().length > 0;
      const charFacts = needCharFacts
        ? readers.character(projectId, choice.characterId, choice.stateId)
        : null;
      const stateId = choice.stateId ?? charFacts!.state.id;
      attachRefs(choice.characterId, stateId, '当前外貌服装；全段保持一致');
      if (searchText.trim() && charFacts) {
        const defaultStateId = charFacts.character.defaultStateId ?? charFacts.state.id;
        const allStates =
          charFacts.allStates ?? readers.characterStates?.(projectId, choice.characterId) ?? [charFacts.state];
        const timelineEvents =
          charFacts.timelineEvents ?? readers.characterTimelineEvents?.(projectId, choice.characterId);
        const effective = resolveEffectiveBehaviorsForState(
          collectCharacterBehaviors(allStates, defaultStateId),
          {
            defaultStateId,
            states: allStates,
            ...(sceneContext?.scriptScenes ? { scriptScenes: sceneContext.scriptScenes } : {}),
            ...(timelineEvents ? { timelineEvents } : {}),
          },
          {
            stateId,
            ...(sceneContext?.activeScene ? { scene: sceneContext.activeScene } : {}),
          },
        );
        const matched = matchCharacterBehaviorsInText(searchText, effective, {
          includeAlwaysActive: false,
        });
        for (const hit of matched) {
          const targetId = hit.behavior.targetStateId;
          if (!targetId || targetId === stateId) continue;
          const targetState = allStates.find((item) => item.id === targetId);
          const linked = targetState ? characterLookScenes(targetState.metadata) : [];
          if (
            linked.length > 0 &&
            sceneContext?.activeScene &&
            !linked.some(
              (scene) =>
                scene.scriptId === sceneContext.activeScene!.scriptId &&
                scene.headingBlockId === sceneContext.activeScene!.headingBlockId,
            )
          ) {
            continue;
          }
          attachRefs(choice.characterId, targetId, '变身/变化后目标形象；保持一致');
        }
      }
    }
  if (
    draft.input.kind === 'SCRIPT' &&
    draft.configuration.generationMode === 'r2v' &&
    /h3|minimax/i.test(draft.configuration.targetModel) &&
    readers.characterVoiceSeed
  ) {
    let audioCount = selections.filter((item) => item.type === 'audio').length;
    for (const choice of draft.selection.characters) {
      if (audioCount >= 3) break;
      const seed = readers.characterVoiceSeed(projectId, choice.characterId, choice.stateId);
      if (!seed?.assetId) continue;
      if (!assets.includes(seed.assetId)) assets.push(seed.assetId);
      const existingAudio = selections.find(
        (item) => item.owner === 'asset' && item.id === seed.assetId,
      );
      if (existingAudio) {
        existingAudio.subjectBindings = [
          ...new Set([...(existingAudio.subjectBindings ?? []), choice.characterId]),
        ];
      } else {
        const stateTag = choice.stateId ?? choice.characterId;
        selections.push({
          owner: 'asset',
          id: seed.assetId,
          type: 'audio',
          role: {
            role: 'character-reference',
            purpose: `${MARKER}${stateTag}；角色专属声纹参考音频`,
          },
          subjectBindings: [choice.characterId],
        });
        audioCount += 1;
      }
      if (!placements.some((item) => item.materialId === seed.assetId)) {
        placements.push({
          materialId: seed.assetId,
          slot: 'referenceAudios',
        });
      }
    }
  }
  return {
    ...draft,
    selection: { ...draft.selection, assets },
    assetSelections: selections,
    materialPlacements: placements,
  };
}

import type { PromptModelRequest } from '@prompt-skills/h3-prompt-director';
import {
  promptScriptScenes,
  type PromptCharacterBehaviorCue,
  type WorkspacePromptContext,
} from '@hairuibo/prompt-domain';
import {
  characterLookScenes,
  collectCharacterBehaviors,
  composeBehaviorVideoPrompt,
  matchCharacterBehaviorsInText,
  resolveEffectiveBehaviorsForState,
  type CharacterBehavior,
  type CharacterBehaviorSceneAnchor,
  type CharacterBehaviorScriptSceneSummary,
} from '@hairuibo/shared-types';
import type {
  M08PromptFactReaders,
  PromptSourceFacts,
  SelectedCharacterFacts,
} from './fact-contract';

export function scriptScenesSummary(
  script: PromptSourceFacts['script'],
): CharacterBehaviorScriptSceneSummary[] {
  if (!script) return [];
  const scriptId = script.value.document.id;
  return promptScriptScenes(script.value.blocks).map((scene) => ({
    scriptId,
    headingBlockId: scene.headingBlockId,
    title: scene.title,
  }));
}

export function effectiveCharacterBehaviorsForFacts(
  value: SelectedCharacterFacts,
  scriptScenes?: readonly CharacterBehaviorScriptSceneSummary[],
  activeScene?: CharacterBehaviorSceneAnchor,
): CharacterBehavior[] {
  const defaultStateId = value.character.defaultStateId ?? value.state.id;
  const states = value.allStates?.length ? value.allStates : [value.state];
  const collected = collectCharacterBehaviors(states, defaultStateId);
  return resolveEffectiveBehaviorsForState(
    collected,
    {
      defaultStateId,
      states,
      ...(scriptScenes ? { scriptScenes } : {}),
      ...(value.timelineEvents ? { timelineEvents: value.timelineEvents } : {}),
    },
    {
      stateId: value.state.id,
      ...(activeScene ? { scene: activeScene } : {}),
    },
  );
}

function summarizeStateLook(
  readers: Partial<M08PromptFactReaders> | undefined,
  projectId: string,
  characterId: string,
  stateId: string,
): { stateName: string; summary: string } | null {
  if (readers?.characterLookSummary) {
    return readers.characterLookSummary(projectId, characterId, stateId);
  }
  if (readers?.character) {
    try {
      const target = readers.character(projectId, characterId, stateId);
      const pf = target.effective.profileFields ?? {};
      const summary = [
        pf['face'],
        pf['hairStyle'],
        pf['topWear'],
        pf['bottomWear'],
        pf['accessories'],
        pf['props'],
        target.effective.appearanceNotes,
      ]
        .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        .join('；');
      return { stateName: target.state.name, summary };
    } catch {
      return null;
    }
  }
  return null;
}

/** Collect matched character signature behaviors, action links, and bound expressions for the active cast & brief. */
export function collectCharacterBehaviorCues(
  facts: PromptSourceFacts,
  briefText: string,
  readers?: Partial<M08PromptFactReaders>,
  activeScene?: CharacterBehaviorSceneAnchor,
): PromptCharacterBehaviorCue[] {
  const cues: PromptCharacterBehaviorCue[] = [];
  const lower = briefText.trim().toLowerCase();
  const scriptScenes = scriptScenesSummary(facts.script);

  for (const snapshot of facts.characters) {
    const { character, state } = snapshot.value;
    const projectId = snapshot.source.projectId ?? facts.project.value.id;
    const seenIds = new Set<string>();

    // 1. Structured CharacterBehaviors resolved against lookBinding and timeline order
    const allStates = snapshot.value.allStates?.length ? snapshot.value.allStates : [state];
    const isTargetStateAllowedInScene = (targetStateId: string | null | undefined): boolean => {
      if (!targetStateId || !activeScene) return true;
      const targetState = allStates.find((item) => item.id === targetStateId);
      if (!targetState) return true;
      const linked = characterLookScenes(targetState.metadata);
      if (linked.length === 0) return true;
      return linked.some(
        (scene) =>
          scene.scriptId === activeScene.scriptId &&
          scene.headingBlockId === activeScene.headingBlockId,
      );
    };
    const structured = effectiveCharacterBehaviorsForFacts(snapshot.value, scriptScenes, activeScene);
    for (const hit of matchCharacterBehaviorsInText(briefText, structured, {
      includeAlwaysActive: true,
    })) {
      if (!isTargetStateAllowedInScene(hit.behavior.targetStateId)) continue;
      const targetLook =
        hit.behavior.targetStateId && hit.behavior.targetStateId !== state.id
          ? summarizeStateLook(readers, projectId, character.id, hit.behavior.targetStateId)
          : null;
      const composed = hit.behavior.videoPrompt.trim() || composeBehaviorVideoPrompt(hit.behavior);
      if (!composed) continue;
      seenIds.add(hit.behavior.id);
      cues.push({
        characterId: character.id,
        characterName: character.name,
        behaviorId: hit.behavior.id,
        kind: hit.behavior.kind,
        name: hit.behavior.name,
        via: hit.via,
        matched: hit.matched,
        ...(hit.behavior.triggerContext ? { triggerContext: hit.behavior.triggerContext } : {}),
        ...(hit.behavior.beats?.length
          ? {
              beats: hit.behavior.beats.map((b) => ({
                title: b.title,
                ...(b.durationHint ? { durationHint: b.durationHint } : {}),
                action: b.action,
                ...(b.cameraOrVfx ? { cameraOrVfx: b.cameraOrVfx } : {}),
              })),
            }
          : {}),
        videoPrompt: composed,
        ...(hit.behavior.targetStateId ? { targetStateId: hit.behavior.targetStateId } : {}),
        ...(targetLook
          ? {
              targetStateName: targetLook.stateName,
              ...(targetLook.summary ? { targetLookSummary: targetLook.summary } : {}),
            }
          : {}),
      });
    }

    // 2. Legacy CharacterActionLinks attached to the character state (included if matched by name or if carrying visual promptDescription)
    for (const link of state.actionLinks ?? []) {
      const linkKey = `action-link:${link.id}`;
      if (seenIds.has(linkKey)) continue;
      const desc = link.promptDescription?.trim() ?? '';
      const nameLower = link.name.trim().toLowerCase();
      const matchedName = lower && nameLower.length >= 2 && lower.includes(nameLower);
      if (!desc && !matchedName) continue;
      cues.push({
        characterId: character.id,
        characterName: character.name,
        behaviorId: linkKey,
        kind: 'ACTION_LINK',
        name: link.name,
        via: matchedName ? 'name' : 'linked',
        matched: matchedName ? link.name : '角色已关联动作',
        ...(link.category ? { triggerContext: link.category } : {}),
        videoPrompt: desc || link.name,
      });
    }

    // 3. Character-bound expressions from Global expression repository (if available)
    if (readers?.characterExpressions) {
      for (const expr of readers.characterExpressions(projectId, character.id)) {
        const desc = expr.promptDescription?.trim() ?? '';
        const nameLower = expr.name.trim().toLowerCase();
        const matchedName = lower && nameLower.length >= 2 && lower.includes(nameLower);
        if (!matchedName && !(expr.isDefault && desc)) continue;
        cues.push({
          characterId: character.id,
          characterName: character.name,
          behaviorId: `expr:${expr.id}`,
          kind: 'EXPRESSION',
          name: expr.name,
          via: matchedName ? 'name' : 'linked',
          matched: matchedName ? expr.name : '默认特征表情',
          videoPrompt: desc || expr.name,
        });
      }
    }
  }

  return cues;
}

/**
 * Inject authored character signature behaviors (e.g., transformation beats, unconscious tics, target look transition)
 * directly into Director planning stages without perturbing `semantic_envelope` or `segmentation`.
 */
export function withCharacterBehaviorGuidance(
  request: PromptModelRequest,
  context: WorkspacePromptContext,
): PromptModelRequest {
  if (
    request.metadata?.['stage'] === 'semantic_envelope' ||
    request.metadata?.['stage'] === 'segmentation'
  ) {
    return request;
  }
  const behaviors = context.characterBehaviors;
  if (!behaviors?.length) return request;
  const payload = behaviors.map((item) => ({
    characterId: item.characterId,
    characterName: item.characterName,
    behavior: item.name,
    kind: item.kind,
    matchedBy: `${item.via}:${item.matched}`,
    ...(item.triggerContext ? { triggerContext: item.triggerContext } : {}),
    ...(item.beats?.length ? { beats: item.beats } : {}),
    videoPrompt: item.videoPrompt,
    ...(item.targetStateName
      ? {
          lookTransitionAfterBehavior: {
            targetStateId: item.targetStateId,
            targetStateName: item.targetStateName,
            ...(item.targetLookSummary ? { targetLookSummary: item.targetLookSummary } : {}),
          },
        }
      : {}),
  }));
  return {
    ...request,
    prompt:
      `HOST CHARACTER SIGNATURE BEHAVIORS — The following are author-defined character signature sequences, unconscious habits and micro-expressions linked to the active cast. Whenever a script or brief triggers one of these behaviors (for example, “变身” or a signature move), you MUST expand that moment into concrete, beat-by-beat, video-generation-ready visual actions, camera motion, VFX and lighting using the supplied beats and videoPrompt instead of leaving a generic label. If lookTransitionAfterBehavior is provided, show the start look transforming through the beats into targetStateName (preserving that target look in subsequent shots). Keep the existing Core JSON schema and selected output language.\n` +
      `${JSON.stringify({ signatureBehaviors: payload })}\n\n${request.prompt}`,
  };
}

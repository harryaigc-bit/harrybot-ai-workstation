import type {
  CharacterPromptContext,
  PromptMaterialAsset,
} from '@prompt-skills/h3-prompt-director';
import { composeBehaviorVideoPrompt } from '@hairuibo/shared-types';
import type {
  CharacterBehaviorSceneAnchor,
  CharacterBehaviorScriptSceneSummary,
} from '@hairuibo/shared-types';
import {
  effectiveCharacterBehaviorsForFacts,
  scriptScenesSummary,
} from './character-behavior-guidance';
import type {
  PromptFactProjection,
  PromptSourceFacts,
  SelectedCharacterFacts,
} from './fact-contract';
import { collectPromptFactGaps } from './fact-gaps';

function characterContext(
  value: SelectedCharacterFacts,
  scriptScenes?: readonly CharacterBehaviorScriptSceneSummary[],
  activeScene?: CharacterBehaviorSceneAnchor,
): CharacterPromptContext {
  const profile = value.effective;
  const fields = profile.profileFields ?? {};
  const join = (keys: string[]): string =>
    keys
      .map((key) => fields[key])
      .filter(Boolean)
      .join('；');
  const alwaysActiveNotes = effectiveCharacterBehaviorsForFacts(value, scriptScenes, activeScene)
    .filter((item) => item.alwaysActive === true)
    .slice(0, 6)
    .map((item) => {
      const desc = item.videoPrompt.trim() || composeBehaviorVideoPrompt(item);
      return desc ? `${item.name}（${desc}）` : item.name;
    });
  const combinedHabits = [
    profile.baseBehaviorHabits,
    fields['signatureActions'] ? `招牌动作：${fields['signatureActions']}` : '',
    fields['emotionActions'] ? `情绪微反应：${fields['emotionActions']}` : '',
    ...alwaysActiveNotes,
  ]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join('；');
  return {
    characterId: value.character.id,
    displayName: value.character.name,
    currentState: value.state.name,
    ...([profile.ageLabel, profile.appearanceNotes].some(Boolean)
      ? {
          generalState: [
            profile.ageLabel ? `年龄：${profile.ageLabel}` : '',
            profile.appearanceNotes,
          ]
            .filter(Boolean)
            .join('；'),
        }
      : {}),
    ...(join(['gender', 'skinTone', 'bodyTraits'])
      ? { appearance: join(['gender', 'skinTone', 'bodyTraits']) }
      : {}),
    ...(join(['height', 'bodyType']) ? { body: join(['height', 'bodyType']) } : {}),
    ...(join(['hairStyle', 'hairColor']) ? { hairstyle: join(['hairStyle', 'hairColor']) } : {}),
    ...(join(['face', 'features']) ? { face: join(['face', 'features']) } : {}),
    ...(join(['topWear', 'bottomWear']) ? { clothing: join(['topWear', 'bottomWear']) } : {}),
    ...(fields['shoes'] ? { shoes: fields['shoes'] } : {}),
    ...(fields['accessories'] ? { accessories: fields['accessories'] } : {}),
    ...(fields['props'] ? { carriedItems: fields['props'] } : {}),
    ...(profile.coreBiography !== null ? { profile: profile.coreBiography } : {}),
    ...(profile.corePersonality !== null ? { personality: profile.corePersonality } : {}),
    ...(profile.baseSpeechStyle !== null ? { speakingStyle: profile.baseSpeechStyle } : {}),
    ...(combinedHabits ? { behaviorHabits: combinedHabits } : {}),
  };
}

/** A finite adapter; the complete typed source snapshot remains independently available. */
export function projectPromptFacts(
  facts: PromptSourceFacts,
  activeScene?: CharacterBehaviorSceneAnchor,
): PromptFactProjection {
  const scriptScenes = scriptScenesSummary(facts.script);
  const materials: PromptFactProjection['context']['materials'] = {};
  for (const item of facts.assets) {
    const asset = item.value.asset;
    const kind = asset.mimeType.startsWith('image/')
      ? 'image'
      : asset.mimeType.startsWith('video/')
        ? 'video'
        : asset.mimeType.startsWith('audio/')
          ? 'audio'
          : undefined;
    if (!kind) continue;
    const material: PromptMaterialAsset = {
      materialId: asset.assetId,
      kind,
      label: asset.name,
      ...(asset.description !== null ? { description: asset.description } : {}),
    };
    if (kind === 'image') (materials.referenceImages ??= []).push(material);
    if (kind === 'video') (materials.referenceVideos ??= []).push(material);
    if (kind === 'audio') (materials.referenceAudios ??= []).push(material);
  }
  const snapshots = [
    facts.project,
    facts.story,
    facts.scene,
    facts.script,
    facts.location,
    facts.environment,
    facts.dpLock,
    facts.setupSpec,
    ...facts.characters,
    ...facts.assets,
    ...facts.expressions,
    ...facts.actions,
    ...facts.dialogues,
    ...facts.idioms,
    ...facts.anchors,
    ...facts.blocking,
    ...facts.places,
    ...facts.routes,
  ];
  const sourceProvenance = snapshots
    .filter((item) => item !== undefined)
    .map((item) => globalThis.structuredClone(item.source));
  for (const item of facts.characters)
    sourceProvenance.push({
      owner: 'CharacterState',
      sourceId: item.value.state.id,
      projectId: item.source.projectId,
      revision: item.value.state.updatedAt,
      scope: 'PROJECT',
    });
  for (const item of facts.assets)
    if (item.value.version)
      sourceProvenance.push({
        owner: 'AssetVersion',
        sourceId: item.value.version.id,
        projectId: item.source.projectId,
        revision: item.value.version.createdAt,
        scope: 'PROJECT',
      });
  for (const item of facts.expressions) {
    if (!item.value.entry) continue;
    sourceProvenance.push({
      owner: 'DatabaseEntry',
      sourceId: item.value.entry.id,
      projectId: item.source.projectId,
      revision: item.value.entry.updatedAt,
      scope: item.source.scope,
      ...(item.source.snapshotId ? { snapshotId: item.source.snapshotId } : {}),
      ...(item.source.bindingId ? { bindingId: item.source.bindingId } : {}),
    });
  }
  const expressions = facts.expressions.flatMap((item) => {
    const performance = item.value.performance;
    const visibleEffect = performance.promptDescription ?? performance.performanceDescription;
    if (!visibleEffect?.trim()) return [];
    const actionUnits = performance.auComposition
      .filter((unit) => unit.intensity > 0)
      .map((unit) => ({
        code: unit.auNumber,
        ...(unit.canonicalName !== null ? { name: unit.canonicalName } : {}),
      }));
    if (!actionUnits.length) return [];
    return [
      {
        sourceId: item.source.sourceId,
        label: item.value.entry?.name ?? item.source.sourceId,
        selected: true,
        actionUnits,
        visibleEffects: [visibleEffect],
        sourceIntensityUnit: 'normalized_0_1',
      },
    ];
  });
  return {
    context: {
      project: { id: facts.project.value.id, name: facts.project.value.name },
      ...(facts.scene
        ? {
            chapter: {
              id: facts.scene.value.id,
              name: facts.scene.value.title ?? '',
              index: facts.scene.value.sortOrder,
            },
          }
        : {}),
      characters: facts.characters.map((item) =>
        characterContext(item.value, scriptScenes, activeScene),
      ),
      materials,
      databaseContext: {
        expressions,
        actions: facts.actions.map((item) => ({
          ...globalThis.structuredClone(item.value),
          sourceId: item.source.sourceId,
          selected: true,
          sourceUnits: item.source.units,
        })),
        dialogueCases: facts.dialogues.map((item) => ({
          ...globalThis.structuredClone(item.value),
          sourceId: item.source.sourceId,
          selected: true,
        })),
        idioms: facts.idioms.map((item) => ({
          ...globalThis.structuredClone(item.value),
          sourceId: item.source.sourceId,
          selected: true,
        })),
      },
    },
    sourceProvenance,
    gaps: collectPromptFactGaps(facts),
  };
}

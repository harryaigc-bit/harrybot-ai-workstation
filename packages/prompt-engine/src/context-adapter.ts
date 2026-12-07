import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { promptScriptScenes, type PromptScriptScene } from '@hairuibo/prompt-domain';
import type {
  PromptConfiguration,
  PromptInput,
  PromptInputControls,
  WorkspacePromptContext,
} from '@hairuibo/prompt-domain';
import { loadDirectorCore } from './core-loader';
import { projectPromptFacts } from './fact-projection';
import type { PromptSourceFacts } from './fact-contract';
import { createPromptSourceFingerprint } from './source-fingerprint';
import { validatePromptContextInput } from './context-validation';
import { projectPromptControls } from './control-projection';
import { projectDirectorScriptSource } from './script-source-projection';
import {
  dialogueConstraint,
  libraryDatabaseContext,
  quotedDialogue,
  type PromptLibraryContext,
} from './library-context';
import { collectCharacterBehaviorCues } from './character-behavior-guidance';
import type { PromptCharacterBehaviorCue } from '@hairuibo/prompt-domain';

export type { WorkspacePromptContext } from '@hairuibo/prompt-domain';

/** Read an explicit duration field in the author's request, never estimate story length or action timing. */
function requestedDuration(input: PromptInput): number | undefined {
  const text = input.kind === 'NATURAL_LANGUAGE' ? input.text : (input.direction ?? '');
  const number = (value: string): number => {
    if (/^\d/.test(value)) return Number(value);
    const digits: Record<string, number> = {
      一: 1,
      二: 2,
      两: 2,
      三: 3,
      四: 4,
      五: 5,
      六: 6,
      七: 7,
      八: 8,
      九: 9,
    };
    if (!value.includes('十')) return digits[value] ?? NaN;
    const [tens, ones] = value.split('十');
    return (tens ? (digits[tens] ?? NaN) : 1) * 10 + (ones ? (digits[ones] ?? NaN) : 0);
  };
  const values = text.split(/[，,；;。\n]/).flatMap((field) => {
    const match = field
      .trim()
      .match(
        /^(?:(?:视频)?(?:总|目标)?时长\s*[:：]?\s*)?(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(分钟|分|minutes?|mins?|秒钟|秒|seconds?|secs?)(?:\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:秒钟|秒|seconds?|secs?))?$/i,
      );
    if (!match) return [];
    const minutes = /^(?:分钟|分|min)/i.test(match[2]!);
    if (match[3] && !minutes) return [];
    const seconds = number(match[1]!) * (minutes ? 60 : 1) + (match[3] ? number(match[3]) : 0);
    return Number.isFinite(seconds) && seconds > 0 ? [seconds] : [];
  });
  return values.length && values.every((value) => value === values[0]) ? values[0] : undefined;
}

/**
 * One-way sourced context adapter; all semantic parsing and directing stay in Core. `library` holds the reference
 * library entries Main retrieved for this brief (see library-context.ts).
 */
export async function buildPromptContext(
  facts: PromptSourceFacts,
  input: PromptInput,
  configuration: PromptConfiguration,
  controls: PromptInputControls = {},
  library?: PromptLibraryContext,
  extraBehaviorCues?: readonly PromptCharacterBehaviorCue[],
): Promise<WorkspacePromptContext> {
  validatePromptContextInput(input, configuration, controls);
  const activeScene =
    input.kind === 'SCRIPT' && input.sceneHeadingBlockId && facts.script
      ? {
          scriptId: facts.script.value.document.id,
          headingBlockId: input.sceneHeadingBlockId,
        }
      : undefined;
  const projection = projectPromptFacts(facts, activeScene);
  const core = await loadDirectorCore();
  let script: WorkspacePromptContext['script'];
  let selectedScene: PromptScriptScene | undefined;
  if (input.kind === 'SCRIPT') {
    if (!facts.script)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
        'Script input requires a selected Script.',
      );
    selectedScene = input.sceneHeadingBlockId
      ? promptScriptScenes(facts.script.value.blocks).find(
          (item) => item.headingBlockId === input.sceneHeadingBlockId,
        )
      : undefined;
    if (input.sceneHeadingBlockId && !selectedScene)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
        '所选剧本场次已删除或暂无正文，请重新选择场次。',
      );
    if (selectedScene?.sceneId && facts.scene && selectedScene.sceneId !== facts.scene.value.id)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        '所选剧本场次与绑定场景不一致，请重新选择场次。',
      );
    const text =
      selectedScene?.text ??
      [...facts.script.value.blocks]
        .sort((left, right) => left.index - right.index)
        .map((block) => block.text)
        .join('\n');
    if (!text.trim())
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
        'The selected Script has no authored text.',
      );
    const parsed = new core.ScreenplayParser().parse({
      text,
      format: 'screenplay',
      metadata: {
        sourceDocumentId: facts.script.source.sourceId,
        contentVersion: facts.script.value.document.contentVersion,
      },
    });
    const directorSource = projectDirectorScriptSource(parsed, facts, selectedScene);
    if (selectedScene && directorSource) {
      projection.gaps = projection.gaps.filter((gap) => gap.field !== 'script.directorSource');
      projection.sourceProvenance.push({
        owner: 'ScreenplayBlock',
        sourceId: selectedScene.headingBlockId,
        projectId: facts.project.value.id,
        revision: facts.script.value.document.contentVersion,
        scope: 'PROJECT',
      });
      const scene = directorSource.scenes[0];
      if (!facts.scene && scene)
        projection.context.chapter = {
          id: scene.id,
          name: selectedScene.title,
          index: selectedScene.index,
        };
      if (!input.portfolioSegmentId && !input.portfolioSegmentIds?.length) {
        for (const character of directorSource.characters) {
          if (!projection.context.characters.some((item) => item.characterId === character.id))
            projection.context.characters.push({
              characterId: character.id,
              displayName: character.name,
            });
        }
      }
    }
    if (!directorSource) {
      const field = 'script.directorSource';
      const required = facts.requiredFacts.some(
        (entry) => field === entry || field.startsWith(entry + '.'),
      );
      if (required)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
          'Explicit Script/Scene/Character source binding is required.',
        );
      projection.gaps.push({
        field,
        status: 'unmapped',
        reason:
          'Single-scene block binding and unique selected Character identity are unavailable; no typed scene claims are invented for the generation handoff.',
        sourceIds: [facts.script.source.sourceId],
        required: false,
      });
    }
    script = {
      parsed,
      intelligence: core.mapScriptDocumentToDirectorIR(directorSource ?? parsed),
      ...(directorSource ? { directorSource } : {}),
    };
  }
  if (projection.gaps.some((gap) => gap.required))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
      'Required source facts cannot enter the Core context safely.',
    );
  const authored = {
    ...(input.kind === 'NATURAL_LANGUAGE'
      ? { userCreationText: input.text }
      : { authoredScript: script?.parsed.sourceText, userDirection: input.direction ?? '' }),
    ...(facts.scene
      ? {
          scene: {
            id: facts.scene.value.id,
            title: facts.scene.value.title,
            summary: facts.scene.value.summary,
          },
        }
      : {}),
    ...(facts.location
      ? {
          location: {
            id: facts.location.value.id,
            name: facts.location.value.name,
            description: facts.location.value.description,
            architecture: facts.location.value.architectureSummary,
          },
        }
      : {}),
    ...(facts.environment
      ? {
          sceneEnvironment: {
            timeOfDay: facts.environment.value.timeOfDay,
            weather: facts.environment.value.weather,
            season: facts.environment.value.season,
            lighting: facts.environment.value.lighting,
            atmosphere: facts.environment.value.atmosphere,
            lightsState: facts.environment.value.lightsState,
          },
        }
      : {}),
    ...(facts.blocking.length > 0
      ? {
          blockingPresets: facts.blocking.map((item) => ({
            id: item.value.id,
            name: item.value.name,
            description: item.value.description,
            actionAxes: item.value.actionAxes,
            cameraSetups: item.value.cameraSetups,
          })),
        }
      : {}),
    ...(facts.anchors.length > 0
      ? {
          spatialAnchors: facts.anchors.map((item) => ({
            id: item.value.id,
            name: item.value.name,
            anchorType: item.value.type,
            description: item.value.description,
          })),
        }
      : {}),
    ...(facts.dpLock?.value.enabled
      ? {
          sceneDpLock: {
            keyLightDirection: facts.dpLock.value.keyLightDirection,
            contrastRatio: facts.dpLock.value.contrastRatio,
            colorTempKelvin: facts.dpLock.value.colorTempKelvin,
            lutPresetId: facts.dpLock.value.lutPresetId,
            colorPaletteNotes: facts.dpLock.value.colorPaletteNotes,
            defaultFocalMm: facts.dpLock.value.defaultFocalMm,
            dofStyle: facts.dpLock.value.dofStyle,
            aspectRatio: facts.dpLock.value.aspectRatio,
            axisRuleNote: facts.dpLock.value.axisRuleNote,
          },
        }
      : {}),
    ...(facts.setupSpec
      ? {
          setupSpec: facts.setupSpec.value,
        }
      : {}),
    relationships: facts.characters.map((item) => ({
      characterId: item.value.character.id,
      notes: item.value.effective.baseRelationshipNotes,
    })),
  };
  const mapped = projectPromptControls(configuration);
  const targetDuration =
    controls.targetDuration ??
    requestedDuration(input) ??
    (input.kind === 'SCRIPT' ? (selectedScene?.estimatedDurationSeconds ?? undefined) : undefined);
  const brief = input.kind === 'NATURAL_LANGUAGE' ? input.text : (input.direction ?? '');
  const searchText =
    input.kind === 'NATURAL_LANGUAGE'
      ? input.text
      : [script?.parsed.sourceText ?? '', input.direction ?? ''].filter(Boolean).join('\n');
  const retrieved = library
    ? libraryDatabaseContext(library, brief, configuration.outputLanguages?.final)
    : null;
  const localCues = collectCharacterBehaviorCues(facts, searchText, undefined, activeScene);
  const mergedCues: PromptCharacterBehaviorCue[] = [];
  const seenCues = new Set<string>();
  for (const cue of [...(extraBehaviorCues ?? []), ...localCues]) {
    const key = `${cue.characterId}::${cue.behaviorId}`;
    if (seenCues.has(key)) continue;
    seenCues.add(key);
    mergedCues.push(cue);
  }
  const behaviorActions = mergedCues
    .filter((cue) => cue.via !== 'alwaysActive')
    .map((cue) => ({
      sourceId: `charbeh:${cue.characterId}:${cue.behaviorId}`,
      name: `${cue.characterName} · ${cue.name}`,
      library: '角色特征行为',
      use: '角色专属特征行为与分拍视觉提示词：命中触发词时必须展开为具体可视的镜头动作、光影与特效细节，并落实到对应角色身上。',
      facts: {
        触发依据: `${cue.via}:${cue.matched}`,
        生视频提示词: cue.videoPrompt,
        ...(cue.beats?.length
          ? {
              分拍拆解: cue.beats
                .map((b, i) => `第${i + 1}拍(${b.title}): ${b.action}`)
                .join('；'),
            }
          : {}),
        ...(cue.targetStateName ? { 变化后形象: cue.targetStateName } : {}),
      },
      selected: true,
      retrieved: true,
    }));
  const sourced = projection.context.databaseContext;
  const required = [...(controls.required ?? [])];
  for (const line of quotedDialogue(brief)) {
    const constraint = dialogueConstraint(line);
    if (!required.includes(constraint)) required.push(constraint);
  }
  const coreContext: WorkspacePromptContext['coreContext'] = {
    ...projection.context,
    // the selected sources first, then character behavior hits & what the brief retrieved from libraries
    databaseContext: {
      expressions: [...sourced.expressions, ...(retrieved?.expressions ?? [])],
      actions: [...sourced.actions, ...behaviorActions, ...(retrieved?.actions ?? [])],
      dialogueCases: [...sourced.dialogueCases, ...(retrieved?.dialogueCases ?? [])],
      idioms: [...sourced.idioms, ...(retrieved?.idioms ?? [])],
    },
    platformId: 'hairuibo-workstation',
    generationMode: configuration.generationMode,
    skillId: mapped.planning.skillId,
    creationText: JSON.stringify(authored),
    ...(targetDuration !== undefined ? { targetDuration } : {}),
    userConstraints: {
      required,
      forbidden: [...(controls.forbidden ?? [])],
    },
  };
  try {
    core.assertNoCredentials(coreContext);
    core.createDirectorIntegrationInput(coreContext);
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Core rejected the sourced prompt context.',
    );
  }
  const styleAnchors =
    library?.goldExemplars?.length ||
    library?.sensoryRecipes?.length ||
    library?.storyBeats?.length ||
    library?.characterArchetypes?.length ||
    library?.transitionGrammars?.length ||
    library?.wardrobeAndPropAnchors?.length ||
    library?.spatialSceneAnchors?.length
      ? {
          ...(library.goldExemplars?.length ? { goldExemplars: library.goldExemplars } : {}),
          ...(library.sensoryRecipes?.length ? { sensoryRecipes: library.sensoryRecipes } : {}),
          ...(library.storyBeats?.length ? { storyBeats: library.storyBeats } : {}),
          ...(library.characterArchetypes?.length
            ? { characterArchetypes: library.characterArchetypes }
            : {}),
          ...(library.transitionGrammars?.length
            ? { transitionGrammars: library.transitionGrammars }
            : {}),
          ...(library.wardrobeAndPropAnchors?.length
            ? { wardrobeAndPropAnchors: library.wardrobeAndPropAnchors }
            : {}),
          ...(library.spatialSceneAnchors?.length
            ? { spatialSceneAnchors: library.spatialSceneAnchors }
            : {}),
        }
      : undefined;
  const sceneDpLock = facts.dpLock?.value.enabled
    ? {
        enabled: true,
        keyLightDirection: facts.dpLock.value.keyLightDirection,
        contrastRatio: facts.dpLock.value.contrastRatio,
        colorTempKelvin: facts.dpLock.value.colorTempKelvin,
        lutPresetId: facts.dpLock.value.lutPresetId,
        colorPaletteNotes: facts.dpLock.value.colorPaletteNotes,
        defaultFocalMm: facts.dpLock.value.defaultFocalMm,
        dofStyle: facts.dpLock.value.dofStyle,
        aspectRatio: facts.dpLock.value.aspectRatio,
        axisRuleNote: facts.dpLock.value.axisRuleNote,
      }
    : undefined;
  const setupSpec = facts.setupSpec
    ? {
        shotId: facts.setupSpec.value.shotId,
        segmentId: facts.setupSpec.value.segmentId,
        label: facts.setupSpec.value.label,
        ...(facts.setupSpec.value.coverageRole !== undefined
          ? { coverageRole: facts.setupSpec.value.coverageRole }
          : {}),
        ...(facts.setupSpec.value.cameraSlot !== undefined
          ? { cameraSlot: facts.setupSpec.value.cameraSlot }
          : {}),
        ...(facts.setupSpec.value.lensMm !== undefined
          ? { lensMm: facts.setupSpec.value.lensMm }
          : {}),
        ...(facts.setupSpec.value.axisSide !== undefined
          ? { axisSide: facts.setupSpec.value.axisSide }
          : {}),
        ...(facts.setupSpec.value.targetCharacterIds !== undefined
          ? { targetCharacterIds: facts.setupSpec.value.targetCharacterIds }
          : {}),
        ...(facts.setupSpec.value.coverageStartOffsetSec !== undefined
          ? { coverageStartOffsetSec: facts.setupSpec.value.coverageStartOffsetSec }
          : {}),
        ...(facts.setupSpec.value.coverageDurationSec !== undefined
          ? { coverageDurationSec: facts.setupSpec.value.coverageDurationSec }
          : {}),
        ...(facts.setupSpec.value.notes !== undefined
          ? { notes: facts.setupSpec.value.notes }
          : {}),
      }
    : undefined;
  return globalThis.structuredClone({
    schemaVersion: 'hairuibo-workstation-prompt-context/1',
    sourceFingerprint: createPromptSourceFingerprint(facts, input, controls),
    sourceIds: projection.sourceProvenance.map((source) => source.sourceId),
    sourceProvenance: projection.sourceProvenance,
    gaps: projection.gaps,
    input,
    configuration,
    coreContext,
    ...(sceneDpLock ? { sceneDpLock } : {}),
    ...(setupSpec ? { setupSpec } : {}),
    ...(mergedCues.length ? { characterBehaviors: mergedCues } : {}),
    ...(styleAnchors ? { styleAnchors } : {}),
    ...(script ? { script } : {}),
  });
}

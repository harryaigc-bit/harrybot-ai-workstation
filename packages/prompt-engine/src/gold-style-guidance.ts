import type { WorkspacePromptContext } from './context-adapter';

/**
 * Inject v2.1.0 gold-standard model-specific few-shot exemplars and sensory lighting/soundscape
 * recipes into Director planning stages without perturbing `semantic_envelope` or `segmentation`.
 */
export function withGoldStyleAnchorGuidance<
  T extends { prompt: string; metadata?: Record<string, unknown> },
>(request: T, context: WorkspacePromptContext): T {
  const stage = request.metadata?.['stage'];
  if (stage === 'semantic_envelope' || stage === 'segmentation') return request;

  const goldExemplars = context.styleAnchors?.goldExemplars ?? [];
  const sensoryRecipes = context.styleAnchors?.sensoryRecipes ?? [];
  const storyBeats = context.styleAnchors?.storyBeats ?? [];
  const characterArchetypes = context.styleAnchors?.characterArchetypes ?? [];
  const transitionGrammars = context.styleAnchors?.transitionGrammars ?? [];
  const wardrobeAndPropAnchors = context.styleAnchors?.wardrobeAndPropAnchors ?? [];
  const spatialSceneAnchors = context.styleAnchors?.spatialSceneAnchors ?? [];
  if (
    goldExemplars.length === 0 &&
    sensoryRecipes.length === 0 &&
    storyBeats.length === 0 &&
    characterArchetypes.length === 0 &&
    transitionGrammars.length === 0 &&
    wardrobeAndPropAnchors.length === 0 &&
    spatialSceneAnchors.length === 0
  )
    return request;

  const lang = context.configuration.outputLanguages?.final === 'en' ? 'en' : 'zh';
  const blocks: string[] = [];

  if (goldExemplars.length > 0) {
    const exemplarsPayload = goldExemplars.map((item) => ({
      code: item.exemplarCode,
      title: item.titleZh,
      genre: item.genre,
      beat: item.dramaticBeat,
      generationMode: item.generationMode,
      targetModel: item.targetModel,
      ...(item.recommendedDurationSec ? { durationSec: item.recommendedDurationSec } : {}),
      exemplarPrompt: item.exemplarPrompt,
      ...(item.whyItWorks ? { whyItWorks: item.whyItWorks } : {}),
    }));
    blocks.push(
      `FEW-SHOT STYLE ANCHOR — Align strictly with the sentence density, camera physics, verb granularity, and sound/dialogue formatting shown in the retrieved target-model gold exemplars below. NEVER copy character names, plot events, props, or dialogue lines from these exemplars — transfer ONLY their directorial craft and syntax:\n${JSON.stringify({ goldExemplars: exemplarsPayload })}`,
    );
  }

  if (sensoryRecipes.length > 0) {
    const sensoryPayload = sensoryRecipes.map((item) => ({
      code: item.recipeCode,
      name: item.nameZh,
      genre: item.applicableGenre,
      lighting: lang === 'en' ? item.lightingPromptEn : item.lightingPromptZh,
      soundscape: lang === 'en' ? item.soundscapePromptEn : item.soundscapePromptZh,
    }));
    blocks.push(
      `DIRECTOR SENSORY RECIPES — Ground lighting contrast/color-temperature and diegetic ambient/Foley sound cues using concrete audiovisual terms inspired by these curated recipes (avoid vague words like "beautiful lighting" or "realistic sound"):\n${JSON.stringify({ sensoryRecipes: sensoryPayload })}`,
    );
  }

  if (storyBeats.length > 0 || characterArchetypes.length > 0 || transitionGrammars.length > 0) {
    blocks.push(
      `DIRECTOR V3 DEPARTMENT ANCHORS — Apply retrieved screenwriting story beats, character restraint habits, and continuity transition grammars without inventing conflicting clichés:\n${JSON.stringify({
        ...(storyBeats.length > 0
          ? {
              storyBeats: storyBeats.map((b) => ({
                code: b.beatCode,
                name: b.beatNameZh,
                genre: b.genre,
                conflict: b.conflictCore,
                turningPoint: b.visualTurningPoint,
                cameraAndPacing: b.cameraAndPacing,
              })),
            }
          : {}),
        ...(characterArchetypes.length > 0
          ? {
              characterArchetypes: characterArchetypes.map((a) => ({
                code: a.archetypeCode,
                name: a.archetypeNameZh,
                restraintIndex: a.restraintIndex,
                habit: a.signatureBehaviorHabit,
                actingAnchor: a.actingAnchorZh,
              })),
            }
          : {}),
        ...(transitionGrammars.length > 0
          ? {
              transitionGrammars: transitionGrammars.map((t) => ({
                code: t.transitionCode,
                name: t.nameZh,
                visualBridge: t.visualBridgeRule,
                soundBridge: t.soundBridgeRule,
                instruction: t.promptInstructionEn,
              })),
            }
          : {}),
      })}`,
    );
  }

  if (wardrobeAndPropAnchors.length > 0 || spatialSceneAnchors.length > 0) {
    blocks.push(
      `HISTORICAL & WORLDVIEW ANTI-ANACHRONISM GUARDRAILS — Respect dynasty/genre accuracy for costume fabrics, heraldry/props, titles, and architecture shown below:\n${JSON.stringify({
        ...(wardrobeAndPropAnchors.length > 0 ? { wardrobeAndProps: wardrobeAndPropAnchors } : {}),
        ...(spatialSceneAnchors.length > 0 ? { spatialScenes: spatialSceneAnchors } : {}),
      })}`,
    );
  }

  return {
    ...request,
    prompt: `${blocks.join('\n\n')}\n\n${request.prompt}`,
  };
}

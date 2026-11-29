import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  DirectorPromptVersion,
  GenerationPlanningHandoff,
  ScriptScene,
  GenerationPlanningDirectorContext,
} from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';
import { validateWorkspaceGenerationPlanning } from './generation-planning';

/** Minimal source-reference sidecar; directing and duration splitting use existing Core functions. */
export async function createWorkspaceExecutionHandoff(
  version: DirectorPromptVersion,
  confirmedDurationLimit: number,
  generationPlanning?: GenerationPlanningDirectorContext,
): Promise<GenerationPlanningHandoff> {
  if (!Number.isFinite(confirmedDurationLimit) || confirmedDurationLimit <= 0)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'A confirmed target duration limit is required.',
    );
  const core = await loadDirectorCore();
  const scene = version.sourceDirectorIR.scenes.find((item) =>
    item.shots.some((shot) => shot.id === version.shotId),
  );
  const shot = scene?.shots.find((item) => item.id === version.shotId);
  if (!scene || !shot)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Version has no bound Core Scene/Shot.',
    );
  // Only already accepted Core Scene identity/location/time enter this adapter DTO.
  // Empty authored arrays mean absent facts; they are never manufactured from planned actions.
  const source: ScriptScene = {
    id: scene.id,
    index: version.sourceDirectorIR.scenes.indexOf(scene),
    ...(scene.location !== undefined ? { location: scene.location } : {}),
    ...(scene.time !== undefined ? { time: scene.time } : {}),
    characters: [],
    dialogues: [],
    actions: [],
    beats: [],
  };
  try {
    if (generationPlanning) await validateWorkspaceGenerationPlanning(generationPlanning);
    const profile = version.sourceDirectorIR.creativeStrategy?.profile;
    if (
      generationPlanning &&
      (generationPlanning.sceneId !== scene.id ||
        generationPlanning.creativeStrategy?.profile !== profile)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Generation strategy does not match the immutable Version.',
      );
    const creativeStrategy =
      generationPlanning?.creativeStrategy ?? core.resolveCreativeStrategyContext(profile);
    const options = {
      ...(creativeStrategy ? { creativeStrategy } : {}),
      ...(generationPlanning?.sourceIntelligence
        ? { intelligence: generationPlanning.sourceIntelligence }
        : {}),
    };
    const drama =
      generationPlanning?.sourceScene ?? core.mapDramaToDirectorScene(source, {}, options);
    const planned = core.mapDirectorPlanningToScene(drama, options);
    if (
      generationPlanning &&
      core.directorIRHash(planned.directorPlanning.decision) !==
        core.directorIRHash(generationPlanning.directorDecision)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Stored Core generation decision differs from its source.',
      );
    const cinematic = core.mapDirectorDecisionToShotDesign(
      planned.directorPlanning.decision,
      shot,
      planned,
    );
    const execution = core.mapCinematicToExecution(cinematic, {
      durationPlan: {
        targetDuration: shot.duration,
        segmentDuration: confirmedDurationLimit,
        strategy: 'adaptive',
      },
    });
    const handoff = core.createGenerationPlanningHandoff(execution);
    const upstream = generationPlanning ?? core.createGenerationPlanningContext(planned);
    if (upstream.pacingPlan && upstream.shotPlan) {
      const creative = core.createGenerationPlanFromShot(shot, {
        pacingPlan: upstream.pacingPlan,
        shotPlan: upstream.shotPlan,
      });
      const segmentIntent = creative.segments[0];
      if (!segmentIntent)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
          'Core creative plan contains no Segment.',
        );
      const intent = {
        pacingPlanId: segmentIntent.pacingPlanId,
        shotPlanId: segmentIntent.shotPlanId,
        narrativePurpose: segmentIntent.narrativePurpose,
        pacingIntent: segmentIntent.pacingIntent,
        segmentAllocationIntent: segmentIntent.segmentAllocationIntent,
        segmentBoundaryIntent: segmentIntent.segmentBoundaryIntent,
        shotIntent: segmentIntent.shotIntent,
        creativeProvenance: segmentIntent.creativeProvenance,
      };
      // Copy Core-produced intent beside Core's capability-bounded split; no policy or timing is recalculated here.
      handoff.plan = {
        ...handoff.plan,
        creativePlan: creative.creativePlan,
        segments: handoff.plan.segments.map((segment) => ({ ...segment, ...intent })),
      };
      if (!core.validateGenerationPlanningHandoff(handoff).valid)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
          'Core rejected the creative generation handoff.',
        );
    }
    return handoff;
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Core could not produce a sourced execution handoff.',
    );
  }
}

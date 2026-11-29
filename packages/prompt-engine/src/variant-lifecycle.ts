import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptConfiguration, assertPromptSourceId } from '@hairuibo/prompt-domain';
import type {
  DirectorPlanningResult,
  ModelAdapter,
  ModelAdapterOptions,
  DirectorPromptVersion,
  CompiledModelOutput,
  GenerationPlanningDirectorContext,
} from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';
import { validateWorkspaceGenerationPlanning } from './generation-planning';
import type { WorkspacePromptContext } from './context-adapter';
import {
  assertWorkspacePromptHistory,
  promptActiveVersionsNeedRegeneration,
  type WorkspacePromptHistory,
} from './variant-history';

export interface WorkspaceVariantInput {
  resultId?: string;
  planning: DirectorPlanningResult;
  context: WorkspacePromptContext;
  adapter: ModelAdapter;
  adapterOptions?: ModelAdapterOptions;
  history?: WorkspacePromptHistory;
  shotId?: string;
  createdAt: string;
  generationPlanning?: GenerationPlanningDirectorContext[];
}

/** Accepted neutral IR → selected public ModelAdapter → immutable Core Version. */
export async function compileWorkspaceVariant(input: WorkspaceVariantInput): Promise<{
  version: DirectorPromptVersion;
  history: WorkspacePromptHistory;
  compiledOutput: CompiledModelOutput;
}> {
  const core = await loadDirectorCore();
  const config = input.context.configuration;
  assertPromptConfiguration(config);
  const projectId = input.context.coreContext.project?.id;
  if (!projectId)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
      'Prompt compilation requires a Project scope.',
    );
  assertPromptSourceId(projectId, 'projectId');
  const definition = core
    .defaultTargetModelDefinitions()
    .find((model) => model.id === config.targetModel);
  if (
    !definition ||
    definition.status !== 'active' ||
    definition.version !== config.modelVersion ||
    input.adapter.modelId !== config.targetModel
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Selected model/version/adapter does not match the public model definition.',
    );
  if (input.context.gaps.some((gap) => gap.required))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
      'Required source gap prevents compilation.',
    );
  const metadata = input.planning.directorIR.legacy.metadata;
  // Core's source provenance includes its exact resolved creative sidecar.
  const contextFingerprint = core.createContextFingerprint(input.context.coreContext);
  const planningFingerprint = input.planning.creativeStrategy
    ? core.directorIRHash({
        context: contextFingerprint,
        creativeStrategy: input.planning.creativeStrategy,
      })
    : contextFingerprint;
  if (
    planningFingerprint !== input.planning.provenance.sourceFingerprint ||
    input.planning.creativeStrategy?.profile !== config.creativeProfile ||
    metadata.planningSkillId !== config.professionalLevel ||
    input.planning.tokenMode !== config.tokenMode
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Source/profile/planning controls require new neutral planning.',
    );
  const history = input.history ?? {
    core: core.createPromptVersionHistory(),
    origins: {},
    needsRegeneration: false,
  };
  await assertWorkspacePromptHistory(history, projectId);
  const shots = input.planning.directorIR.scenes.flatMap((scene) => scene.shots);
  const shot =
    input.shotId === undefined
      ? shots[0]
      : shots.find((candidate) => candidate.id === input.shotId);
  if (!shot)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
      'No accepted Core Shot is selected.',
    );
  const sourceScene = input.planning.directorIR.scenes.find((scene) =>
    scene.shots.some((item) => item.id === shot.id),
  );
  const generationPlanning = input.generationPlanning?.find(
    (entry) => entry.sceneId === sourceScene?.id,
  );
  if (generationPlanning) {
    await validateWorkspaceGenerationPlanning(generationPlanning, input.context);
    if (
      core.directorIRHash(generationPlanning.creativeStrategy ?? null) !==
      core.directorIRHash(input.planning.creativeStrategy ?? null)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Generation strategy does not match the accepted director profile.',
      );
  }
  const creativePlan =
    generationPlanning?.pacingPlan && generationPlanning.shotPlan
      ? { pacingPlan: generationPlanning.pacingPlan, shotPlan: generationPlanning.shotPlan }
      : undefined;
  const generationPlan = core.createGenerationPlanFromShot(shot, creativePlan);
  const segment = generationPlan.segments[0];
  if (!segment)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Core generation plan contains no Segment.',
    );
  try {
    const compiled = core.compilePromptVariant({
      adapter: input.adapter,
      adapterOptions: input.adapterOptions,
      compilation: {
        directorIR: input.planning.directorIR,
        generationPlan,
        segment,
        ...(input.context.assetContext ? { assetContext: input.context.assetContext } : {}),
      },
      history: history.core,
      context: { professionalLevel: config.professionalLevel, tokenMode: config.tokenMode },
      createdAt: input.createdAt,
    });
    const target = compiled.version.legacyVersion.target;
    if (
      target.targetModelVersion !== config.modelVersion ||
      target.outputMode !== config.outputMode ||
      target.generationMode !== config.generationMode
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
        'Executed model/version/output/mode differs from explicit selection.',
      );
    const next: WorkspacePromptHistory = {
      ...history,
      core: compiled.history,
      origins: {
        ...history.origins,
        [compiled.version.id]: {
          ...(input.resultId ? { resultId: input.resultId } : {}),
          projectId,
          sourceFingerprint: input.context.sourceFingerprint,
          configuration: globalThis.structuredClone(config),
          ...(generationPlanning
            ? { generationPlanning: globalThis.structuredClone(generationPlanning) }
            : {}),
        },
      },
      needsRegeneration: promptActiveVersionsNeedRegeneration(compiled.history),
    };
    await assertWorkspacePromptHistory(next, projectId);
    return { version: compiled.version, history: next, compiledOutput: compiled.compiledOutput };
  } catch (error) {
    if (error instanceof HairuiboError) throw error;
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Core rejected prompt compilation or history.',
    );
  }
}

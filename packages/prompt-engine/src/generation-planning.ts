import type {
  DirectorPlanningResult,
  GenerationPlanningDirectorContext,
  ScriptScene,
} from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';
import { loadDirectorCore } from './core-loader';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';

/** Existing public Core phases produce strategy sidecars once, before target selection. */
export async function projectWorkspaceGenerationPlanning(
  planning: DirectorPlanningResult,
  context: WorkspacePromptContext,
): Promise<GenerationPlanningDirectorContext[]> {
  const core = await loadDirectorCore();
  const options = planning.creativeStrategy ? { creativeStrategy: planning.creativeStrategy } : {};
  return planning.directorIR.scenes.map((scene, index) => {
    const document = context.script?.directorSource;
    const authored = document?.scenes.find((entry) => entry.id === scene.id);
    // No authored actions/relationships are reconstructed from model-created Shots.
    const source: ScriptScene = authored ?? {
      id: scene.id,
      index,
      ...(scene.location !== undefined ? { location: scene.location } : {}),
      ...(scene.time !== undefined ? { time: scene.time } : {}),
      characters: [],
      dialogues: [],
      actions: [],
      beats: [],
    };
    const drama = core.mapDramaToDirectorScene(
      source,
      authored && document ? core.understandDrama(document) : {},
      options,
    );
    return core.createGenerationPlanningContext(core.mapDirectorPlanningToScene(drama, options));
  });
}

/** Revalidate persisted strategy against the exact public Core projection, including provenance. */
export async function validateWorkspaceGenerationPlanning(
  value: GenerationPlanningDirectorContext,
  context?: WorkspacePromptContext,
): Promise<void> {
  const core = await loadDirectorCore();
  try {
    if (context) {
      const document = context.script?.directorSource;
      const authored = document?.scenes.find((scene) => scene.id === value.sceneId);
      const binding = value.sourceScene.drama;
      if (
        core.directorIRHash(binding.sourceDocument ?? null) !==
          core.directorIRHash(authored ? document : null) ||
        (authored && core.directorIRHash(binding.sourceScene) !== core.directorIRHash(authored))
      )
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
          'Generation strategy does not match the accepted authored Script.',
        );
    }
    const planned = core.mapDirectorPlanningToScene(value.sourceScene, {
      ...(value.creativeStrategy ? { creativeStrategy: value.creativeStrategy } : {}),
      ...(value.sourceIntelligence ? { intelligence: value.sourceIntelligence } : {}),
    });
    const expected = core.createGenerationPlanningContext(planned);
    if (core.directorIRHash(expected) !== core.directorIRHash(value))
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Core strategy differs from its source projection.',
      );
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Invalid sourced Core generation planning.',
    );
  }
}

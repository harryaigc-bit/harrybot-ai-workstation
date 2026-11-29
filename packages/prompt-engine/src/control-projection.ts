import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import type { GenerateDirectorPlanRequest } from '@prompt-skills/h3-prompt-director';

/** Compiler selection stays outside model-neutral planning facts. */
export function projectPromptControls(config: PromptConfiguration): {
  planning: Pick<GenerateDirectorPlanRequest, 'creativeProfile' | 'tokenMode'> & {
    skillId: PromptConfiguration['professionalLevel'];
  };
  compilation: Pick<
    PromptConfiguration,
    'targetModel' | 'modelVersion' | 'outputMode' | 'generationMode'
  >;
} {
  return {
    planning: {
      ...(config.creativeProfile !== undefined ? { creativeProfile: config.creativeProfile } : {}),
      skillId: config.professionalLevel,
      tokenMode: config.tokenMode,
    },
    compilation: {
      targetModel: config.targetModel,
      modelVersion: config.modelVersion,
      outputMode: config.outputMode,
      generationMode: config.generationMode,
    },
  };
}

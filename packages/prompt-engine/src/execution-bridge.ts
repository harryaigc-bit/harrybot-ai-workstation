import { randomUUID } from 'node:crypto';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import type {
  CreateGenerationExecutionPackageInput,
  GenerationExecutionPackage,
} from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';
import { assertWorkspacePromptHistory, type WorkspacePromptHistory } from './variant-history';

export interface WorkspaceExecutionPackageInput {
  history: WorkspacePromptHistory;
  projectId: string;
  versionId: string;
  handoff: CreateGenerationExecutionPackageInput['handoff'];
  segmentId: string;
  profile: CreateGenerationExecutionPackageInput['capabilityProfile'];
  definition: CreateGenerationExecutionPackageInput['modelDefinition'];
  capabilitySource: CreateGenerationExecutionPackageInput['capabilitySource'];
  generatedAt: string;
  assetContext?: CreateGenerationExecutionPackageInput['assetContext'];
  modelParameters?: CreateGenerationExecutionPackageInput['modelParameters'];
}

export async function buildWorkspaceExecutionPackage(
  input: WorkspaceExecutionPackageInput,
): Promise<GenerationExecutionPackage> {
  assertPromptSourceId(input.projectId, 'projectId');
  await assertWorkspacePromptHistory(input.history, input.projectId);
  const version = input.history.core.versions.find((entry) => entry.id === input.versionId);
  const descriptor = input.history.core.descriptors.find(
    (entry) => entry.activeVersionId === input.versionId,
  );
  if (!version || !descriptor || version.stale)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Execution requires a current adopted Version.',
    );
  if (
    input.profile.maxSingleClipDurationSeconds === null ||
    input.profile.modelVersion !== input.definition.version ||
    input.profile.targetModelId !== version.modelId
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Execution requires confirmed matching capability/model version.',
    );
  const core = await loadDirectorCore();
  try {
    return core.createGenerationExecutionPackage({
      id: randomUUID(),
      projectId: input.projectId,
      handoff: input.handoff,
      segmentId: input.segmentId,
      targetModel: version.modelId,
      capabilityProfile: input.profile,
      capabilitySource: input.capabilitySource,
      modelDefinition: input.definition,
      promptHistory: input.history.core,
      promptVersionId: input.versionId,
      generatedAt: input.generatedAt,
      assetContext: input.assetContext ?? { assets: [] },
      ...(input.modelParameters ? { modelParameters: input.modelParameters } : {}),
    });
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Core rejected the execution package or capability handoff.',
    );
  }
}

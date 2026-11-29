import { randomUUID } from 'node:crypto';
import type { AICapabilityGateway } from '@hairuibo/shared-types';
import type { AIProviderProfile, AIModelProfile, CredentialReference } from '@hairuibo/database';
import type {
  PromptModelAdapter,
  PromptModelResponse,
  PlanningModelCapabilityDeclaration,
} from '@prompt-skills/h3-prompt-director';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { loadDirectorCore } from './core-loader';
import { withSemanticEnvelopeGuidance } from './semantic-envelope-guidance';

export interface DirectorPlanningTransportSource {
  provider: AIProviderProfile;
  model: AIModelProfile;
  credential: CredentialReference | null;
  projectId: string;
  gateway: AICapabilityGateway;
  /** Host protocol may provide native JSON without enforcing a native JSON schema. */
  nativeStructuredOutput?: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function response(value: unknown): PromptModelResponse {
  if (
    !record(value) ||
    (value['text'] === undefined && !Object.hasOwn(value, 'data')) ||
    (value['text'] !== undefined && typeof value['text'] !== 'string')
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
      'Planning gateway returned an invalid response.',
    );
  const usage: Record<string, number> = {};
  if (value['usage'] !== undefined) {
    if (!record(value['usage']))
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
        'Planning usage is invalid.',
      );
    for (const [key, count] of Object.entries(value['usage'])) {
      if (typeof count !== 'number' || !Number.isFinite(count) || count < 0)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
          'Planning usage is invalid.',
        );
      usage[key] = count;
    }
  }
  return {
    ...(typeof value['text'] === 'string' ? { text: value['text'] } : {}),
    ...(Object.hasOwn(value, 'data') ? { data: value['data'] } : {}),
    ...(Object.keys(usage).length ? { usage } : {}),
  };
}

/** M02 configuration references → existing canonical Gateway → Core adapter. */
export async function createDirectorPlanningAdapter(
  source: DirectorPlanningTransportSource,
): Promise<PromptModelAdapter> {
  const { provider, model, credential, gateway, projectId } = source;
  assertPromptSourceId(projectId, 'projectId');
  assertPromptSourceId(provider.id, 'providerProfileId');
  assertPromptSourceId(model.id, 'modelProfileId');
  if (
    !provider.enabled ||
    provider.deletedAt !== null ||
    !model.enabled ||
    model.deletedAt !== null ||
    model.providerId !== provider.id ||
    !gateway.capabilities.includes('TEXT_GENERATION')
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Planning provider/model/gateway is unavailable.',
    );
  if (credential && credential.providerId !== provider.id)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
      'Credential reference belongs to another provider.',
    );
  if (
    provider.providerMode !== 'LOCAL' &&
    (!credential ||
      (credential.status !== 'VERIFIED' && credential.status !== 'PENDING') ||
      credential.deletedAt !== null)
  )
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
      'A usable (saved, not rejected) planning credential reference is required.',
    );
  const core = await loadDirectorCore();
  let declared: unknown;
  try {
    declared = JSON.parse(model.capabilities);
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Planning model capabilities are malformed.',
    );
  }
  if (!Array.isArray(declared) || !declared.includes('TEXT_GENERATION'))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Planning model does not declare text generation.',
    );
  const declaration: PlanningModelCapabilityDeclaration = {
    profileId: model.id,
    providerFamily: provider.providerType,
    modelId: model.modelId,
    capabilityVersion: `m02-ai-model-profile:${model.updatedAt}`,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
    supportsStructuredOutput:
      model.supportsStructuredOutput === true &&
      source.nativeStructuredOutput !== false &&
      gateway.capabilities.includes('STRUCTURED_OUTPUT'),
    supportsJsonOutput:
      model.supportsStructuredOutput === true && gateway.capabilities.includes('STRUCTURED_OUTPUT'),
    supportsImages:
      declared.includes('VISION_IMAGE') && gateway.capabilities.includes('VISION_IMAGE'),
    supportsVideoInput:
      declared.includes('VISION_VIDEO') && gateway.capabilities.includes('VISION_VIDEO'),
    supportsAudioInput:
      declared.includes('SPEECH_RECOGNITION') &&
      gateway.capabilities.includes('SPEECH_RECOGNITION'),
  };
  const capability = core.normalizePlanningModelCapability({
    declaration,
    source: 'adapter_declared',
  });
  core.assertNoCredentials(capability);
  return {
    capabilities: capability,
    // Core emits and validates PRIMARY semantic_envelope when no host parser is supplied.
    generate: async (request) => {
      try {
        const result = await gateway.executeTask('PROMPT_GENERATION', {
          requestId: randomUUID(),
          projectId,
          data: {
            providerProfileId: provider.id,
            modelProfileId: model.id,
            request: globalThis.structuredClone(withSemanticEnvelopeGuidance(request)),
          },
        });
        if (result.modelProfileId !== null && result.modelProfileId !== model.id)
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
            'Planning response names another model profile.',
          );
        const parsed = response(result.data['response']);
        core.assertNoCredentials(parsed);
        return parsed;
      } catch (error) {
        if (error instanceof HairuiboError) throw error;
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
          'Planning gateway could not complete the request.',
        );
      }
    },
  };
}

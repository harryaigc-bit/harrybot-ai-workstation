import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptConfiguration, type PromptConfiguration } from '@hairuibo/prompt-domain';
import type {
  ModelAdapter,
  ModelAdapterOptions,
  TargetVideoModelDefinition,
} from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';

import type { WorkspaceModelOption } from '@hairuibo/prompt-domain';
export type { WorkspaceModelOption } from '@hairuibo/prompt-domain';

/** Registry facts only; compilation availability never implies provider execution readiness. */
export async function listWorkspaceModels(): Promise<WorkspaceModelOption[]> {
  const platform = (await loadDirectorCore()).createDefaultTargetPlatform();
  return platform.models.list().map((definition) => {
    const resolved = platform.resolver.resolve(definition.id);
    return globalThis.structuredClone({
      definition,
      capability: platform.capabilities.get(definition.id) ?? null,
      compileAvailable:
        resolved.ok &&
        definition.status === 'active' &&
        definition.implementationStatus === 'implemented',
      unavailableReason: resolved.ok
        ? null
        : (resolved.message ?? 'Target compiler/capability is unavailable.'),
      capabilityWarnings: resolved.warnings,
    });
  });
}

export async function createWorkspaceModelAdapter(
  config: PromptConfiguration,
  options: ModelAdapterOptions = {},
): Promise<{
  adapter: ModelAdapter;
  adapterOptions: ModelAdapterOptions;
  definition: TargetVideoModelDefinition;
}> {
  assertPromptConfiguration(config);
  const core = await loadDirectorCore();
  const platform = core.createDefaultTargetPlatform();
  const definition = platform.models.get(config.targetModel);
  const invalid: () => never = () => {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Selected target model/version/output/mode/capability is unavailable or mismatched.',
    );
  };
  if (
    !definition ||
    definition.status !== 'active' ||
    definition.reserved ||
    definition.implementationStatus !== 'implemented' ||
    definition.version !== config.modelVersion ||
    !platform.resolver.resolve(definition.id).ok
  )
    invalid();
  if (
    !definition.supportedOutputModes.some((mode) => mode.id === config.outputMode) ||
    !definition.supportedGenerationModes.includes(config.generationMode)
  )
    invalid();
  if (
    (options.outputMode !== undefined && options.outputMode !== config.outputMode) ||
    (options.generationMode !== undefined && options.generationMode !== config.generationMode)
  )
    invalid();
  if (options.targetCapabilityOverride) {
    const profile = options.targetCapabilityOverride.profile;
    if (
      profile.targetModelId !== definition.id ||
      profile.modelVersion !== config.modelVersion ||
      !profile.supportedGenerationModes.includes(config.generationMode)
    )
      invalid();
  }
  const adapterOptions: ModelAdapterOptions = {
    ...options,
    ...(config.outputLanguages
      ? { controls: { ...options.controls, languagePolicy: config.outputLanguages.final } }
      : {}),
    outputMode: config.outputMode,
    generationMode: config.generationMode,
  };
  let adapter: ModelAdapter;
  switch (definition.id) {
    case 'minimax_h3':
      adapter = new core.H3Adapter(adapterOptions);
      break;
    case 'seedance_2_0':
    case 'seedance_2_5':
      adapter = new core.SeedanceAdapter(definition.id, adapterOptions);
      break;
    case 'kling_3_0':
      adapter = new core.KlingAdapter(adapterOptions);
      break;
    case 'veo_3_1':
      adapter = new core.VeoAdapter(adapterOptions);
      break;
    case 'google_omni_flash_1_2':
      adapter = new core.OmniAdapter(adapterOptions);
      break;
    default:
      return invalid();
  }
  return { adapter, adapterOptions, definition: globalThis.structuredClone(definition) };
}

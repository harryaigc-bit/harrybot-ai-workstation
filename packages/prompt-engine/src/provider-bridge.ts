import type {
  ProviderDefinition,
  ExecutionProvider,
  GenerationExecutionPackage,
  ExecutionAdapter,
} from '@prompt-skills/h3-prompt-director';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { loadDirectorCore, type DirectorCorePublicApi } from './core-loader';

export type WorkspaceProviderCapability = Parameters<
  InstanceType<DirectorCorePublicApi['CapabilityRegistry']>['register']
>[0];
export type WorkspaceProviderResolver = InstanceType<DirectorCorePublicApi['ProviderResolver']>;

export async function createWorkspaceProviderBridge(
  definitions: ProviderDefinition[],
  capabilities: WorkspaceProviderCapability[],
): Promise<{ resolver: WorkspaceProviderResolver }> {
  const core = await loadDirectorCore();
  try {
    const providers = new core.ProviderRegistry();
    const registry = new core.CapabilityRegistry();
    for (const definition of definitions) providers.register(definition);
    for (const capability of capabilities) registry.register(capability);
    return {
      resolver: new core.ProviderResolver(providers, registry, new core.CapabilityValidator()),
    };
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Invalid Provider/capability declaration.',
    );
  }
}

/** Synchronous public provider boundary; an async SDK must not be cast into this contract. */
export async function createWorkspaceExecutionAdapter(
  provider: ExecutionProvider,
  resolver: WorkspaceProviderResolver,
  now?: () => string,
): Promise<ExecutionAdapter> {
  const core = await loadDirectorCore();
  if (!(resolver instanceof core.ProviderResolver))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Execution requires the public ProviderResolver.',
    );
  return new core.DefaultExecutionAdapter(provider, now, resolver);
}

export function resolveWorkspaceProvider(
  resolver: WorkspaceProviderResolver,
  pkg: GenerationExecutionPackage,
  providerId: string,
): ReturnType<WorkspaceProviderResolver['resolveForProvider']> {
  return resolver.resolveForProvider(pkg, providerId);
}

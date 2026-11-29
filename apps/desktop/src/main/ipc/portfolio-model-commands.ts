import { isDeepStrictEqual } from 'node:util';
import { AIModelProfileRepository, AIProviderProfileRepository } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioCommand, PortfolioRequestScope } from '@hairuibo/ipc-contracts';
import type { PersistedPortfolioProduction } from '@hairuibo/portfolio-production';
import {
  PortfolioPromptBindingService,
  PortfolioGenerationService,
  PortfolioExecutionService,
  PortfolioProductionService,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type { PortfolioCommandEnvironment } from './portfolio-command-environment';
export type PortfolioModelCommand = Extract<
  PortfolioCommand,
  { action: 'compile-prompt' | 'create-generation' | 'create-package' }
>;
function unavailable(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_CAPABILITY_UNAVAILABLE,
    'Current model capability is unavailable or changed.',
  );
}
export async function runPortfolioModelCommand(
  env: PortfolioCommandEnvironment,
  request: PortfolioRequestScope,
  command: PortfolioModelCommand,
): Promise<PersistedPortfolioProduction> {
  const { db, guard, registryDb } = env;
  const { projectId, revision } = request;
  const production = new PortfolioProductionService(db);
  const state = production.state(projectId);
  const models = new AIModelProfileRepository(registryDb),
    providers = new AIProviderProfileRepository(registryDb);
  const configured = (): string => {
    const model = models.findById(command.modelProfileId);
    return JSON.stringify([model, model ? providers.findById(model.providerId) : null]);
  };
  const captured = configured();
  const generation =
    command.action === 'create-package'
      ? state.generationSegments.find(
          (item) => item.generationSegmentId === command.generationSegmentId,
        )
      : null;
  const binding =
    command.action === 'create-generation'
      ? state.promptBindings.find((item) => item.id === command.promptBindingId)
      : null;
  const canonical =
    command.action === 'create-generation'
      ? await new PromptWorkspaceRepository(db).load(projectId)
      : null;
  const version = canonical?.state.history.core.versions.find(
    (item) => item.id === binding?.promptVersionId,
  );
  const model =
    command.action === 'compile-prompt'
      ? command.configuration.targetModel
      : (generation?.targetModel ?? version?.modelId);
  const modelVersion =
    command.action === 'compile-prompt'
      ? command.configuration.modelVersion
      : (generation?.modelVersion ??
        canonical?.state.history.origins[version?.id ?? '']?.configuration.modelVersion);
  if (!model || !modelVersion) unavailable();
  const target = await env.execution(command.modelProfileId, model, modelVersion);
  if (target.source === 'bundled_default') unavailable();
  const fence = (): void => {
    guard();
    if (configured() !== captured) unavailable();
  };
  fence();
  if (command.action === 'compile-prompt') {
    const shot = command.shotId ? state.shots.find((item) => item.shotId === command.shotId) : null;
    if (command.shotId && !shot?.coreShotId) unavailable();
    return new PortfolioPromptBindingService(db, fence).compile(
      projectId,
      revision,
      command.segmentId,
      command.configuration,
      new Date().toISOString(),
      { adopt: command.adopt, confirmReplace: command.confirmReplace },
      { targetCapabilityOverride: { profile: target.profile, source: target.source } },
      shot?.coreShotId,
      shot?.shotId,
    );
  }
  if (command.action === 'create-generation')
    return new PortfolioGenerationService(db, fence).create(
      projectId,
      revision,
      command.segmentId,
      command.shotId,
      command.promptBindingId,
      { profile: target.profile, source: target.source },
      command.assetIds,
    );
  const profile = globalThis.structuredClone(target.profile);
  return new PortfolioExecutionService(db, fence, async (pkg) => {
    fence();
    if (
      !isDeepStrictEqual(pkg.capabilityProfile, profile) ||
      pkg.capabilitySource !== target.source ||
      target.resolver.resolveForProvider(pkg, target.providerId).status !== 'compatible'
    )
      unavailable();
  }).create(projectId, revision, command.segmentId, command.shotId, command.generationSegmentId);
}

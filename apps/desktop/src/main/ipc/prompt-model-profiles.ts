import {
  AIModelProfileRepository,
  AIProviderProfileRepository,
  CredentialReferenceRepository,
} from '@hairuibo/database';
import type { DatabaseClient, AIModelProfile, AIProviderProfile } from '@hairuibo/database';
import {
  createDirectorPlanningAdapter,
  loadDirectorCore,
  listWorkspaceModels,
  createWorkspaceProviderBridge,
} from '@hairuibo/prompt-engine';
import type { WorkspaceExecutionPackageInput } from '@hairuibo/prompt-engine';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptExecutionTarget } from './prompt-workspace-dependencies';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
import { createPromptPlanningGateway, supportsPromptProtocol } from './prompt-planning-gateway';
import { readPromptCredential } from './prompt-credential-reader';
import type { PromptCallEvent } from './prompt-call-log';
import { app, net } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import {
  ANTIGRAVITY_PLANNING_MODEL_ID,
  ANTIGRAVITY_PLANNING_PROVIDER_ID,
  CODEX_PLANNING_MODEL_ID,
  CODEX_PLANNING_PROVIDER_ID,
  DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID,
} from '../../shared/prompt-planning';
import { findCodexCommand, launchCodex } from '../agent/codex-rpc';
import { createCodexPlanningAdapter } from '../agent/codex-planning';
import { createHash } from 'node:crypto';
import { listAntigravityPlanningModels, readAntigravityPlanningModels } from '../agent/antigravity-models';
import { createAntigravityPlanningAdapter } from '../agent/antigravity-planning';
import { findGeminiCommand, launchGemini } from '../agent/gemini-rpc';
import { preferredCodexModel } from '../agent/codex-model-preference';

/** M02 remains the source of provider/model/configuration references. */
export function createPromptModelProfiles(
  db: ReturnType<DatabaseClient['getDb']>,
  projectId: string,
): Pick<PromptWorkspaceDependencies, 'planning' | 'execution' | 'modelOptions'> {
  const models = new AIModelProfileRepository(db),
    providers = new AIProviderProfileRepository(db),
    credentials = new CredentialReferenceRepository(db);
  const missing = (): never => {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
      'Selected provider/model/capability configuration is unavailable.',
    );
  };
  const selected = (modelId: string): { model: AIModelProfile; provider: AIProviderProfile } => {
    const model = models.findById(modelId);
    if (!model || !model.enabled) return missing();
    const provider = providers.findById(model.providerId);
    if (!provider || !provider.enabled) return missing();
    return { model, provider };
  };
  return {
    async planning(
      modelId: string,
      signal: AbortSignal,
      onEvent?: (event: PromptCallEvent) => void,
      antigravityModelId?: string,
    ) {
      if (modelId === CODEX_PLANNING_MODEL_ID) {
        const cwd = join(app.getPath('userData'), 'director-planning');
        mkdirSync(cwd, { recursive: true });
        return createCodexPlanningAdapter({
          cwd,
          signal,
          preferredModel: preferredCodexModel(),
          launch: () => launchCodex(process.execPath, cwd, true),
          ...(onEvent ? { onEvent } : {}),
        });
      }
      if (modelId === ANTIGRAVITY_PLANNING_MODEL_ID) {
        const cwd = join(app.getPath('userData'), 'director-planning');
        mkdirSync(cwd, { recursive: true });
        const directory =
          'hairuibo-director-' +
          createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 12);
        return createAntigravityPlanningAdapter({
          cwd,
          signal,
          preferredModel: antigravityModelId?.trim() || DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID,
          launch: () => launchGemini(cwd, directory),
          ...(onEvent ? { onEvent } : {}),
        });
      }
      const { model, provider } = selected(modelId);
      const credential = credentials.findUsableByProviderId(provider.id)[0] ?? null;
      const gateway = createPromptPlanningGateway({
        provider,
        model,
        credential,
        signal,
        fetchImpl: (url, init) => net.fetch(url.toString(), init),
        secret: () => readPromptCredential(credential),
        ...(onEvent ? { onEvent } : {}),
      });
      return createDirectorPlanningAdapter({
        provider,
        model,
        credential,
        gateway,
        projectId,
        nativeStructuredOutput: false,
      });
    },
    async execution(
      modelId: string,
      target: string,
      version: string,
    ): Promise<PromptExecutionTarget> {
      const { model, provider } = selected(modelId);
      const core = await loadDirectorCore();
      const definition = core.createDefaultTargetPlatform().models.get(target);
      if (!definition || definition.version !== version) return missing();
      let declared: unknown;
      try {
        declared = JSON.parse(model.limits ?? '{}');
      } catch {
        return missing();
      }
      if (declared === null || typeof declared !== 'object' || Array.isArray(declared))
        return missing();
      const data = declared as Record<string, unknown>,
        raw = data['videoCapabilityProfile'];
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return missing();
      core.assertNoCredentials(raw);
      const profile = raw as WorkspaceExecutionPackageInput['profile'];
      if (
        profile.targetModelId !== target ||
        profile.modelVersion !== version ||
        !profile.capabilityVersion
      )
        return missing();
      const source = 'host_override' as const;
      const bridge = await createWorkspaceProviderBridge(
        [
          {
            id: provider.id,
            name: provider.displayName,
            capabilityProfile: model.id,
            status: 'active',
          },
        ],
        [
          {
            id: model.id,
            profile,
            modelDefinition: definition,
            source,
            multiSegment: typeof data['multiSegment'] === 'boolean' ? data['multiSegment'] : null,
          },
        ],
      );
      return { profile, definition, source, providerId: provider.id, resolver: bridge.resolver };
    },
    async modelOptions(discoverCliModels) {
      const planning = await Promise.all(
        models.findAllEnabled().map(async (model) => {
          const provider = providers.findById(model.providerId);
          let capability: unknown;
          try {
            capability = JSON.parse(model.capabilities);
          } catch {
            capability = [];
          }
          const text = Array.isArray(capability) && capability.includes('TEXT_GENERATION');
          let configured = provider?.providerMode === 'LOCAL';
          if (!configured && provider?.enabled && supportsPromptProtocol(provider)) {
            try {
              configured = Boolean(
                await readPromptCredential(
                  credentials.findUsableByProviderId(model.providerId)[0] ?? null,
                ),
              );
            } catch {
              configured = false;
            }
          }
          const available = Boolean(
            provider?.enabled &&
            provider.baseUrl &&
            supportsPromptProtocol(provider) &&
            text &&
            configured,
          );
          return {
            id: model.id,
            providerId: model.providerId,
            label: model.displayName,
            available,
            ...(available
              ? {}
              : {
                  reason: 'Provider protocol, text capability or saved credential is unavailable.',
                }),
          };
        }),
      );
      try {
        findCodexCommand(process.execPath);
        planning.push({
          id: CODEX_PLANNING_MODEL_ID,
          providerId: CODEX_PLANNING_PROVIDER_ID,
          label: 'Codex',
          available: true,
        });
      } catch {
        // An absent optional CLI must not prevent existing API profiles from loading.
      }
      let antigravityModels: { id: string; label: string }[] | undefined;
      try {
        findGeminiCommand();
        planning.push({
          id: ANTIGRAVITY_PLANNING_MODEL_ID,
          providerId: ANTIGRAVITY_PLANNING_PROVIDER_ID,
          label: 'Antigravity',
          available: true,
        });
        antigravityModels = [
          ...(discoverCliModels ? await listAntigravityPlanningModels() : readAntigravityPlanningModels()),
        ];
      } catch {
        /* The optional CLI is absent. */
      }
      const targets = await listWorkspaceModels();
      const execution = models.findAllEnabled().map((model) => {
        const provider = providers.findById(model.providerId);
        let value: unknown;
        try {
          value = JSON.parse(model.limits ?? '{}');
        } catch {
          value = null;
        }
        const raw =
          value !== null && typeof value === 'object' && !Array.isArray(value)
            ? (value as Record<string, unknown>)['videoCapabilityProfile']
            : null;
        const profile =
          raw !== null && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : null;
        const targetModel =
          typeof profile?.['targetModelId'] === 'string' ? profile['targetModelId'] : null;
        const modelVersion =
          typeof profile?.['modelVersion'] === 'string' ? profile['modelVersion'] : null;
        const available = Boolean(
          provider?.enabled &&
          targetModel &&
          modelVersion &&
          targets.some(
            (target) =>
              target.definition.id === targetModel &&
              target.definition.version === modelVersion &&
              target.compileAvailable,
          ) &&
          typeof profile?.['maxSingleClipDurationSeconds'] === 'number' &&
          Number.isFinite(profile['maxSingleClipDurationSeconds']) &&
          profile['maxSingleClipDurationSeconds'] > 0,
        );
        return {
          id: model.id,
          providerId: model.providerId,
          label: model.displayName,
          targetModel,
          modelVersion,
          available,
          ...(available
            ? {}
            : { reason: 'Execution model identity or duration capability is unknown.' }),
        };
      });
      return {
        targets,
        planning,
        execution,
        ...(antigravityModels ? { antigravityModels } : {}),
      };
    },
  };
}

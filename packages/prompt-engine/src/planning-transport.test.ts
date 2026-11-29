import { expect, it } from 'vitest';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  AIProviderProfileRepository,
  AIModelProfileRepository,
  CredentialReferenceRepository,
} from '@hairuibo/database';
import { usePromptFactFixture } from './testing/fact-fixture';
import { createDirectorPlanningAdapter } from './index';
import type { AICapabilityGateway } from '@hairuibo/shared-types';

const createAdapter = createDirectorPlanningAdapter;
const fixture = usePromptFactFixture();

it('uses real M02 profile/credential references and the canonical executeTask gateway for the Core PRIMARY stage', async () => {
  expect(createAdapter).toBeTypeOf('function');
  const registry = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: join(fixture.root, 'registry'),
  });
  registry.connect();
  try {
    const db = registry.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY)).errors,
    ).toEqual([]);
    const provider = new AIProviderProfileRepository(db).create({
      providerType: 'CUSTOM',
      name: 'fixture-provider',
      displayName: 'test-only',
      providerMode: 'CLOUD',
    });
    const model = new AIModelProfileRepository(db).create({
      providerId: provider.id,
      modelId: 'opaque-vendor-model',
      displayName: 'fixture-model',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
      supportsStructuredOutput: true,
      contextWindow: 32000,
      maxOutputTokens: 12000,
    });
    const credential = new CredentialReferenceRepository(db).create({
      providerId: provider.id,
      credentialType: 'API_KEY',
      credentialRef: 'opaque-os-secure-store-handle',
      status: 'VERIFIED',
    });
    const observed: unknown[] = [];
    const gateway: AICapabilityGateway = {
      name: 'canonical-test-only',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
      executeTask: async (task: string, request: unknown) => {
        observed.push({ task, request });
        return {
          warnings: [],
          providerTraceId: null,
          modelProfileId: model.id,
          providerMetadata: null,
          data: {
            response: {
              data: { schemaVersion: 'model-semantic-test/1' },
              usage: { output_tokens: 4 },
            },
          },
        };
      },
    };
    const adapter = await createAdapter({
      provider,
      model,
      credential,
      projectId: fixture.projectId,
      gateway,
    });
    const response = await adapter.generate({
      purpose: 'director_plan',
      systemPrompt: 'Core-owned PRIMARY schema',
      prompt: 'source facts',
      responseFormat: 'json',
      metadata: { stage: 'semantic_envelope' },
    });
    expect(response.data).toEqual({ schemaVersion: 'model-semantic-test/1' });
    expect(observed[0]).toMatchObject({
      task: 'PROMPT_GENERATION',
      request: {
        projectId: fixture.projectId,
        data: {
          providerProfileId: provider.id,
          modelProfileId: model.id,
          request: { metadata: { stage: 'semantic_envelope' } },
        },
      },
    });
    expect(JSON.stringify(adapter.capabilities)).not.toMatch(/credential|secure-store|api_key/i);
    expect(adapter.capabilities?.modelId).toBe('opaque-vendor-model');
    expect(adapter.capabilities?.contextWindow).toBe(32000);
    await expect(
      createAdapter({ provider, model, credential: null, projectId: fixture.projectId, gateway }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0012' });
    // a key that is saved but not tested yet is usable; a rejected or expired one is not
    await expect(
      createAdapter({
        provider,
        model,
        credential: { ...credential, status: 'PENDING' },
        projectId: fixture.projectId,
        gateway,
      }),
    ).resolves.toBeTruthy();
    for (const status of ['INVALID', 'EXPIRED'] as const) {
      await expect(
        createAdapter({
          provider,
          model,
          credential: { ...credential, status },
          projectId: fixture.projectId,
          gateway,
        }),
      ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0012' });
    }
    await expect(
      createAdapter({
        provider: { ...provider, enabled: false },
        model,
        credential,
        projectId: fixture.projectId,
        gateway,
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0006' });
  } finally {
    registry.disconnect();
  }
});

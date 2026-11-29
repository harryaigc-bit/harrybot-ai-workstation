import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  AIProviderProfileRepository,
  AIModelProfileRepository,
} from '@hairuibo/database';
import { loadDirectorCore, createWorkspaceProviderBridge } from '@hairuibo/prompt-engine';
import { PortfolioProductionService } from '@hairuibo/portfolio-production';
import type { PortfolioCommand } from '@hairuibo/ipc-contracts';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { seedGenerationPortfolio } from '../../../../../packages/portfolio-production/tests/production-generation-fixture.mjs';
import { PortfolioMainService } from './portfolio-main-service';
import type { PortfolioActiveSession } from './portfolio-session-guard';
const fixture = useWorkspaceFixture();
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Fixture source is missing.');
  return value;
}
async function prepare() {
  const seeded = await seedGenerationPortfolio(fixture);
  const registry = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: join(fixture.root, 'registry'),
  });
  registry.connect();
  expect(
    new MigrationRunner().run(registry.getDb(), getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY))
      .errors,
  ).toEqual([]);
  const provider = new AIProviderProfileRepository(registry.getDb()).create({
    providerType: 'CUSTOM',
    name: 'm10-local-test-profile',
    displayName: '本地能力合同测试',
    providerMode: 'LOCAL',
  });
  const profile = {
    ...seeded.target.profile,
    capabilityVersion: 'm10-main-host-test/1',
    maxSingleClipDurationSeconds: 8,
  };
  const models = new AIModelProfileRepository(registry.getDb());
  const model = models.create({
    providerId: provider.id,
    modelId: 'minimax_h3',
    displayName: 'H3合同测试',
    capabilities: ['VIDEO_GENERATION'],
    limits: JSON.stringify({ videoCapabilityProfile: profile }),
  });
  const core = await loadDirectorCore();
  const definition = required(core.createDefaultTargetPlatform().models.get('minimax_h3'));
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
        source: 'host_override',
        multiSegment: true,
      },
    ],
  );
  let current: PortfolioActiveSession | null = {
    projectId: fixture.projectId,
    sessionId: 'model-native-session',
    readOnly: false,
  };
  let release: () => void = () => undefined;
  let paused = false;
  const deps = {
    db: fixture.db,
    registryDb: registry.getDb(),
    projectRoot: fixture.root,
    current: () => current,
    execution: async () => {
      if (paused)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return {
        profile,
        definition,
        source: 'host_override' as const,
        providerId: provider.id,
        resolver: bridge.resolver,
      };
    },
  };
  const shot = required(seeded.saved.state.shots[0]);
  const scope = {
    projectId: fixture.projectId,
    sessionId: 'model-native-session',
    requestId: randomUUID(),
    revision: seeded.saved.revision,
  };
  const selection = {
    workId: shot.workId,
    actOrEpisodeId: shot.actOrEpisodeId,
    segmentId: shot.segmentId,
    shotId: shot.shotId,
  };
  return {
    ...seeded,
    registry,
    models,
    model,
    service: new PortfolioMainService(deps),
    scope,
    selection,
    pause() {
      paused = true;
    },
    resume() {
      release();
    },
    close() {
      current = null;
    },
  };
}
it('real Main compiles accepted facts with host capability, binds generation and validates the exact immutable package through the public Provider resolver', async () => {
  const f = await prepare();
  try {
    const canonical = required(await f.prompts.load(fixture.projectId));
    let saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      command: {
        action: 'compile-prompt',
        ...f.selection,
        configuration: canonical.state.configuration,
        modelProfileId: f.model.id,
        adopt: false,
      },
    });
    const prompt = required(saved.state.promptBindings.at(-1));
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: {
        action: 'create-generation',
        ...f.selection,
        promptBindingId: prompt.id,
        modelProfileId: f.model.id,
        assetIds: [],
      },
    });
    const generation = required(saved.state.generationSegments[0]);
    expect(saved.state.generationSegments.every((item) => item.durationSeconds <= 8)).toBe(true);
    saved = await f.service.run('hairuibo:portfolio:mutate', {
      ...f.scope,
      revision: saved.revision,
      command: {
        action: 'create-package',
        ...f.selection,
        generationSegmentId: generation.generationSegmentId,
        modelProfileId: f.model.id,
      },
    });
    const binding = required(saved.state.packageBindings[0]);
    const archive = required(await f.prompts.load(fixture.projectId));
    const pkg = required(
      archive.state.executionPackages.find((item) => item.id === binding.executionPackageId),
    );
    expect(pkg.capabilitySource).toBe('host_override');
    expect(pkg.capabilityProfile.capabilityVersion).toBe('m10-main-host-test/1');
    expect(archive.state.director).toEqual(canonical.state.director);
    expect(
      archive.state.history.core.versions.slice(0, canonical.state.history.core.versions.length),
    ).toEqual(canonical.state.history.core.versions);
    expect(saved.state.segments[0]?.durationSeconds).toBe(600);
    expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
  } finally {
    f.registry.disconnect();
  }
}, 120000);
it.each(['close', 'configuration'] as const)(
  'late %s while awaiting model selection publishes neither a new Prompt Version nor a production binding',
  async (operation) => {
    const f = await prepare();
    try {
      const canonical = required(await f.prompts.load(fixture.projectId));
      const before = new PortfolioProductionService(fixture.db).repository.load(fixture.projectId);
      f.pause();
      const command: PortfolioCommand = {
        action: 'compile-prompt',
        ...f.selection,
        configuration: canonical.state.configuration,
        modelProfileId: f.model.id,
      };
      const pending = f.service.run('hairuibo:portfolio:mutate', { ...f.scope, command });
      // Execution selection starts synchronously for compile; no planner or transport is called.
      if (operation === 'close') f.close();
      else f.models.update(f.model.id, { enabled: false });
      f.resume();
      await expect(pending).rejects.toMatchObject({
        code: operation === 'close' ? 'HAIRUIBO_PTF_E_0008' : 'HAIRUIBO_PTF_E_0010',
      });
      expect(await f.prompts.load(fixture.projectId)).toEqual(canonical);
      expect(new PortfolioProductionService(fixture.db).repository.load(fixture.projectId)).toEqual(
        before,
      );
    } finally {
      f.registry.disconnect();
    }
  },
  120000,
);

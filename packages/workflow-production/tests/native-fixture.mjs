import { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRepository, ProjectManifestService } from '@hairuibo/project-core';
import { seedGenerationPortfolio } from '../../portfolio-production/tests/production-generation-fixture.mjs';
import {
  PortfolioGenerationService,
  PortfolioExecutionService,
  PortfolioProductionService,
  PortfolioPromptBindingService,
  PortfolioDirectorService,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { populatedState } from '../../prompt-workspace/tests/populated-state.mjs';
import { fixtureBase } from '../../prompt-workspace/src/testing/fixture-base.ts';

export function useWorkflowFixture() {
  const base = fixtureBase('m11/native-source-fixtures');
  let root, client, projectId, otherId;
  beforeEach(() => {
    mkdirSync(base, { recursive: true });
    root = mkdtempSync(join(base, 'native-'));
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    assert.deepEqual(
      new MigrationRunner().run(client.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT))
        .errors,
      [],
    );
    const projects = new ProjectRepository(client.getDb());
    const project = projects.create({
      name: 'M11原生契约测试项目',
      type: 'MOVIE',
      storagePath: root,
    });
    projectId = project.id;
    otherId = projects.create({ name: '隔离测试项目', type: 'SHORT_DRAMA', storagePath: root }).id;
    const manifests = new ProjectManifestService();
    manifests.writeManifest(root, manifests.createManifestFromProject(project));
  });
  afterEach(() => {
    client.disconnect();
    assert.ok(resolve(root).startsWith(resolve(base) + sep));
    rmSync(root, { recursive: true, force: true });
  });
  return {
    get root() {
      return root;
    },
    get projectId() {
      return projectId;
    },
    get otherId() {
      return otherId;
    },
    get db() {
      return client.getDb();
    },
    draft() {
      return {
        schemaVersion: 'hairuibo-prompt-workspace/1',
        projectId,
        configuration: {
          professionalLevel: 'director',
          tokenMode: 'balanced',
          generationMode: 't2v',
          targetModel: 'minimax_h3',
          modelVersion: 'h3',
          outputMode: 'hairuibo_native_h3',
        },
        input: { kind: 'NATURAL_LANGUAGE', text: '原生测试：收起手机' },
        controls: {},
        selection: { characters: [], assets: [] },
        context: null,
        director: null,
        history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
        executionPackages: [],
      };
    },
  };
}
/** Uses actual sealed services/Core contracts with explicit deterministic test_override provenance. */
async function seedDrama(fixture) {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'SHORT_DRAMA', '原生短剧测试作品');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一集',
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    300,
  );
  const prompts = new PromptWorkspaceRepository(fixture.db);
  const canonical = await prompts.save(fixture.projectId, await populatedState(fixture.draft()), 0);
  const segmentId = saved.state.segments[0].id;
  saved = await new PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    saved.revision,
    segmentId,
  );
  const service = new PortfolioPromptBindingService(fixture.db);
  saved = await service.bind(
    fixture.projectId,
    saved.revision,
    segmentId,
    canonical.state.history.core.versions[0].id,
  );
  const core = await loadDirectorCore();
  const platform = core.createDefaultTargetPlatform();
  const profile = {
    ...platform.capabilities.get('minimax_h3'),
    capabilityVersion:
      canonical.state.history.core.versions[0].legacyVersion.capability.capabilityProfileVersion,
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  return {
    production,
    saved,
    prompts,
    canonical,
    service,
    versions: canonical.state.history.core.versions,
    core,
    platform,
    target: { profile, source: 'test_override' },
  };
}
export async function prepareWorkflowSource(fixture, { multiUnit = false, kind = 'MOVIE' } = {}) {
  const seeded =
    kind === 'MOVIE' ? await seedGenerationPortfolio(fixture) : await seedDrama(fixture);
  const shot = seeded.saved.state.shots[0];
  const target = multiUnit
    ? { ...seeded.target, profile: { ...seeded.target.profile, maxSingleClipDurationSeconds: 2 } }
    : seeded.target;
  let saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    seeded.saved.state.promptBindings[0].id,
    target,
  );
  const execution = new PortfolioExecutionService(fixture.db);
  for (const generation of saved.state.generationSegments) {
    saved = await execution.create(
      fixture.projectId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
    );
    const binding = saved.state.packageBindings.at(-1);
    saved = await execution.adopt(
      fixture.projectId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
      binding.id,
    );
  }
  return {
    ...seeded,
    saved,
    shot,
    target,
    selection: {
      projectId: fixture.projectId,
      workId: shot.workId,
      actOrEpisodeId: shot.actOrEpisodeId,
      mode: 'DIVISION',
    },
  };
}

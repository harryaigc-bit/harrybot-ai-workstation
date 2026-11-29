import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PortfolioShotService,
  PortfolioDirectorService,
  PortfolioProductionService,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import {
  loadDirectorCore,
  compileWorkspaceModel,
  createWorkspaceExecutionHandoff,
} from '@hairuibo/prompt-engine';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
import { portfolioDirectorFixture } from './director-fixture.mjs';
const fixture = useWorkspaceFixture();
test('Director artifact import does not duplicate an identical Shot previously imported through the public Shot service', async () => {
  const { saved } = await seedPromptPortfolio(fixture);
  const segmentId = saved.state.segments[0].id;
  const imported = await new PortfolioShotService(fixture.db).importDirector(
    fixture.projectId,
    saved.revision,
    segmentId,
  );
  const service = new PortfolioDirectorService(fixture.db);
  const next = await service.importAccepted(fixture.projectId, imported.revision, segmentId);
  assert.deepEqual(next.state.shots, imported.state.shots);
  assert.equal((await service.history(fixture.projectId, segmentId)).length, 1);
});
test('long imported Director Shot facts pass through existing model compiler and capability-bound generation handoff without replacing the business segment', async () => {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '能力分段验证');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    61,
  );
  const director = await portfolioDirectorFixture(fixture.projectId, 61);
  const prompts = new PromptWorkspaceRepository(fixture.db);
  await prompts.save(
    fixture.projectId,
    {
      ...fixture.draft(),
      configuration: director.context.configuration,
      context: director.context,
      director,
    },
    0,
  );
  const next = await new PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
  );
  const core = await loadDirectorCore();
  const profile = {
    ...core.createDefaultTargetPlatform().capabilities.get('minimax_h3'),
    capabilityVersion: 'm10-test-confirmed-h3/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  const source = core.directorIRHash(director.planning.directorIR);
  let count = 0;
  let duration = 0;
  for (const shot of next.state.shots) {
    const compiled = await compileWorkspaceModel({
      director,
      selection: director.context.configuration,
      shotId: shot.coreShotId,
      createdAt: '2026-10-10T00:00:00.000Z',
      adapterOptions: { targetCapabilityOverride: { profile, source: 'test_override' } },
    });
    const handoff = await createWorkspaceExecutionHandoff(
      compiled.version,
      profile.maxSingleClipDurationSeconds,
    );
    assert.equal(core.validateGenerationPlanningHandoff(handoff).valid, true);
    assert.ok(handoff.plan.segments.length > 1);
    for (const segment of handoff.plan.segments) {
      assert.ok(segment.duration <= profile.maxSingleClipDurationSeconds);
      duration += segment.duration;
      count += 1;
    }
  }
  assert.ok(count > 2);
  assert.ok(Math.abs(duration - 61) < 1e-9);
  assert.equal(core.directorIRHash(director.planning.directorIR), source);
  assert.deepEqual(production.repository.load(fixture.projectId), next);
});

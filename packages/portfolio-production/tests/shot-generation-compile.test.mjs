import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import {
  PortfolioProductionService,
  PortfolioDirectorService,
  PortfolioPromptBindingService,
  PortfolioGenerationService,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { portfolioDirectorFixture } from './director-fixture.mjs';
const fixture = useWorkspaceFixture();
test('public per-Shot compilation and generation select the second actual Core Shot without replanning or changing accepted Director facts', async () => {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '多镜头编译');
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
    90,
  );
  const director = await portfolioDirectorFixture(fixture.projectId, 90);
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
  const before = await prompts.load(fixture.projectId);
  saved = await new PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
  );
  const shot = saved.state.shots[1];
  const core = await loadDirectorCore();
  const profile = {
    ...core.createDefaultTargetPlatform().capabilities.get('minimax_h3'),
    maxSingleClipDurationSeconds: 15,
    capabilityVersion: 'm10-shot-test/1',
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  saved = await new PortfolioPromptBindingService(fixture.db).compile(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    director.context.configuration,
    '2026-10-10T00:00:00.000Z',
    {},
    { targetCapabilityOverride: { profile, source: 'test_override' } },
    shot.coreShotId,
  );
  const canonical = await prompts.load(fixture.projectId);
  assert.equal(canonical.state.history.core.versions[0].shotId, shot.coreShotId);
  assert.notEqual(canonical.state.history.core.versions[0].shotId, saved.state.shots[0].coreShotId);
  assert.deepEqual(canonical.state.director, before.state.director);
  assert.deepEqual(canonical.state.context, before.state.context);
  saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    saved.state.promptBindings[0].id,
    { profile, source: 'test_override' },
  );
  assert.ok(saved.state.generationSegments.length > 1);
  assert.ok(saved.state.generationSegments.every((item) => item.shotId === shot.shotId));
  assert.equal(saved.state.segments[0].durationSeconds, 90);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
async function prepare() {
  const seeded = await seedPromptPortfolio(fixture);
  const segmentId = seeded.saved.state.segments[0].id;
  let saved = await new api.PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    seeded.saved.revision,
    segmentId,
  );
  saved = await seeded.service.bind(
    fixture.projectId,
    saved.revision,
    segmentId,
    seeded.versions[0].id,
  );
  const core = await loadDirectorCore();
  const platform = core.createDefaultTargetPlatform();
  const profile = {
    ...platform.capabilities.get('minimax_h3'),
    capabilityVersion: seeded.versions[0].legacyVersion.capability.capabilityProfileVersion,
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  return {
    ...seeded,
    saved,
    segmentId,
    core,
    platform,
    target: { profile, source: 'test_override' },
  };
}
test('real capability-bounded H3 generation bindings retain stable scoped UUIDs, exact Core IDs order duration and immutable plan on reload', async () => {
  const { saved, segmentId, target, production, canonical, prompts } = await prepare();
  const service = new api.PortfolioGenerationService(fixture.db);
  const shot = saved.state.shots[0];
  const binding = saved.state.promptBindings[0];
  const next = await service.create(
    fixture.projectId,
    saved.revision,
    segmentId,
    shot.shotId,
    binding.id,
    target,
  );
  const plan = (await service.plans(fixture.projectId, shot.shotId))[0];
  assert.ok(next.state.generationSegments.length > 1);
  assert.equal(next.state.segments[0].durationSeconds, 600);
  assert.equal(plan.promptVersionId, binding.promptVersionId);
  assert.deepEqual(plan.target, target);
  assert.deepEqual(
    next.state.generationSegments.map((item) => item.coreGenerationSegmentId),
    plan.handoff.plan.segments.map((item) => item.id),
  );
  for (const [order, item] of next.state.generationSegments.entries()) {
    assert.equal(item.order, order);
    assert.equal(item.shotId, shot.shotId);
    assert.equal(item.generationPlanId, plan.id);
    assert.equal(item.capabilityLimitSeconds, 15);
    assert.equal(item.capabilityVersion, target.profile.capabilityVersion);
    assert.equal(item.capabilitySource, 'test_override');
    assert.ok(item.durationSeconds <= 15);
    assert.notEqual(item.generationSegmentId, item.coreGenerationSegmentId);
  }
  assert.ok(
    Math.abs(
      next.state.generationSegments.reduce((total, item) => total + item.durationSeconds, 0) - 61,
    ) < 1e-9,
  );
  assert.deepEqual(
    await service.create(
      fixture.projectId,
      next.revision,
      segmentId,
      shot.shotId,
      binding.id,
      target,
    ),
    next,
  );
  assert.deepEqual(
    await new api.PortfolioGenerationService(fixture.db).plans(fixture.projectId, shot.shotId),
    [plan],
  );
  assert.deepEqual(production.repository.load(fixture.projectId), next);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
test('changing capability duration and target recompiles accepted facts and preserves old generation plan IDs and unbounded business duration', async () => {
  const {
    saved,
    segmentId,
    target,
    core,
    platform,
    service: promptService,
    canonical,
    prompts,
  } = await prepare();
  const service = new api.PortfolioGenerationService(fixture.db);
  const shot = saved.state.shots[0];
  let next = await service.create(
    fixture.projectId,
    saved.revision,
    segmentId,
    shot.shotId,
    saved.state.promptBindings[0].id,
    target,
  );
  const first = structuredClone(next.state.generationSegments);
  const otherLimit = {
    profile: {
      ...target.profile,
      capabilityVersion: 'm10-generation-test-h3/2',
      maxSingleClipDurationSeconds: 8,
    },
    source: 'test_override',
  };
  next = await promptService.compile(
    fixture.projectId,
    next.revision,
    segmentId,
    canonical.state.configuration,
    '2026-10-10T00:00:00.000Z',
    { adopt: false },
    { targetCapabilityOverride: otherLimit },
    shot.coreShotId,
  );
  next = await service.create(
    fixture.projectId,
    next.revision,
    segmentId,
    shot.shotId,
    next.state.promptBindings.at(-1).id,
    otherLimit,
  );
  assert.deepEqual(next.state.generationSegments.slice(0, first.length), first);
  const definition = platform.models.get('seedance_2_0');
  const profile = {
    ...platform.capabilities.get(definition.id),
    capabilityVersion: 'm10-generation-test-seedance/1',
    maxSingleClipDurationSeconds: 24,
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  const fingerprint = core.directorIRHash(canonical.state.director);
  next = await promptService.compile(
    fixture.projectId,
    next.revision,
    segmentId,
    {
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode,
      generationMode: 't2v',
    },
    '2026-10-10T00:00:00.000Z',
    { adopt: false },
    { targetCapabilityOverride: { profile, source: 'test_override' } },
    shot.coreShotId,
  );
  next = await service.create(
    fixture.projectId,
    next.revision,
    segmentId,
    shot.shotId,
    next.state.promptBindings.at(-1).id,
    { profile, source: 'test_override' },
  );
  assert.deepEqual(
    new Set(next.state.generationSegments.map((item) => item.capabilityLimitSeconds)),
    new Set([8, 15, 24]),
  );
  assert.deepEqual(
    new Set(next.state.generationSegments.map((item) => item.targetModel)),
    new Set(['minimax_h3', 'seedance_2_0']),
  );
  assert.equal((await service.plans(fixture.projectId, shot.shotId)).length, 3);
  assert.equal(next.state.segments[0].durationSeconds, 600);
  assert.equal(
    core.directorIRHash((await prompts.load(fixture.projectId)).state.director),
    fingerprint,
  );
});
test('unknown or wrong target capability, stale Prompt, foreign Shot/binding/assets and late guard cannot create partial generation records', async () => {
  const { saved, segmentId, target, production } = await prepare();
  const service = new api.PortfolioGenerationService(fixture.db);
  const shot = saved.state.shots[0],
    binding = saved.state.promptBindings[0];
  for (const invalid of [
    { profile: { ...target.profile, maxSingleClipDurationSeconds: null }, source: 'test_override' },
    { profile: { ...target.profile, targetModelId: 'seedance_2_0' }, source: 'test_override' },
    { profile: { ...target.profile, apiKey: 'forbidden' }, source: 'test_override' },
  ])
    await assert.rejects(
      service.create(
        fixture.projectId,
        saved.revision,
        segmentId,
        shot.shotId,
        binding.id,
        invalid,
      ),
    );
  await assert.rejects(
    service.create(fixture.projectId, saved.revision, segmentId, randomUUID(), binding.id, target),
  );
  await assert.rejects(
    service.create(fixture.projectId, saved.revision, segmentId, shot.shotId, randomUUID(), target),
  );
  await assert.rejects(
    service.create(fixture.projectId, saved.revision, segmentId, shot.shotId, binding.id, target, [
      randomUUID(),
    ]),
  );
  await assert.rejects(
    new api.PortfolioGenerationService(fixture.db, () => {
      throw new Error('session replaced');
    }).create(fixture.projectId, saved.revision, segmentId, shot.shotId, binding.id, target),
    /session replaced/,
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.equal((await service.plans(fixture.projectId, shot.shotId)).length, 0);
  const changed = structuredClone(saved.state);
  changed.promptBindings[0].stale = true;
  const stale = production.repository.save(fixture.projectId, changed, saved.revision);
  await assert.rejects(
    service.create(fixture.projectId, stale.revision, segmentId, shot.shotId, binding.id, target),
  );
});

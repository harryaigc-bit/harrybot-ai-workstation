import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createWorkspaceProviderBridge } from '@hairuibo/prompt-engine';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
async function prepare() {
  const seeded = await seedGenerationPortfolio(fixture);
  const shot = seeded.saved.state.shots[0];
  const saved = await new api.PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    seeded.saved.state.promptBindings[0].id,
    seeded.target,
  );
  return {
    ...seeded,
    saved,
    shot,
    generation: saved.state.generationSegments[0],
    canonical: await seeded.prompts.load(fixture.projectId),
  };
}
test('execution package creation uses the exact stored Core handoff Version and capability, preserving immutable history and separate adoption on reload', async () => {
  const { saved, shot, generation, canonical, prompts, target } = await prepare();
  const service = new api.PortfolioExecutionService(fixture.db);
  let next = await service.create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const first = next.state.packageBindings[0];
  let archive = await prompts.load(fixture.projectId);
  const pkg = archive.state.executionPackages.find((item) => item.id === first.executionPackageId);
  assert.equal(pkg.segmentId, generation.coreGenerationSegmentId);
  assert.equal(pkg.promptVersion.id, first.promptVersionId);
  assert.equal(pkg.shotId, shot.coreShotId);
  assert.equal(pkg.capabilityProfile.capabilityVersion, target.profile.capabilityVersion);
  assert.equal(pkg.capabilitySource, 'test_override');
  assert.equal(pkg.duration, generation.durationSeconds);
  assert.deepEqual(archive.state.history, canonical.state.history);
  assert.deepEqual(
    archive.state.executionPackages.slice(0, canonical.state.executionPackages.length),
    canonical.state.executionPackages,
  );
  next = await service.create(
    fixture.projectId,
    next.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const second = next.state.packageBindings[1];
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.executionPackageId, second.executionPackageId);
  next = await service.adopt(
    fixture.projectId,
    next.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
    first.id,
  );
  await assert.rejects(
    service.adopt(
      fixture.projectId,
      next.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
      second.id,
    ),
  );
  next = await service.adopt(
    fixture.projectId,
    next.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
    second.id,
    true,
  );
  assert.equal(next.state.generationSegments[0].adoptedPackageBindingId, second.id);
  archive = await prompts.load(fixture.projectId);
  assert.deepEqual(
    archive.state.executionPackages.find((item) => item.id === pkg.id),
    pkg,
  );
  const view = await new api.PortfolioExecutionService(fixture.db).view(
    fixture.projectId,
    shot.segmentId,
  );
  assert.equal(view.packages.length, 2);
  assert.equal(view.packages.find((item) => item.binding.id === first.id).adopted, false);
  assert.equal(view.packages.find((item) => item.binding.id === second.id).adopted, true);
  assert.equal(next.state.segments[0].durationSeconds, 600);
  assert.equal(
    JSON.stringify(next.state).includes(canonical.state.history.core.versions[1].prompt),
    false,
  );
});
test('foreign or invalid GenerationSegment, Shot or Prompt source and stale generation cannot create an execution package', async () => {
  const { saved, shot, generation, production, prompts, canonical } = await prepare();
  const service = new api.PortfolioExecutionService(fixture.db);
  for (const scope of [
    [shot.segmentId, shot.shotId, randomUUID()],
    [saved.state.segments[1].id, shot.shotId, generation.generationSegmentId],
    [shot.segmentId, randomUUID(), generation.generationSegmentId],
  ])
    await assert.rejects(service.create(fixture.projectId, saved.revision, ...scope));
  await assert.rejects(
    service.create(
      fixture.otherId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
    ),
  );
  const original = fixture.db
    .prepare('SELECT workspace_json FROM t_prompt_workspace WHERE project_id=?')
    .get(fixture.projectId).workspace_json;
  const missingVersion = JSON.parse(original);
  missingVersion.history.core.versions = missingVersion.history.core.versions.filter(
    (item) => item.id !== saved.state.promptBindings[0].promptVersionId,
  );
  fixture.db
    .prepare('UPDATE t_prompt_workspace SET workspace_json=? WHERE project_id=?')
    .run(JSON.stringify(missingVersion), fixture.projectId);
  try {
    await assert.rejects(
      service.create(
        fixture.projectId,
        saved.revision,
        shot.segmentId,
        shot.shotId,
        generation.generationSegmentId,
      ),
    );
    assert.deepEqual(production.repository.load(fixture.projectId), saved);
  } finally {
    fixture.db
      .prepare('UPDATE t_prompt_workspace SET workspace_json=? WHERE project_id=?')
      .run(original, fixture.projectId);
  }
  const stale = structuredClone(saved.state);
  stale.generationSegments[0].status = 'STALE';
  const next = production.repository.save(fixture.projectId, stale, saved.revision);
  await assert.rejects(
    service.create(
      fixture.projectId,
      next.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
    ),
  );
  assert.deepEqual(production.repository.load(fixture.projectId), next);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
test('final guard rejection after the Portfolio write rolls back canonical package and business binding together', async () => {
  const { saved, shot, generation, production, prompts, canonical } = await prepare();
  let calls = 0;
  const service = new api.PortfolioExecutionService(fixture.db, () => {
    if (++calls === 2) throw new Error('late session rejection');
  });
  await assert.rejects(
    service.create(
      fixture.projectId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
    ),
    /late session rejection/,
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
test('the existing Provider public resolver validates the prepared package and incompatibility prevents publication', async () => {
  const { saved, shot, generation, target, platform, production, prompts, canonical } =
    await prepare();
  const bridge = await createWorkspaceProviderBridge(
    [
      {
        id: 'm10-test-provider',
        name: 'Local test metadata',
        capabilityProfile: 'm10-test-profile',
        status: 'active',
      },
    ],
    [
      {
        id: 'm10-test-profile',
        profile: target.profile,
        modelDefinition: platform.models.get('minimax_h3'),
        source: 'test_override',
        multiSegment: true,
      },
    ],
  );
  let validated = false;
  const service = new api.PortfolioExecutionService(fixture.db, undefined, async (pkg) => {
    assert.equal(bridge.resolver.resolveForProvider(pkg, 'm10-test-provider').status, 'compatible');
    validated = true;
    throw new Error('provider validation rejected publication');
  });
  await assert.rejects(
    service.create(
      fixture.projectId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
    ),
    /provider validation rejected/,
  );
  assert.equal(validated, true);
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});

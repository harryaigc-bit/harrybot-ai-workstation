import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PortfolioGenerationService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
test('persistent generation bindings must exactly match their scoped immutable handoff capability source and order', async () => {
  const { saved, target, segmentId, production } = await seedGenerationPortfolio(fixture);
  const service = new PortfolioGenerationService(fixture.db);
  const next = await service.create(
    fixture.projectId,
    saved.revision,
    segmentId,
    saved.state.shots[0].shotId,
    saved.state.promptBindings[0].id,
    target,
  );
  for (const patch of [
    { durationSeconds: 1 },
    { order: 99 },
    { capabilityLimitSeconds: 24 },
    { capabilitySource: 'made-up-source' },
    { modelVersion: 'different' },
  ]) {
    const state = structuredClone(next.state);
    Object.assign(state.generationSegments[0], patch);
    assert.throws(() => production.repository.save(fixture.projectId, state, next.revision));
    assert.deepEqual(production.repository.load(fixture.projectId), next);
  }
  const forged = structuredClone(next.state);
  forged.generationSegments.push({
    ...structuredClone(forged.generationSegments[0]),
    generationSegmentId: randomUUID(),
    generationPlanId: randomUUID(),
  });
  assert.throws(() => production.repository.save(fixture.projectId, forged, next.revision));
});
test('unknown capability provenance and final-guard canonical revision change cannot publish generation plans', async () => {
  const { saved, target, segmentId, production, prompts, canonical } =
    await seedGenerationPortfolio(fixture);
  const shotId = saved.state.shots[0].shotId,
    bindingId = saved.state.promptBindings[0].id;
  await assert.rejects(
    new PortfolioGenerationService(fixture.db).create(
      fixture.projectId,
      saved.revision,
      segmentId,
      shotId,
      bindingId,
      { ...target, source: 'made-up-source' },
    ),
  );
  let calls = 0;
  const service = new PortfolioGenerationService(fixture.db, () => {
    if (++calls === 3)
      fixture.db
        .prepare('UPDATE t_prompt_workspace SET revision=revision+1 WHERE project_id=?')
        .run(fixture.projectId);
  });
  await assert.rejects(
    service.create(fixture.projectId, saved.revision, segmentId, shotId, bindingId, target),
    { code: 'HAIRUIBO_PTF_E_0005' },
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
  assert.equal(
    (await new PortfolioGenerationService(fixture.db).plans(fixture.projectId, shotId)).length,
    0,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { StoryCloneContributor } from '@hairuibo/story-engine';
import { ProjectDuplicateService } from '@hairuibo/project-core';
import { PromptWorkspaceLifecycleContributor } from '@hairuibo/prompt-workspace';
import {
  PortfolioGenerationService,
  PortfolioExecutionService,
  PortfolioProductionRepository,
  PortfolioProductionLifecycleContributor,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
async function prepare() {
  const seeded = await seedGenerationPortfolio(fixture);
  const shot = seeded.saved.state.shots[0];
  const saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    seeded.saved.state.promptBindings[0].id,
    seeded.target,
  );
  return {
    ...seeded,
    shot,
    saved,
    generation: saved.state.generationSegments[0],
    canonical: await seeded.prompts.load(fixture.projectId),
  };
}
test('an asynchronous CAS race retains peer production facts and publishes no canonical execution package', async () => {
  const { saved, shot, generation, production, prompts, canonical } = await prepare();
  let release, notify;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const entered = new Promise((resolve) => {
    notify = resolve;
  });
  const service = new PortfolioExecutionService(fixture.db, undefined, async () => {
    notify();
    await held;
  });
  const pending = service.create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const rejection = assert.rejects(pending, { code: 'HAIRUIBO_PTF_E_0005' });
  await entered;
  const peer = production.createSegment(
    fixture.projectId,
    saved.revision,
    shot.actOrEpisodeId,
    120,
  );
  release();
  await rejection;
  assert.deepEqual(production.repository.load(fixture.projectId), peer);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
test('package adoption rejects another generation scope, missing binding and stale revision without moving either adoption', async () => {
  const { saved, shot, generation, production } = await prepare();
  const service = new PortfolioExecutionService(fixture.db);
  const next = await service.create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const binding = next.state.packageBindings[0];
  await assert.rejects(
    service.adopt(
      fixture.projectId,
      next.revision,
      shot.segmentId,
      shot.shotId,
      next.state.generationSegments[1].generationSegmentId,
      binding.id,
    ),
  );
  await assert.rejects(
    service.adopt(
      fixture.projectId,
      next.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
      randomUUID(),
    ),
  );
  await assert.rejects(
    service.adopt(
      fixture.projectId,
      next.revision - 1,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
      binding.id,
    ),
  );
  assert.deepEqual(production.repository.load(fixture.projectId), next);
});
test('actual clone retains immutable canonical package and remaps adopted binding/generation references as stale history', async () => {
  const { saved, shot, generation } = await prepare();
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  const service = new PortfolioExecutionService(fixture.db);
  let next = await service.create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  next = await service.adopt(
    fixture.projectId,
    next.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
    next.state.packageBindings[0].id,
  );
  const original = (await service.view(fixture.projectId, shot.segmentId)).packages[0];
  const lifecycle = new ProjectDuplicateService();
  for (const owner of [
    new StoryCloneContributor(),
    new PromptWorkspaceLifecycleContributor(),
    new PortfolioProductionLifecycleContributor(),
  ])
    lifecycle.registerCloneContributor(owner);
  const result = await lifecycle.duplicate({
    sourceProjectId: fixture.projectId,
    sourceProjectRoot: fixture.root,
    targetParent: join(fixture.root, 'clones'),
  });
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: result.projectRoot,
  });
  client.connect();
  try {
    const copied = new PortfolioProductionRepository(client.getDb()).load(result.projectId);
    const view = (
      await new PortfolioExecutionService(client.getDb()).view(
        result.projectId,
        copied.state.segments[0].id,
      )
    ).packages[0];
    assert.notEqual(view.binding.id, original.binding.id);
    assert.equal(view.binding.executionPackageId, original.binding.executionPackageId);
    assert.equal(view.binding.status, 'STALE');
    assert.equal(view.sourceGap, false);
    assert.equal(view.adopted, true);
    assert.deepEqual(view.package, original.package);
    assert.equal(copied.state.generationSegments[0].adoptedPackageBindingId, view.binding.id);
    assert.deepEqual(client.getDb().pragma('foreign_key_check'), []);
    assert.equal(client.getDb().pragma('integrity_check', { simple: true }), 'ok');
  } finally {
    client.disconnect();
  }
});

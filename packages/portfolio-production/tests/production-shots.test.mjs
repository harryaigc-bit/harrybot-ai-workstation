import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
import { seedCharacterPortfolio } from './production-character-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();

test('persistent active Shot order rejects duplicates and gaps without changing the accepted revision', () => {
  const { saved, production } = seedCharacterPortfolio(fixture);
  const service = new api.PortfolioShotService(fixture.db);
  const segmentId = saved.state.segments[0].id;
  let next = service.create(fixture.projectId, saved.revision, segmentId, '第一镜头');
  next = service.create(fixture.projectId, next.revision, segmentId, '第二镜头');
  for (const order of [0, 2]) {
    const invalid = structuredClone(next.state);
    invalid.shots[1].order = order;
    assert.throws(() => production.repository.save(fixture.projectId, invalid, next.revision));
    assert.deepEqual(production.repository.load(fixture.projectId), next);
  }
});
test('accepted public Director creates stable segment-owned Shot instances once, retaining source provenance and immutable Core archive', async () => {
  const { saved, prompts, canonical } = await seedPromptPortfolio(fixture);
  const service = new api.PortfolioShotService(fixture.db);
  const segmentId = saved.state.segments[0].id;
  const imported = await service.importDirector(fixture.projectId, saved.revision, segmentId);
  const source = canonical.state.director.planning.directorIR.scenes.flatMap(
    (scene) => scene.shots,
  );
  assert.equal(imported.state.shots.length, source.length);
  assert.ok(source.length > 0);
  assert.deepEqual(
    imported.state.shots.map((item) => item.coreShotId),
    source.map((item) => item.id),
  );
  assert.ok(
    imported.state.shots.every(
      (item) => item.segmentId === segmentId && item.provenance.sourceId === item.coreShotId,
    ),
  );
  assert.equal(imported.state.segments[0].durationSeconds, 600);
  const repeat = await service.importDirector(fixture.projectId, imported.revision, segmentId);
  assert.deepEqual(repeat, imported);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
  assert.deepEqual(
    new api.PortfolioShotService(fixture.db)
      .view(fixture.projectId, segmentId)
      .shots.map((item) => item.shot),
    imported.state.shots,
  );
});
test('allowed Shot edits preserve Core identity, source metadata and canonical facts; asset and Prompt bindings remain references', async () => {
  const {
    saved,
    canonical,
    service: promptService,
    versions,
    prompts,
  } = await seedPromptPortfolio(fixture);
  const service = new api.PortfolioShotService(fixture.db);
  let next = await service.importDirector(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
  );
  const shot = next.state.shots[0];
  next = service.edit(fixture.projectId, next.revision, shot.segmentId, shot.shotId, {
    label: '人工镜头名称',
    notes: '保留人工安排',
    manualConfirmed: true,
  });
  assert.deepEqual(next.state.shots[0].provenance, shot.provenance);
  assert.equal(next.state.shots[0].coreShotId, shot.coreShotId);
  next = await promptService.bind(fixture.projectId, next.revision, shot.segmentId, versions[0].id);
  next = await service.bindPrompt(
    fixture.projectId,
    next.revision,
    shot.segmentId,
    shot.shotId,
    next.state.promptBindings[0].id,
  );
  assert.equal(next.state.shotPromptBindings[0].shotId, shot.shotId);
  assert.equal(next.state.shots[0].adoptedShotPromptBindingId, next.state.shotPromptBindings[0].id);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
  assert.throws(() =>
    service.edit(fixture.projectId, next.revision, shot.segmentId, shot.shotId, {
      coreShotId: 'overwrite',
    }),
  );
});
test('manual Shot creation, exact reordering, delete/reopen/restore preserve stable IDs and provenance', () => {
  const { saved, face } = seedCharacterPortfolio(fixture);
  const service = new api.PortfolioShotService(fixture.db);
  const segmentId = saved.state.segments[0].id;
  let next = service.create(fixture.projectId, saved.revision, segmentId, '人工建立镜头');
  const first = next.state.shots[0];
  next = service.create(fixture.projectId, next.revision, segmentId, '第二个镜头');
  const second = next.state.shots[1];
  next = service.edit(fixture.projectId, next.revision, segmentId, first.shotId, {
    linkedAssetIds: [face.id],
  });
  next = service.reorder(fixture.projectId, next.revision, segmentId, [
    second.shotId,
    first.shotId,
  ]);
  assert.deepEqual(
    service.view(fixture.projectId, segmentId).shots.map((item) => item.shot.shotId),
    [second.shotId, first.shotId],
  );
  next = service.remove(fixture.projectId, next.revision, segmentId, first.shotId);
  assert.equal(service.view(fixture.projectId, segmentId).shots.length, 1);
  assert.equal(next.state.shots.find((item) => item.shotId === first.shotId).state, 'ARCHIVED');
  next = new api.PortfolioShotService(fixture.db).restore(
    fixture.projectId,
    next.revision,
    segmentId,
    first.shotId,
  );
  const restored = next.state.shots.find((item) => item.shotId === first.shotId);
  assert.deepEqual(restored.provenance, first.provenance);
  assert.deepEqual(restored.linkedAssetIds, [face.id]);
  assert.equal(restored.state, 'ACTIVE');
  assert.equal(restored.order, 1);
});
test('foreign segment/Shot/assets, invalid ordering and stale revision never retarget or partially modify Shot facts', () => {
  const { saved, production } = seedCharacterPortfolio(fixture);
  const service = new api.PortfolioShotService(fixture.db);
  const next = service.create(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    '镜头',
  );
  const shot = next.state.shots[0];
  assert.throws(() =>
    service.edit(fixture.projectId, next.revision, saved.state.segments[1].id, shot.shotId, {
      notes: 'wrong parent',
    }),
  );
  assert.throws(() =>
    service.edit(fixture.projectId, next.revision, shot.segmentId, shot.shotId, {
      linkedAssetIds: [randomUUID()],
    }),
  );
  assert.throws(() =>
    service.reorder(fixture.projectId, next.revision, shot.segmentId, [shot.shotId, shot.shotId]),
  );
  assert.throws(() => service.reorder(fixture.projectId, next.revision, shot.segmentId, []));
  assert.throws(
    () => service.create(fixture.projectId, next.revision - 1, shot.segmentId, '冲突'),
    { code: 'HAIRUIBO_PTF_E_0005' },
  );
  assert.deepEqual(production.repository.load(fixture.projectId), next);
});

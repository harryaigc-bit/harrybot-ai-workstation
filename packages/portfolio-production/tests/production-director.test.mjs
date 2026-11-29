import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { portfolioDirectorFixture } from './director-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
test('a canonical source revision change inside the final publication guard rolls back both owners and creates no Director artifact', async () => {
  const { saved, production, canonical, prompts } = await seed(61);
  let calls = 0;
  const service = new api.PortfolioDirectorService(fixture.db, () => {
    calls += 1;
    if (calls === 3)
      fixture.db
        .prepare('UPDATE t_prompt_workspace SET revision=revision+1 WHERE project_id=?')
        .run(fixture.projectId);
  });
  await assert.rejects(
    service.importAccepted(fixture.projectId, saved.revision, saved.state.segments[0].id),
    { code: 'HAIRUIBO_PTF_E_0005' },
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.equal(
    (
      await new api.PortfolioDirectorService(fixture.db).history(
        fixture.projectId,
        saved.state.segments[0].id,
      )
    ).length,
    0,
  );
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
async function seed(duration) {
  const production = new api.PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '长段作品');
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
    duration,
  );
  const director = await portfolioDirectorFixture(fixture.projectId, duration);
  const prompts = new PromptWorkspaceRepository(fixture.db);
  await prompts.save(
    fixture.projectId,
    {
      ...fixture.draft(),
      configuration: director.context.configuration,
      input: director.context.input,
      context: director.context,
      director,
    },
    0,
  );
  const canonical = await prompts.load(fixture.projectId);
  return { production, saved, prompts, canonical };
}
for (const duration of [61, 90, 300])
  test(`accepted ${duration}s neutral Director imports multiple Shot instances and immutable revision without replacing business segment`, async () => {
    const { saved, canonical, prompts } = await seed(duration);
    const service = new api.PortfolioDirectorService(fixture.db);
    const segmentId = saved.state.segments[0].id;
    const next = await service.importAccepted(fixture.projectId, saved.revision, segmentId);
    assert.equal(next.state.segments.length, 1);
    assert.equal(next.state.segments[0].id, segmentId);
    assert.equal(next.state.segments[0].durationSeconds, duration);
    assert.equal(next.state.shots.length, 2);
    const history = await service.history(fixture.projectId, segmentId);
    assert.equal(history.length, 1);
    assert.deepEqual(history[0].director, canonical.state.director);
    assert.equal(history[0].sourceSegmentRevision, 1);
    assert.equal(
      history[0].directorIRVersion,
      canonical.state.director.planning.directorIR.irVersion,
    );
    assert.ok(next.state.shots.every((shot) => shot.directorRevisionId === history[0].id));
    assert.deepEqual(
      await service.importAccepted(fixture.projectId, next.revision, segmentId),
      next,
    );
    assert.deepEqual(await prompts.load(fixture.projectId), canonical);
    assert.deepEqual(
      await new api.PortfolioDirectorService(fixture.db).history(fixture.projectId, segmentId),
      history,
    );
  });
test('replan appends a new immutable revision and preserves confirmed local Shot identity fields assets and order', async () => {
  const { saved, canonical, prompts } = await seed(90);
  const service = new api.PortfolioDirectorService(fixture.db);
  const segmentId = saved.state.segments[0].id;
  let next = await service.importAccepted(fixture.projectId, saved.revision, segmentId);
  const shots = new api.PortfolioShotService(fixture.db);
  next = shots.edit(fixture.projectId, next.revision, segmentId, next.state.shots[0].shotId, {
    label: '人工确认',
    notes: '保留安排',
    manualConfirmed: true,
  });
  next = shots.reorder(
    fixture.projectId,
    next.revision,
    segmentId,
    next.state.shots.map((shot) => shot.shotId).reverse(),
  );
  const old = structuredClone(next.state.shots);
  const second = await portfolioDirectorFixture(fixture.projectId, 90, 2);
  await prompts.save(
    fixture.projectId,
    { ...canonical.state, context: second.context, director: second },
    canonical.revision,
  );
  next = await service.importAccepted(fixture.projectId, next.revision, segmentId);
  assert.deepEqual(next.state.shots.slice(0, old.length), old);
  assert.equal(next.state.shots.length, 4);
  const history = await service.history(fixture.projectId, segmentId);
  assert.deepEqual(
    history.map((item) => item.revision),
    [1, 2],
  );
  assert.notEqual(history[0].fingerprint, history[1].fingerprint);
  assert.equal(next.state.segments[0].durationSeconds, 90);
});
test('missing source, foreign parent, stale revision and late session rejection cannot partially publish Director revisions', async () => {
  const { saved, production } = await seed(61);
  const segmentId = saved.state.segments[0].id;
  const service = new api.PortfolioDirectorService(fixture.db, () => {
    throw new Error('session replaced');
  });
  await assert.rejects(
    service.importAccepted(fixture.projectId, saved.revision, segmentId),
    /session replaced/,
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.equal((await service.history(fixture.projectId, segmentId)).length, 0);
  await assert.rejects(
    new api.PortfolioDirectorService(fixture.db).importAccepted(
      fixture.projectId,
      saved.revision,
      randomUUID(),
    ),
  );
  await assert.rejects(
    new api.PortfolioDirectorService(fixture.db).importAccepted(
      fixture.projectId,
      saved.revision - 1,
      segmentId,
    ),
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});

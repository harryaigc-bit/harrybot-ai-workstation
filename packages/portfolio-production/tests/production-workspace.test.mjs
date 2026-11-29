import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
const api = await import('@hairuibo/portfolio-production');
const domain = await import('@hairuibo/portfolio-domain');
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
const fixture = useWorkspaceFixture();
function setup(kind = 'MOVIE') {
  const production = new api.PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, kind, '工作区作品');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '单元',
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
  const state = domain.createPortfolioWorkspace(
    fixture.projectId,
    saved.state.works[0].id,
    saved.state.divisions[0].id,
  );
  return { production, saved, state, repo: new api.PortfolioWorkspaceRepository(fixture.db) };
}
test('A03 root provides separate workspace persistence and restores U1/U2/U3 navigation without changing business data', () => {
  const { production, saved, state, repo } = setup();
  Object.assign(state, {
    route: 'PRODUCTION',
    platform: 'MOVIE',
    selectedSegmentId: saved.state.segments[1].id,
    selectedNodeId: saved.state.nodes[1].id,
    scrollTop: 420,
    timelineScrollLeft: 210,
    timelineScale: 2.35,
    managementOpen: true,
    expandedPanels: ['PROMPT', 'CHARACTER'],
  });
  const result = repo.save(fixture.projectId, state, 0);
  for (const scale of [0.49, 8.01, NaN]) {
    assert.throws(() =>
      repo.save(fixture.projectId, { ...state, timelineScale: scale }, result.revision),
    );
  }
  assert.deepEqual(repo.load(fixture.projectId, state.workId, state.actOrEpisodeId), result);
  const fresh = new api.PortfolioWorkspaceRepository(fixture.db);
  assert.deepEqual(fresh.load(fixture.projectId, state.workId, state.actOrEpisodeId), result);
  const root = domain.createPortfolioWorkspace(fixture.projectId);
  root.route = 'WORK_LIST';
  root.platform = 'SHORT_DRAMA';
  fresh.save(fixture.projectId, root, 0);
  assert.equal(fresh.load(fixture.projectId).state.platform, 'SHORT_DRAMA');
  assert.deepEqual(fresh.load(fixture.projectId, state.workId, state.actOrEpisodeId), result);
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
  assert.ok(!JSON.stringify(result.state).includes('durationSeconds'));
  assert.ok(!JSON.stringify(result.state).includes('promptText'));
});
test('multiple work/division contexts remain isolated and save rejects foreign selection/unknown business fields', () => {
  const { production, saved, state, repo } = setup('SHORT_DRAMA');
  let next = production.createWork(fixture.projectId, saved.revision, 'MOVIE', '另一个作品');
  next = production.createDivision(
    fixture.projectId,
    next.revision,
    next.state.works[1].id,
    '另一幕',
  );
  next = production.createSegment(
    fixture.projectId,
    next.revision,
    next.state.divisions[1].id,
    1200,
  );
  state.platform = 'SHORT_DRAMA';
  state.route = 'PRODUCTION';
  state.selectedSegmentId = saved.state.segments[0].id;
  repo.save(fixture.projectId, state, 0);
  const other = domain.createPortfolioWorkspace(
    fixture.projectId,
    next.state.works[1].id,
    next.state.divisions[1].id,
  );
  other.platform = 'MOVIE';
  other.route = 'PRODUCTION';
  other.selectedSegmentId = next.state.segments[2].id;
  repo.save(fixture.projectId, other, 0);
  assert.equal(
    repo.load(fixture.projectId, state.workId, state.actOrEpisodeId).state.selectedSegmentId,
    state.selectedSegmentId,
  );
  assert.throws(
    () => repo.save(fixture.projectId, { ...state, selectedSegmentId: other.selectedSegmentId }, 1),
    { code: 'HAIRUIBO_PTF_E_0003' },
  );
  assert.throws(() => repo.save(fixture.projectId, { ...state, workId: randomUUID() }, 0));
  assert.throws(() => repo.save(fixture.otherId, state, 0), { code: 'HAIRUIBO_PTF_E_0002' });
  assert.throws(() => repo.save(fixture.projectId, { ...state, promptText: 'forbidden' }, 1));
});
test('business restores first, archived selection falls back to adjacent gap, deleted node clears and scrolling clamps', () => {
  const { production, saved, state, repo } = setup();
  state.route = 'PRODUCTION';
  state.selectedSegmentId = saved.state.segments[0].id;
  state.selectedNodeId = saved.state.nodes[1].id;
  state.scrollTop = 99999;
  state.timelineScrollLeft = 99999;
  repo.save(fixture.projectId, state, 0);
  const next = production.deleteNode(fixture.projectId, saved.revision, state.selectedNodeId);
  const restored = repo.load(fixture.projectId, state.workId, state.actOrEpisodeId, {
    maxScrollTop: 500,
    maxTimelineScrollLeft: 300,
  });
  assert.equal(restored.state.selectedNodeId, null);
  assert.equal(
    restored.state.selectedSegmentId,
    next.state.segments.find((item) => item.state === 'ACTIVE').id,
  );
  assert.equal(restored.state.scrollTop, 500);
  assert.equal(restored.state.timelineScrollLeft, 300);
  assert.equal(restored.revision, 1);
});
test('workspace revision and caller guard rejection never partially modify business or navigation', () => {
  const { production, saved, state, repo } = setup();
  const stored = repo.save(fixture.projectId, state, 0);
  assert.throws(() => repo.save(fixture.projectId, state, 0), { code: 'HAIRUIBO_PTF_E_0005' });
  assert.throws(
    () =>
      repo.save(fixture.projectId, { ...state, scrollTop: 9 }, 1, () => {
        throw new Error('closed');
      }),
    /closed/,
  );
  assert.deepEqual(repo.load(fixture.projectId, state.workId, state.actOrEpisodeId), stored);
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});
test('business edit draft survives navigation and new repository separately from workspace selections', () => {
  const { saved, state, repo } = setup();
  repo.save(fixture.projectId, state, 0);
  const drafts = new api.PortfolioDraftRepository(fixture.db);
  const draft = {
    schemaVersion: 'hairuibo-portfolio-draft/1',
    projectId: fixture.projectId,
    workId: state.workId,
    actOrEpisodeId: state.actOrEpisodeId,
    segmentId: saved.state.segments[0].id,
    durationSeconds: 330,
  };
  const stored = drafts.save(fixture.projectId, draft, 0);
  assert.deepEqual(
    new api.PortfolioDraftRepository(fixture.db).load(fixture.projectId, draft.segmentId),
    stored,
  );
  assert.deepEqual(repo.load(fixture.projectId, state.workId, state.actOrEpisodeId).state, state);
  assert.throws(() => drafts.save(fixture.projectId, { ...draft, promptText: 'forbidden' }, 1));
  assert.throws(() => drafts.save(fixture.projectId, { ...draft, durationSeconds: -1 }, 1));
  assert.throws(() => drafts.save(fixture.projectId, { ...draft, segmentId: randomUUID() }, 0));
  assert.deepEqual(drafts.load(fixture.projectId, draft.segmentId), stored);
});

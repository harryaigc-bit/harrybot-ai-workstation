import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { StoryService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
const persisted = () => new api.PortfolioProductionRepository(fixture.db).load(fixture.projectId);
function production(kind = 'MOVIE', duration = 600) {
  const service = new api.PortfolioProductionService(fixture.db);
  let saved = service.createWork(fixture.projectId, 0, kind, '真实来源作品');
  const work = saved.state.works[0];
  saved = service.createDivision(fixture.projectId, saved.revision, work.id, '第一单元');
  const division = saved.state.divisions[0];
  saved = service.createSegment(fixture.projectId, saved.revision, division.id, duration);
  return { service, saved, work, division };
}
test('A02 exposes real public persistence/service and additive migration', () => {
  assert.equal(typeof api.PortfolioProductionRepository, 'function');
  assert.equal(typeof api.PortfolioProductionService, 'function');
  assert.ok(
    fixture.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='t_portfolio_production'",
      )
      .get(),
  );
});
test('real movie Act and long node-bound segment persist through a new repository', () => {
  const { saved, work, division } = production();
  assert.equal(division.kind, 'ACT');
  assert.equal(saved.state.segments[0].durationSeconds, 600);
  assert.equal(
    new StoryService(fixture.db).getStory(work.id, fixture.projectId).title,
    '真实来源作品',
  );
  assert.equal(
    new StoryService(fixture.db).getAct(division.id, fixture.projectId).storyId,
    work.id,
  );
  assert.deepEqual(persisted(), saved);
  assert.equal(fixture.db.prepare('SELECT count(*) AS n FROM t_prompt_workspace').get().n, 0);
});
test('short-drama Episode is explicit and never changes canonical Project type or Prompt profile', () => {
  const { saved, division } = production('SHORT_DRAMA', 1200);
  assert.equal(division.kind, 'EPISODE');
  assert.equal(saved.state.segments[0].durationSeconds, 1200);
  assert.equal(
    fixture.db.prepare('SELECT type FROM t_project WHERE id=?').get(fixture.projectId).type,
    'MOVIE',
  );
  assert.equal(fixture.db.prepare('SELECT count(*) AS n FROM t_prompt_workspace').get().n, 0);
});
test('append segments extends tail only and survives exact reload', () => {
  const { service, saved, division } = production('MOVIE', 90);
  const original = structuredClone(saved.state.nodes);
  const next = service.createSegment(fixture.projectId, saved.revision, division.id, 300);
  assert.deepEqual(next.state.nodes.slice(0, 2), original);
  assert.deepEqual(
    next.state.segments.map((segment) => segment.durationSeconds),
    [90, 300],
  );
  assert.equal(next.state.timelines[0].totalDurationSeconds, 390);
  assert.deepEqual(persisted(), next);
});
test('delete archives business history and creates an empty valid adjacent gap', () => {
  const { service, saved } = production();
  const old = saved.state.segments[0];
  const next = service.deleteSegment(fixture.projectId, saved.revision, old.id, true);
  assert.equal(next.state.segments.find((segment) => segment.id === old.id).state, 'ARCHIVED');
  const active = next.state.segments.find((segment) => segment.state === 'ACTIVE');
  assert.notEqual(active.id, old.id);
  assert.deepEqual(active.previousSegmentIds, [old.id]);
  assert.equal(active.durationSeconds, 600);
  assert.deepEqual(persisted(), next);
});
test('prepared commit captures data, checks CAS inside transaction and rolls back on a caller rejection', () => {
  const { saved } = production();
  const repo = new api.PortfolioProductionRepository(fixture.db);
  const next = structuredClone(saved.state);
  next.timelines[0].displayScale = 1.6;
  const commit = repo.prepareSave(fixture.projectId, next, saved.revision);
  next.timelines[0].displayScale = 0.6;
  assert.throws(
    () =>
      commit(() => {
        throw new Error('session closed');
      }),
    /session closed/,
  );
  assert.deepEqual(persisted(), saved);
  const result = commit();
  assert.equal(result.state.timelines[0].displayScale, 1.6);
  assert.throws(() => commit(), { code: 'HAIRUIBO_PTF_E_0005' });
  assert.deepEqual(persisted(), result);
});
test('a cross-project canonical Story cannot be smuggled into matching internal IDs', () => {
  const { saved } = production();
  const story = new StoryService(fixture.db).createStory({
    projectId: fixture.otherId,
    title: 'foreign',
  });
  const next = structuredClone(saved.state);
  next.works.push({ id: story.id, projectId: fixture.projectId, kind: 'MOVIE' });
  assert.throws(
    () =>
      new api.PortfolioProductionRepository(fixture.db).save(
        fixture.projectId,
        next,
        saved.revision,
      ),
    { code: 'HAIRUIBO_PTF_E_0002' },
  );
  assert.deepEqual(persisted(), saved);
});
test('malformed node, parent and work creation never partially write canonical sources', () => {
  const { service, saved } = production();
  const count = fixture.db.prepare('SELECT count(*) AS n FROM t_story').get().n;
  assert.throws(() => service.createWork(fixture.projectId, saved.revision, 'bad', 'invalid'));
  assert.equal(fixture.db.prepare('SELECT count(*) AS n FROM t_story').get().n, count);
  assert.throws(
    () => service.createDivision(fixture.projectId, saved.revision, randomUUID(), 'foreign'),
    { code: 'HAIRUIBO_PTF_E_0003' },
  );
  assert.deepEqual(persisted(), saved);
  assert.deepEqual(fixture.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(fixture.db.prepare('PRAGMA integrity_check').get(), { integrity_check: 'ok' });
});

test('repository refuses dropping stored nodes/segments', () => {
  const { saved } = production();
  const repo = new api.PortfolioProductionRepository(fixture.db);
  const empty = structuredClone(saved.state);
  empty.nodes = [];
  empty.segments = [];
  empty.timelines = [];
  assert.throws(() => repo.save(fixture.projectId, empty, saved.revision), {
    code: 'HAIRUIBO_PTF_E_0004',
  });
  assert.deepEqual(persisted(), saved);
});

test('even a valid internal graph cannot silently retarget an existing timeline to another division', () => {
  const { service, saved, work } = production();
  const next = service.createDivision(fixture.projectId, saved.revision, work.id, '第二幕');
  const changed = structuredClone(next.state);
  const division = changed.divisions[1];
  for (const row of [...changed.timelines, ...changed.nodes, ...changed.segments])
    row.actOrEpisodeId = division.id;
  assert.throws(() => service.repository.save(fixture.projectId, changed, next.revision), {
    code: 'HAIRUIBO_PTF_E_0004',
  });
  assert.deepEqual(persisted(), next);
});

test('node editing ripples later segments and display settings preserve timing and reject invalid labels', () => {
  const { service, saved, division } = production('MOVIE', 300);
  let next = service.createSegment(fixture.projectId, saved.revision, division.id, 600);
  const middle = next.state.nodes[1];
  next = service.editNode(fixture.projectId, next.revision, middle.id, {
    timeSeconds: 360,
    label: '十二字符以内',
  });
  assert.deepEqual(
    next.state.segments.map((item) => item.durationSeconds),
    [360, 600],
  );
  const original = structuredClone(next.state.nodes);
  next = service.setTimelineSettings(fixture.projectId, next.revision, next.state.timelines[0].id, {
    totalDurationSeconds: 1200,
    displayScale: 0.6,
  });
  assert.deepEqual(next.state.nodes, original);
  assert.throws(() =>
    service.editNode(fixture.projectId, next.revision, middle.id, { timeSeconds: 2.9 }),
  );
  assert.throws(() =>
    service.editNode(fixture.projectId, next.revision, middle.id, {
      label: '一二三四五六七八九十一二三',
    }),
  );
  assert.throws(() =>
    service.setTimelineSettings(fixture.projectId, next.revision, next.state.timelines[0].id, {
      totalDurationSeconds: 899,
    }),
  );
  assert.deepEqual(persisted(), next);
});

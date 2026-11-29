import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StoryService } from '@hairuibo/story-engine';
import { PortfolioStructureSync, PortfolioProductionService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
const fixture = useWorkspaceFixture();
function setup() {
  const service = new PortfolioProductionService(fixture.db);
  let saved = service.createWork(fixture.projectId, 0, 'MOVIE', '电影');
  saved = service.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  saved = service.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  return { service, saved };
}

test('duration edits ripple later active boundaries atomically, preserving other durations, identities and archives', () => {
  const { service, saved } = setup();
  let current = service.addNode(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    90,
    '第二段',
  );
  const second = current.state.segments.find((item) => item.state === 'ACTIVE' && item.order === 1);
  current = service.addNode(fixture.projectId, current.revision, second.id, 95, '第三段');
  const active = () =>
    current.state.segments
      .filter((item) => item.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
  const ids = active().map((item) => item.id);
  const archive = current.state.segments.filter((item) => item.state === 'ARCHIVED');
  const sourceRevisions = active().map((item) => item.sourceRevision);
  current = service.resizeSegment(fixture.projectId, current.revision, ids[0], 180);
  assert.deepEqual(
    active().map((item) => item.durationSeconds),
    [180, 5, 505],
  );
  assert.deepEqual(
    active().map((item) => item.sourceRevision),
    [sourceRevisions[0] + 1, ...sourceRevisions.slice(1)],
  );
  current = service.resizeSegment(fixture.projectId, current.revision, ids[1], 12.34);
  current = service.resizeSegment(fixture.projectId, current.revision, ids[2], 5);
  assert.deepEqual(
    active().map((item) => item.id),
    ids,
  );
  assert.deepEqual(
    active().map((item) => item.durationSeconds),
    [180, 12.3, 5],
  );
  assert.deepEqual(
    current.state.nodes
      .filter((item) => item.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order)
      .map((item) => item.timeSeconds),
    [0, 180, 192.3, 197.3],
  );
  assert.equal(current.state.timelines[0].totalDurationSeconds, 197.3);
  assert.deepEqual(
    current.state.segments.filter((item) => item.state === 'ARCHIVED'),
    archive,
  );
  assert.deepEqual(service.repository.load(fixture.projectId), current);
  for (const duration of [0, 4.9, -5, NaN, Infinity, 1e20]) {
    assert.throws(() =>
      service.resizeSegment(fixture.projectId, current.revision, ids[0], duration),
    );
    assert.deepEqual(service.repository.load(fixture.projectId), current);
  }
  assert.throws(() => service.resizeSegment(fixture.projectId, current.revision - 1, ids[0], 20));
  assert.throws(() =>
    service.resizeSegment(fixture.projectId, current.revision, archive[0].id, 20),
  );
  assert.deepEqual(service.repository.load(fixture.projectId), current);
});
test('insert and delete timeline node archive source gaps and preserve exact order/duration/history', () => {
  const { service, saved } = setup();
  const original = saved.state.segments[0];
  let next = service.addNode(fixture.projectId, saved.revision, original.id, 240, '转折');
  assert.equal(next.state.segments.find((item) => item.id === original.id).state, 'ARCHIVED');
  assert.deepEqual(
    next.state.segments
      .filter((item) => item.state === 'ACTIVE')
      .map((item) => item.durationSeconds),
    [240, 360],
  );
  const active = next.state.segments.filter((item) => item.state === 'ACTIVE');
  assert.ok(active.every((item) => item.previousSegmentIds.includes(original.id)));
  const node = next.state.nodes.find((item) => item.label === '转折');
  next = service.deleteNode(fixture.projectId, next.revision, node.id);
  assert.equal(next.state.nodes.find((item) => item.id === node.id).state, 'ARCHIVED');
  const merged = next.state.segments.filter((item) => item.state === 'ACTIVE');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].durationSeconds, 600);
  assert.deepEqual(
    merged[0].previousSegmentIds,
    active.map((item) => item.id),
  );
  assert.equal(next.state.timelines[0].totalDurationSeconds, 600);
  assert.deepEqual(service.repository.load(fixture.projectId), next);
});
test('two required boundary nodes cannot be deleted and invalid insert rolls back', () => {
  const { service, saved } = setup();
  assert.throws(() =>
    service.deleteNode(fixture.projectId, saved.revision, saved.state.nodes[0].id),
  );
  assert.throws(() =>
    service.addNode(fixture.projectId, saved.revision, saved.state.segments[0].id, 0, 'invalid'),
  );
  assert.throws(() =>
    service.addNode(fixture.projectId, saved.revision, saved.state.segments[0].id, 601, 'invalid'),
  );
  assert.deepEqual(service.repository.load(fixture.projectId), saved);
});

test('movie scenes follow the outline across sequences and own independent timelines alongside existing act production', () => {
  const { db, projectId } = fixture;
  const { service, saved } = setup();
  const act = saved.state.divisions[0];
  const stories = new StoryService(db);
  const scenes = [];
  for (const name of ['甲', '乙']) {
    const sequence = stories.createSequence({ projectId, actId: act.id, title: name });
    for (const number of [1, 2])
      scenes.push(
        stories.createScene({ projectId, sequenceId: sequence.id, title: name + number }),
      );
  }
  const sync = new PortfolioStructureSync(db);
  const projected = sync.view(projectId);
  assert.deepEqual(
    projected.state.divisions.slice(1).map((scene) => [scene.id, scene.parentActId]),
    scenes.map((scene) => [scene.id, act.id]),
  );
  assert.equal(service.repository.load(projectId).revision, saved.revision);
  let current = sync.reconcile(projectId);
  assert.equal(sync.reconcile(projectId).revision, current.revision);
  current = service.createSegment(projectId, current.revision, scenes[0].id, 12);
  current = service.createSegment(projectId, current.revision, scenes[1].id, 30);
  assert.deepEqual(
    current.state.timelines.map((t) => [t.actOrEpisodeId, t.totalDurationSeconds]),
    [
      [act.id, 600],
      [scenes[0].id, 12],
      [scenes[1].id, 30],
    ],
  );
  assert.deepEqual(sync.reconcile(projectId), current);
  stories.deleteScene(scenes[0].id, projectId);
  const archived = sync.reconcile(projectId);
  assert.ok(archived.state.divisions.find((d) => d.id === scenes[0].id).detachedAt);
  assert.deepEqual(archived.state.timelines, current.state.timelines);
});

test('archives child scene titles with the act and reactivates original identities on restoration', () => {
  const { db, projectId } = fixture;
  const { service, saved } = setup();
  const act = saved.state.divisions[0];
  const stories = new StoryService(db),
    sync = new PortfolioStructureSync(db);
  const seq = stories.createSequence({ projectId, actId: act.id, title: '序列' });
  const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '百日红纸' });
  const current = sync.reconcile(projectId);
  const produced = service.createSegment(projectId, current.revision, scene.id, 15);
  assert.ok(sync.detach(projectId, act.id, '入局'));
  const archived = service.repository.load(projectId);
  assert.deepEqual(
    archived.state.divisions.map((d) => d.detachedTitle),
    ['入局', '百日红纸'],
  );
  db.exec('SAVEPOINT remove_outline');
  stories.deleteAct(act.id, projectId);
  assert.deepEqual(stories.listActs(act.workId).records, []);
  assert.deepEqual(sync.reconcile(projectId).state, archived.state);
  db.exec('ROLLBACK TO remove_outline');
  db.exec('RELEASE remove_outline');
  const restored = sync.reconcile(projectId);
  assert.deepEqual(restored.state, produced.state);
  assert.equal(sync.reconcile(projectId).revision, restored.revision);
});

test('the start timestamp is fixed and a rejected edit leaves production intact', () => {
  const { service, saved } = setup(),
    node = saved.state.nodes[0];
  assert.throws(() =>
    service.editNode(fixture.projectId, saved.revision, node.id, { timeSeconds: 5 }),
  );
  assert.deepEqual(service.repository.load(fixture.projectId), saved);
  const renamed = service.editNode(fixture.projectId, saved.revision, node.id, {
    label: '开场',
    timeSeconds: 0,
  });
  assert.equal(renamed.state.nodes[0].timeSeconds, 0);
  assert.equal(renamed.state.nodes[0].label, '开场');
});

test('new segments, split points and node edits persist tenth-second durations without floating tails', () => {
  const { service, saved } = setup();
  const division = saved.state.divisions[0].id;
  let current = service.createSegment(fixture.projectId, saved.revision, division, 10.26);
  assert.equal(current.state.segments.at(-1).durationSeconds, 10.3);
  assert.equal(current.state.nodes.at(-1).timeSeconds, 610.3);
  current = service.addNode(
    fixture.projectId,
    current.revision,
    current.state.segments.at(-1).id,
    605.16,
    '分点',
  );
  assert.deepEqual(
    current.state.segments.filter((s) => s.state === 'ACTIVE').map((s) => s.durationSeconds),
    [600, 5.2, 5.1],
  );
  const middle = current.state.nodes.find((n) => n.label === '分点');
  current = service.editNode(fixture.projectId, current.revision, middle.id, {
    timeSeconds: 605.14,
  });
  assert.equal(current.state.nodes.find((n) => n.id === middle.id).timeSeconds, 605.1);
  assert.deepEqual(
    current.state.segments.filter((s) => s.state === 'ACTIVE').map((s) => s.durationSeconds),
    [600, 5.1, 5.1],
  );
  assert.throws(() => service.createSegment(fixture.projectId, current.revision, division, 0.01));
  assert.deepEqual(service.repository.load(fixture.projectId), current);
});

test('legacy active timing is rounded on reconciliation, retains archived facts and is idempotent', () => {
  const { service, saved } = setup();
  let current = service.addNode(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    240,
    '分点',
  );
  const legacy = structuredClone(current.state);
  const middle = legacy.nodes.find((n) => n.label === '分点');
  middle.timeSeconds = 216.612;
  const end = legacy.nodes.find((n) => n.order === 2);
  end.timeSeconds = 427.435;
  legacy.timelines[0].totalDurationSeconds = 670.022;
  for (const part of legacy.segments.filter((s) => s.state === 'ACTIVE')) {
    part.durationSeconds =
      legacy.nodes.find((n) => n.id === part.endNodeId).timeSeconds -
      legacy.nodes.find((n) => n.id === part.startNodeId).timeSeconds;
  }
  current = service.repository.save(fixture.projectId, legacy, current.revision);
  const archived = current.state.segments.filter((s) => s.state === 'ARCHIVED');
  const sync = new PortfolioStructureSync(fixture.db);
  const rounded = sync.reconcile(fixture.projectId);
  assert.deepEqual(
    rounded.state.nodes.map((n) => n.timeSeconds),
    [0, 427.4, 216.6],
  );
  assert.deepEqual(
    rounded.state.segments.filter((s) => s.state === 'ACTIVE').map((s) => s.durationSeconds),
    [216.6, 210.8],
  );
  assert.deepEqual(
    rounded.state.segments.filter((s) => s.state === 'ARCHIVED'),
    archived,
  );
  assert.equal(rounded.state.timelines[0].totalDurationSeconds, 670);
  assert.deepEqual(sync.reconcile(fixture.projectId), rounded);
});

test('five-second boundaries apply to creation, insertion and direct node edits atomically', () => {
  const { service, saved } = setup(),
    project = fixture.projectId,
    division = saved.state.divisions[0].id;
  assert.throws(() => service.createSegment(project, saved.revision, division, 4.9));
  for (const time of [4.9, 595.1])
    assert.throws(() =>
      service.addNode(project, saved.revision, saved.state.segments[0].id, time, '边界'),
    );
  assert.deepEqual(service.repository.load(project), saved);
  let current = service.addNode(project, saved.revision, saved.state.segments[0].id, 5, '五秒');
  const node = current.state.nodes.find((n) => n.label === '五秒');
  for (const time of [4.9])
    assert.throws(() =>
      service.editNode(project, current.revision, node.id, { timeSeconds: time }),
    );
  assert.deepEqual(service.repository.load(project), current);
  current = service.editNode(project, current.revision, node.id, { timeSeconds: 595 });
  current = service.createSegment(project, current.revision, division, 5);
  assert.deepEqual(
    current.state.segments.filter((s) => s.state === 'ACTIVE').map((s) => s.durationSeconds),
    [595, 595, 5],
  );
  assert.deepEqual(service.repository.load(project), current);
});
test('legacy short active intervals become five seconds with stable identities and repeatable reloads', () => {
  const { service, saved } = setup(),
    project = fixture.projectId;
  let current = service.addNode(project, saved.revision, saved.state.segments[0].id, 5, '五秒');
  const legacy = structuredClone(current.state),
    middle = legacy.nodes.find((n) => n.label === '五秒');
  middle.timeSeconds = 0.1;
  for (const part of legacy.segments.filter((s) => s.state === 'ACTIVE'))
    part.durationSeconds =
      legacy.nodes.find((n) => n.id === part.endNodeId).timeSeconds -
      legacy.nodes.find((n) => n.id === part.startNodeId).timeSeconds;
  current = service.repository.save(project, legacy, current.revision);
  const archived = current.state.segments.filter((s) => s.state === 'ARCHIVED');
  const sync = new PortfolioStructureSync(fixture.db),
    next = sync.reconcile(project);
  assert.deepEqual(
    next.state.segments.filter((s) => s.state === 'ACTIVE').map((s) => s.durationSeconds),
    [5, 595],
  );
  assert.deepEqual(
    next.state.segments.filter((s) => s.state === 'ARCHIVED'),
    archived,
  );
  assert.deepEqual(
    next.state.nodes.map((n) => n.id),
    current.state.nodes.map((n) => n.id),
  );
  assert.deepEqual(sync.reconcile(project), next);
});

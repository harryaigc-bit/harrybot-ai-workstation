import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PortfolioProductionService,
  normalizeLongTimelineSegments,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
const fixture = useWorkspaceFixture();
function setup(maximum = 30) {
  const service = new PortfolioProductionService(fixture.db, undefined, maximum);
  let saved = service.createWork(fixture.projectId, 0, 'MOVIE', '时长边界');
  saved = service.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  return { service, saved, division: saved.state.divisions[0].id };
}

test('growing a boundary before a five-second segment ripples all later times and preserves their durations and revisions', () => {
  const { service, saved, division } = setup();
  let current = saved;
  for (const duration of [10, 5, 15, 7.5])
    current = service.createSegment(fixture.projectId, current.revision, division, duration);
  const original = structuredClone(current.state),
    first = original.segments[0];
  current = service.editNode(fixture.projectId, current.revision, first.endNodeId, {
    timeSeconds: 20,
  });
  assert.deepEqual(
    current.state.segments.map((s) => s.durationSeconds),
    [20, 5, 15, 7.5],
  );
  assert.deepEqual(
    current.state.nodes.map((n) => n.timeSeconds),
    [0, 20, 25, 40, 47.5],
  );
  assert.equal(current.state.timelines[0].totalDurationSeconds, 47.5);
  assert.deepEqual(current.state.segments.slice(1), original.segments.slice(1));
  current = service.resizeSegment(fixture.projectId, current.revision, first.id, 8);
  assert.deepEqual(
    current.state.segments.map((s) => s.durationSeconds),
    [8, 5, 15, 7.5],
  );
  assert.deepEqual(
    current.state.nodes.map((n) => n.timeSeconds),
    [0, 8, 13, 28, 35.5],
  );
  const last = current.state.segments.at(-1);
  current = service.editNode(fixture.projectId, current.revision, last.endNodeId, {
    timeSeconds: 58,
  });
  assert.deepEqual(
    current.state.segments.map((s) => s.durationSeconds),
    [8, 5, 15, 30],
  );
  assert.equal(current.state.timelines[0].totalDurationSeconds, 58);
  assert.throws(
    () =>
      service.editNode(fixture.projectId, current.revision, last.endNodeId, { timeSeconds: 58.1 }),
    /30/,
  );
  assert.deepEqual(service.repository.load(fixture.projectId), current);
});
test('authoring rejects over-30 creation, resize, dragging and merging with no partial writes', () => {
  const { service, saved, division } = setup();
  assert.throws(
    () => service.createSegment(fixture.projectId, saved.revision, division, 30.1),
    /30/,
  );
  assert.deepEqual(service.repository.load(fixture.projectId), saved);
  let current = service.createSegment(fixture.projectId, saved.revision, division, 30);
  const first = current.state.segments[0];
  current = service.createSegment(fixture.projectId, current.revision, division, 30);
  for (const operation of [
    () => service.resizeSegment(fixture.projectId, current.revision, first.id, 30.1),
    () =>
      service.editNode(fixture.projectId, current.revision, first.endNodeId, { timeSeconds: 30.1 }),
    () => service.deleteNode(fixture.projectId, current.revision, first.endNodeId, true),
  ]) {
    assert.throws(operation, /30/);
    assert.deepEqual(service.repository.load(fixture.projectId), current);
  }
  current = service.addNode(fixture.projectId, current.revision, first.id, 15, '中点');
  assert.deepEqual(
    current.state.segments
      .filter((x) => x.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order)
      .map((x) => x.durationSeconds),
    [15, 15, 30],
  );
  current = service.resizeSegment(
    fixture.projectId,
    current.revision,
    current.state.segments.find((x) => x.state === 'ACTIVE' && x.order === 0).id,
    5,
  );
  assert.ok(
    current.state.segments
      .filter((x) => x.state === 'ACTIVE')
      .every((x) => x.durationSeconds >= 3 && x.durationSeconds <= 30),
  );
});
test('legacy long gaps split without losing total time, identity or history and repeated normalization is a no-op', () => {
  const { service, saved, division } = setup(Infinity);
  let current = saved;
  for (const seconds of [533.3, 45.2, 33.7, 124.5])
    current = service.createSegment(fixture.projectId, current.revision, division, seconds);
  const before = structuredClone(current.state),
    ids = before.segments.map((x) => x.id),
    nodeIds = before.nodes.map((x) => x.id);
  current = service.mutate(fixture.projectId, current.revision, (state) =>
    assert.equal(normalizeLongTimelineSegments(state), true),
  );
  const active = current.state.segments.filter((x) => x.state === 'ACTIVE');
  assert.equal(active.length, 27);
  assert.ok(active.every((x) => x.durationSeconds >= 3 && x.durationSeconds <= 30));
  assert.equal(Math.round(active.reduce((sum, x) => sum + x.durationSeconds, 0) * 10), 7367);
  assert.equal(
    current.state.timelines[0].totalDurationSeconds,
    before.timelines[0].totalDurationSeconds,
  );
  for (const id of ids) {
    const old = before.segments.find((x) => x.id === id);
    assert.deepEqual(
      current.state.segments.find((x) => x.id === id),
      { ...old, state: 'ARCHIVED' },
    );
  }
  assert.ok(nodeIds.every((id) => current.state.nodes.some((node) => node.id === id)));
  const reloaded = service.repository.load(fixture.projectId);
  assert.deepEqual(reloaded, current);
  assert.equal(normalizeLongTimelineSegments(reloaded.state), false);
  assert.deepEqual(reloaded, current);
});

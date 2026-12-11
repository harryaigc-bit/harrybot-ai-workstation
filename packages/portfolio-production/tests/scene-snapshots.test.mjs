import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPortfolioProductionState, createEmptyPortfolioProduction } from '@hairuibo/portfolio-domain';
import { appendPortfolioShot } from '@hairuibo/portfolio-production';
import { captureSceneSnapshotInState, overwriteSceneSegmentsInState, restoreSceneSnapshotInState } from '../src/scene-snapshots';
import { finalizeProjectRekey } from '../../project-core/src/project-lifecycle-rekey';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';

const workspace = useWorkspaceFixture();

test('scene snapshot captures, compares and restores segment and camera frame bindings', () => {
  const projectId = randomUUID();
  const workId = randomUUID();
  const actId = randomUUID();
  const sceneId = randomUUID();
  const state = createEmptyPortfolioProduction(projectId);
  state.works.push({ id: workId, projectId, kind: 'MOVIE' });
  state.divisions.push(
    { id: actId, projectId, workId, kind: 'ACT' },
    { id: sceneId, projectId, workId, kind: 'SCENE', parentActId: actId },
  );
  const { segments: [segment] } = overwriteSceneSegmentsInState(state, workId, sceneId, [8]);
  const shot = appendPortfolioShot(state, segment.id, 'B机');
  const fields = (target) => Object.fromEntries(Object.entries(target).filter(([key]) => /^(first|last)Frame/u.test(key)));
  const bind = (target, slot) => {
    target[slot + 'FrameAssetId'] = randomUUID();
    target[slot + 'FrameVersionId'] = randomUUID();
  };
  bind(segment, 'first');
  bind(segment, 'last');
  bind(shot, 'last');
  const snapshot = captureSceneSnapshotInState(state, workId, sceneId, '首尾帧');
  assert.deepEqual(fields(snapshot.segments[0]), fields(segment));
  assert.deepEqual(fields(snapshot.shots[0]), fields(shot));
  assertPortfolioProductionState(state, projectId);
  assert.deepEqual(restoreSceneSnapshotInState(state, workId, sceneId, snapshot.id).restoredSegmentIds, []);
  bind(segment, 'last');
  bind(shot, 'last');
  bind(shot, 'first');
  assert.deepEqual(restoreSceneSnapshotInState(state, workId, sceneId, snapshot.id).restoredSegmentIds, [segment.id]);
  assert.deepEqual(fields(segment), fields(snapshot.segments[0]));
  assert.deepEqual(fields(shot), fields(snapshot.shots[0]));
  assertPortfolioProductionState(state, projectId);
});

test('rekey finalizes frame and series-cast IDs with the clone mapping', () => {
  const { db, projectId: sourceId, otherId: targetId } = workspace;
  const bindings = {
    firstFrameAssetId: 'asset-first', firstFrameVersionId: 'version-first',
    lastFrameAssetId: 'asset-last', lastFrameVersionId: 'version-last',
  };
  const state = { segments: [bindings], shots: [bindings], sceneSnapshots: [{ segments: [bindings], shots: [bindings] }] };
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO t_portfolio_production
      (id, project_id, revision, production_schema, production_json, created_at, updated_at)
      VALUES (?, ?, 1, 'hairuibo-portfolio-production/1', ?, ?, ?)`)
    .run(randomUUID(), targetId, JSON.stringify(state), now, now);
  db.prepare(`INSERT INTO t_work_series_bible
      (id, project_id, platform, series_name, cast_matrix_json, created_at, updated_at)
      VALUES (?, ?, 'SHORT_DRAMA', '系列', ?, ?, ?)`)
    .run(randomUUID(), targetId, '[{"characterKey":"source-actor"}]', now, now);
  const remap = (id) => 'cloned-' + id;
  db.transaction(() => finalizeProjectRekey(db, sourceId, targetId, remap))();
  const actual = JSON.parse(db.prepare('SELECT production_json FROM t_portfolio_production').get().production_json);
  const clone = Object.fromEntries(Object.entries(bindings).map(([key, value]) => [key, remap(value)]));
  assert.deepEqual(actual, { segments: [clone], shots: [clone], sceneSnapshots: [{ segments: [clone], shots: [clone] }] });
  const cast = JSON.parse(db.prepare('SELECT cast_matrix_json FROM t_work_series_bible').get().cast_matrix_json);
  assert.deepEqual(cast, [{ characterKey: 'cloned-source-actor' }]);
});

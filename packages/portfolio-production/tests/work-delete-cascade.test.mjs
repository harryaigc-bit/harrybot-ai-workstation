import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PortfolioExecutionService,
  PortfolioGenerationService,
  WorkLinkService,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';

// The full production chain of a work (director revision → shots → prompt binding → generation segment →
// execution package) is deleted with the work: the confirmation lists it, the delete never refuses it.
const fixture = useWorkspaceFixture();
const count = (sql, ...args) => fixture.db.prepare(sql).get(...args).n;

test('deleting a work removes its whole production chain, side tables and execution tasks included', async () => {
  const seeded = await seedGenerationPortfolio(fixture);
  const shot = seeded.saved.state.shots[0];
  let saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    seeded.saved.state.promptBindings[0].id,
    seeded.target,
  );
  const generation = saved.state.generationSegments[0];
  saved = await new PortfolioExecutionService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const workId = shot.workId;
  // an execution task (+ a retry of it, + a transition) of the generation segment
  const task = (id, retryOf) =>
    fixture.db
      .prepare(
        `INSERT INTO t_execution_task (id, project_id, status, generation_segment_id, workflow_package_id, retry_of_task_id,
           created_at, updated_at, revision, task_json) VALUES (?,?,?,?,?,?,?,?,1,'{}')`,
      )
      .run(
        id,
        fixture.projectId,
        'FAILED',
        generation.generationSegmentId,
        'pkg',
        retryOf,
        'now',
        'now',
      );
  task('task-a', null);
  task('task-b', 'task-a');
  fixture.db
    .prepare(
      `INSERT INTO t_execution_transition (id, project_id, task_id, seq, to_status, at) VALUES ('tr-1', ?, 'task-b', 1, 'FAILED', 'now')`,
    )
    .run(fixture.projectId);
  fixture.db
    .prepare(
      `INSERT INTO t_portfolio_draft (id, project_id, segment_id, revision, draft_json, updated_at) VALUES ('draft-1', ?, ?, 1, '{}', 'now')`,
    )
    .run(fixture.projectId, shot.segmentId);

  const service = new WorkLinkService(fixture.db);
  const check = service.assessDelete(fixture.projectId, workId);
  for (const kind of [
    'segments',
    'shots',
    'promptBindings',
    'generationSegments',
    'packageBindings',
  ])
    assert.ok(check.content[kind] >= 1, `the confirmation counts ${kind}`);
  assert.ok(
    count('SELECT COUNT(*) AS n FROM t_portfolio_director_revision WHERE work_id = ?', workId) >= 1,
  );
  assert.ok(
    count('SELECT COUNT(*) AS n FROM t_portfolio_generation_plan WHERE work_id = ?', workId) >= 1,
  );

  service.deleteWork(fixture.projectId, workId);

  const state = seeded.production.state(fixture.projectId);
  for (const key of Object.keys(state))
    if (Array.isArray(state[key])) assert.equal(state[key].length, 0, `${key} is empty`);
  for (const table of [
    't_portfolio_director_revision',
    't_portfolio_generation_plan',
    't_portfolio_character_snapshot',
    't_portfolio_draft',
    't_execution_task',
    't_execution_transition',
    't_execution_result',
  ])
    assert.equal(count(`SELECT COUNT(*) AS n FROM ${table}`), 0, `${table} is empty`);
  assert.equal(
    count('SELECT COUNT(*) AS n FROM t_story WHERE id = ? AND deleted_at IS NULL', workId),
    0,
  );
  assert.throws(() => service.get(fixture.projectId, workId), { code: 'HAIRUIBO_STORY_E_0001' });
});

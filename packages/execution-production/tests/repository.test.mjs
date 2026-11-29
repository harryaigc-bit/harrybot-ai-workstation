import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getMigrationsForScope, DATABASE_SCOPES } from '@hairuibo/database';
import {
  applyExecutionTransition,
  createExecutionFailure,
  mapExecutionResultAsset,
} from '@hairuibo/execution-domain';
import { ExecutionRepository } from '../src/index.ts';
import { useExecutionFixture, newTask, generatedAsset } from './execution-fixture.mjs';

const fixture = useExecutionFixture();
const at = (second) => `2026-10-11T01:00:${String(second).padStart(2, '0')}.000Z`;

function step(repository, task, to, second, patch) {
  const next = applyExecutionTransition(task, to, at(second), repository.nextSeq(task.id), patch);
  repository.transition(task, next.task, next.transition);
  return next.task;
}

test('migration 32 appends the execution tables after M11 without touching history', () => {
  const ids = getMigrationsForScope(DATABASE_SCOPES.PROJECT).map((migration) => migration.id);
  const m13 = ids.indexOf('m13_a02_execution');
  // Migration 32: nothing was inserted before it, and it directly follows M11.
  assert.equal(m13, 31);
  assert.equal(ids[m13 - 1], 'm11_a07_workflow');
  // Later milestones may only APPEND, and the runner (which applies in id order) must run
  // each of them after M13.
  for (const later of ids.slice(m13 + 1)) {
    assert.ok(later > 'm13_a02_execution', `${later} must sort after m13_a02_execution`);
  }
  const tables = fixture.db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_execution_%' ORDER BY name",
    )
    .all()
    .map((row) => row.name);
  assert.deepEqual(tables, ['t_execution_result', 't_execution_task', 't_execution_transition']);
});

test('every status change is recorded with its transition and the task survives reconnect', () => {
  const repository = new ExecutionRepository(fixture.db);
  const created = newTask(fixture.projectId);
  repository.create(created.task, created.transition);
  let task = step(repository, created.task, 'VALIDATING', 1);
  task = step(repository, task, 'READY', 2);
  task = step(repository, task, 'RUNNING', 3, {
    runtime: { executionId: 'prompt-abc', clientId: 'client-1', phase: 'QUEUED' },
  });
  const progressed = {
    ...task,
    runtime: { ...task.runtime, phase: 'EXECUTING' },
    revision: task.revision + 1,
  };
  repository.saveProgress(task, progressed);
  task = progressed;
  const failure = createExecutionFailure({
    code: 'EXECUTION_TIMEOUT',
    stage: 'RUNNING',
    attempt: 1,
    occurredAt: at(9),
    detail: '超过限定时间',
  });
  task = step(repository, task, 'FAILED', 9, { failure });

  const reopened = new ExecutionRepository(fixture.reconnect());
  const stored = reopened.get(fixture.projectId, task.id);
  assert.deepEqual(stored, task);
  assert.equal(stored.runtime.executionId, 'prompt-abc');
  assert.equal(stored.runtime.phase, 'EXECUTING');
  const transitions = reopened.transitions(fixture.projectId, task.id);
  assert.deepEqual(
    transitions.map((item) => [item.seq, item.from, item.to]),
    [
      [1, null, 'CREATED'],
      [2, 'CREATED', 'VALIDATING'],
      [3, 'VALIDATING', 'READY'],
      [4, 'READY', 'RUNNING'],
      [5, 'RUNNING', 'FAILED'],
    ],
  );
  assert.deepEqual(transitions.at(-1).failure, failure);
  assert.equal(
    transitions.slice(0, -1).every((item) => item.failure === null),
    true,
  );
  assert.deepEqual(reopened.listActive(fixture.projectId), []);
});

test('lost updates, illegal moves and inconsistent records are refused', () => {
  const repository = new ExecutionRepository(fixture.db);
  const created = newTask(fixture.projectId);
  repository.create(created.task, created.transition);
  const validating = step(repository, created.task, 'VALIDATING', 1);
  // A second writer still holding the CREATED revision loses.
  const competing = applyExecutionTransition(created.task, 'CANCELLED', at(2), 2);
  assert.throws(() => repository.transition(created.task, competing.task, competing.transition), {
    code: 'HAIRUIBO_EXE_E_0003',
  });
  assert.throws(() => applyExecutionTransition(validating, 'RUNNING', at(3), 3), {
    code: 'ILLEGAL_TRANSITION',
  });
  const ready = applyExecutionTransition(validating, 'READY', at(3), 3);
  assert.throws(
    () => repository.transition(validating, ready.task, { ...ready.transition, from: 'CREATED' }),
    { code: 'HAIRUIBO_EXE_E_0004' },
  );
  assert.throws(() => repository.create(created.task, created.transition));
  assert.equal(repository.get(fixture.projectId, created.task.id).status, 'VALIDATING');
});

test('tasks are scoped to their project, listed newest first and corrupt rows are reported', () => {
  const repository = new ExecutionRepository(fixture.db);
  const first = newTask(fixture.projectId, { createdAt: at(1) });
  const second = newTask(fixture.projectId, { createdAt: at(2) });
  const foreign = newTask(fixture.otherId, { createdAt: at(3) });
  for (const item of [first, second, foreign]) repository.create(item.task, item.transition);
  assert.deepEqual(
    repository.list(fixture.projectId, { offset: 0, limit: 50 }).map((task) => task.id),
    [second.task.id, first.task.id],
  );
  assert.equal(repository.list(fixture.projectId, { offset: 1, limit: 1 })[0].id, first.task.id);
  assert.equal(repository.get(fixture.projectId, foreign.task.id), null);
  assert.equal(repository.listActive(fixture.projectId).length, 2);
  fixture.db
    .prepare('UPDATE t_execution_task SET task_json=? WHERE id=?')
    .run(JSON.stringify({ id: first.task.id }), first.task.id);
  assert.throws(() => repository.get(fixture.projectId, first.task.id), {
    code: 'HAIRUIBO_EXE_E_0004',
  });
});

test('result assets are stored once per runtime output and keep the source chain', () => {
  const repository = new ExecutionRepository(fixture.db);
  const created = newTask(fixture.projectId);
  repository.create(created.task, created.transition);
  let task = step(repository, created.task, 'VALIDATING', 1);
  task = step(repository, task, 'READY', 2);
  task = step(repository, task, 'RUNNING', 3, { runtime: { executionId: 'prompt-1' } });
  task = step(repository, task, 'PROCESSING_OUTPUT', 4, { runtime: { phase: 'FINISHED' } });
  const asset = generatedAsset(fixture.db, fixture.root, fixture.projectId);
  const output = {
    nodeId: '9',
    filename: 'ComfyUI_00001_.png',
    subfolder: '',
    storage: 'output',
    kind: 'IMAGE',
    mimeType: 'image/png',
  };
  const result = mapExecutionResultAsset(
    task,
    output,
    {
      assetId: asset.assetId,
      assetVersionId: asset.assetVersionId,
      storagePath: asset.storagePath,
      mimeType: 'image/png',
      sizeBytes: asset.size,
      hashSha256: asset.hashSha256,
    },
    randomUUID(),
    at(5),
  );
  repository.saveResult(result);
  assert.throws(() => repository.saveResult({ ...result, id: randomUUID() }), /UNIQUE/u);
  assert.equal(repository.hasResultFor(task.id, `9\u0000\u0000ComfyUI_00001_.png`), true);
  task = step(repository, task, 'COMPLETED', 6, { outputAssetIds: [asset.assetId] });
  assert.deepEqual(repository.results(fixture.projectId, task.id), [result]);
  assert.throws(
    () =>
      repository.saveResult({
        ...result,
        id: randomUUID(),
        runtimeOutput: { ...output, nodeId: '10' },
      }),
    {
      code: 'HAIRUIBO_EXE_E_0004',
    },
  );
  assert.deepEqual(
    new ExecutionRepository(fixture.reconnect()).results(fixture.projectId, task.id),
    [result],
  );
});

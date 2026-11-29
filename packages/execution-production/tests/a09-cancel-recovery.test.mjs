// M13-A09: fail-safe cancellation and status recovery (in-memory runtime double, not ComfyUI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutionFailureError, applyExecutionTransition } from '@hairuibo/execution-domain';
import { ExecutionService, ExecutionAssetCollector, ExecutionRepository } from '../src/index.ts';
import { useExecutionFixture } from './execution-fixture.mjs';
import { exportWorkflow } from './source-fixture.mjs';
import { createFakeRuntime, IMAGE_OUTPUT } from './fake-runtime.mjs';

const fixture = useExecutionFixture();
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function running(options = {}) {
  const { record, units } = await exportWorkflow(fixture);
  const request = {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  };
  const runtime = createFakeRuntime({ outputs: [IMAGE_OUTPUT], bytes: PNG });
  const make = () =>
    new ExecutionService({
      db: fixture.db,
      runtime,
      collector: new ExecutionAssetCollector({ db: fixture.db, projectRoot: fixture.root }),
      ...options,
    });
  const service = make();
  const task = await service.start(
    fixture.projectId,
    (await service.create(fixture.projectId, request)).id,
  );
  assert.equal(task.status, 'RUNNING');
  return { service, runtime, task, request, make };
}
const statusOf = (service, task) => service.repository.get(fixture.projectId, task.id);
const transitionsOf = (service, task) =>
  service.repository.transitions(fixture.projectId, task.id).map((item) => item.to);

test('cancel never marks a running task CANCELLED without confirmation', async () => {
  const { service, runtime, task } = await running();

  // Server cannot stop only this task: truthful Chinese error, nothing changes.
  runtime.cancelOutcome = 'NOT_SUPPORTED';
  await assert.rejects(service.cancel(fixture.projectId, task.id), (error) => {
    assert.equal(error.code, 'HAIRUIBO_EXE_E_0006');
    assert.match(error.message, /不支持只停止这一个正在运行的任务.*手动停止/u);
    return true;
  });
  // ComfyUI unreachable: cannot confirm, so the task is not cancelled.
  runtime.cancelOutcome = null;
  runtime.available = false;
  await assert.rejects(service.cancel(fixture.projectId, task.id), /无法连接执行此任务的 ComfyUI/u);
  runtime.available = true;
  // Communication fails mid-cancel: not cancelled either.
  runtime.cancelError = new ExecutionFailureError('PROVIDER_UNAVAILABLE');
  await assert.rejects(service.cancel(fixture.projectId, task.id), /通信中断/u);
  runtime.cancelError = null;
  // Another ComfyUI address is connected now: not cancelled.
  runtime.reportedEndpoint = 'http://10.0.0.9:8188';
  await assert.rejects(service.cancel(fixture.projectId, task.id), /无法连接执行此任务的 ComfyUI/u);
  runtime.reportedEndpoint = null;
  assert.equal(statusOf(service, task).status, 'RUNNING');
  assert.deepEqual(transitionsOf(service, task), ['CREATED', 'VALIDATING', 'READY', 'RUNNING']);

  // Finished with a failure between poll and cancel: not falsely cancelled; the poll records it.
  runtime.cancelOutcome = 'NOT_ACTIVE';
  runtime.set(task.runtime.executionId, 'FAILED', '远端失败');
  await assert.rejects(service.cancel(fixture.projectId, task.id), /已在 ComfyUI 中结束/u);
  await service.tick(fixture.projectId);
  assert.equal(statusOf(service, task).failure.code, 'EXECUTION_FAILED');
});

test('an unconfirmed targeted stop keeps RUNNING; the poll records the interruption', async () => {
  const { service, runtime, task } = await running();
  runtime.cancelOutcome = 'REQUESTED';
  const returned = await service.cancel(fixture.projectId, task.id);
  assert.equal(returned.status, 'RUNNING');
  runtime.set(task.runtime.executionId, 'CANCELLED');
  await service.tick(fixture.projectId);
  const stored = statusOf(service, task);
  assert.equal(stored.status, 'CANCELLED');
  assert.equal(
    service.repository.transitions(fixture.projectId, task.id).at(-1).note,
    '任务已在 ComfyUI 中被中断',
  );
});

test('temporary network loss and disconnection never become a permanent failure', async () => {
  const { service, runtime, task } = await running({ unknownLimit: 3 });
  // Query errors (network) while connected: still RUNNING after many polls.
  runtime.queryError = new ExecutionFailureError('PROVIDER_UNAVAILABLE', '网络中断（测试）');
  for (let i = 0; i < 6; i += 1) await service.tick(fixture.projectId);
  assert.equal(statusOf(service, task).status, 'RUNNING');
  runtime.queryError = null;
  // Disconnected: no polling at all, still RUNNING.
  runtime.available = false;
  const queries = runtime.queries;
  for (let i = 0; i < 3; i += 1) await service.tick(fixture.projectId);
  assert.equal(runtime.queries, queries);
  // Connected to a different ComfyUI address: protected, no polling.
  runtime.available = true;
  runtime.reportedEndpoint = 'http://10.0.0.9:8188';
  await service.tick(fixture.projectId);
  assert.equal(runtime.queries, queries);
  runtime.reportedEndpoint = null;
  // Only real "ComfyUI does not know this prompt" reports count; network errors neither count nor reset.
  runtime.forget(task.runtime.executionId);
  await service.tick(fixture.projectId);
  await service.tick(fixture.projectId);
  runtime.queryError = new ExecutionFailureError('PROVIDER_UNAVAILABLE');
  await service.tick(fixture.projectId); // transient errors do not count as UNKNOWN
  runtime.queryError = null;
  assert.equal(statusOf(service, task).status, 'RUNNING');
  await service.tick(fixture.projectId); // third consecutive UNKNOWN → truthful failure
  assert.equal(statusOf(service, task).failure.code, 'EXECUTION_FAILED');
  assert.equal(statusOf(service, task).failure.retry.retryable, true);
});

test('reconnection resumes polling and output collection without duplicates', async () => {
  const { service, runtime, task } = await running();
  runtime.available = false;
  await service.tick(fixture.projectId);
  runtime.available = true;
  runtime.set(task.runtime.executionId, 'SUCCEEDED');
  runtime.readOutputErrors = 2; // network drops while downloading the output
  await service.tick(fixture.projectId);
  assert.equal(statusOf(service, task).status, 'PROCESSING_OUTPUT');
  await service.tick(fixture.projectId);
  assert.equal(statusOf(service, task).status, 'PROCESSING_OUTPUT');
  await service.tick(fixture.projectId);
  const done = statusOf(service, task);
  assert.equal(done.status, 'COMPLETED');
  assert.equal(service.repository.results(fixture.projectId, task.id).length, 1);
  assert.equal(done.outputAssetIds.length, 1);
});

test('recovery never resubmits: terminal tasks stay terminal, RUNNING is polled, READY is interrupted', async () => {
  const { service, runtime, task, request, make } = await running();
  // Terminal tasks of every kind.
  runtime.set(task.runtime.executionId, 'SUCCEEDED');
  await service.tick(fixture.projectId);
  assert.equal(statusOf(service, task).status, 'COMPLETED');
  const cancelled = await service.create(fixture.projectId, request);
  await service.cancel(fixture.projectId, cancelled.id);
  runtime.prepareError = new ExecutionFailureError('MODEL_MISSING');
  const failed = await service.start(
    fixture.projectId,
    (await service.create(fixture.projectId, request)).id,
  );
  runtime.prepareError = null;
  assert.equal(failed.status, 'FAILED');
  // A live RUNNING task and a task caught between validation and submission (READY).
  const live = await service.start(
    fixture.projectId,
    (await service.create(fixture.projectId, request)).id,
  );
  const caught = await service.create(fixture.projectId, request);
  const repository = new ExecutionRepository(fixture.db);
  let step = applyExecutionTransition(caught, 'VALIDATING', new Date().toISOString(), 2);
  repository.transition(caught, step.task, step.transition);
  const validating = step.task;
  step = applyExecutionTransition(validating, 'READY', new Date().toISOString(), 3);
  repository.transition(validating, step.task, step.transition);
  service.dispose();

  const submittedBefore = runtime.submitted.length;
  const preparedBefore = runtime.prepared.length;
  fixture.reconnect();
  const restarted = make();
  assert.deepEqual(await restarted.recover(fixture.projectId), { resumed: 1, interrupted: 1 });
  for (let i = 0; i < 3; i += 1) await restarted.tick(fixture.projectId);
  assert.equal(runtime.submitted.length, submittedBefore);
  assert.equal(runtime.prepared.length, preparedBefore);
  const get = (item) => restarted.repository.get(fixture.projectId, item.id);
  assert.equal(get(task).status, 'COMPLETED');
  assert.equal(get(cancelled).status, 'CANCELLED');
  assert.equal(get(failed).status, 'FAILED');
  assert.equal(get(live).status, 'RUNNING');
  assert.equal(get(live).runtime.executionId, live.runtime.executionId);
  assert.equal(get(caught).failure.code, 'INTERRUPTED');
  assert.match(get(caught).failure.detail, /ComfyUI 可能已收到此任务/u);
  runtime.set(live.runtime.executionId, 'SUCCEEDED');
  await restarted.tick(fixture.projectId);
  assert.equal(get(live).status, 'COMPLETED');
  assert.equal(runtime.submitted.length, submittedBefore);
});

test('a timeout records whether ComfyUI confirmed the stop', async () => {
  let clock = Date.parse('2026-10-11T03:00:00.000Z');
  const { service, runtime, task } = await running({
    now: () => new Date(clock).toISOString(),
    timeoutMs: 60_000,
  });
  runtime.cancelOutcome = 'NOT_SUPPORTED';
  clock += 61_000;
  await service.tick(fixture.projectId);
  const failed = statusOf(service, task);
  assert.equal(failed.failure.code, 'EXECUTION_TIMEOUT');
  assert.match(failed.failure.detail, /未确认停止此任务，它可能仍在 ComfyUI 中运行/u);
});

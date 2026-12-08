import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import { ExecutionService, ExecutionRepository } from '../src/index.ts';
import { useExecutionFixture, generatedAsset } from './execution-fixture.mjs';
import { exportWorkflow } from './source-fixture.mjs';
import { createFakeRuntime, IMAGE_OUTPUT } from './fake-runtime.mjs';

const fixture = useExecutionFixture();

test('report-07: six CREATED tasks across service instances start with at most two concurrent preparations', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const runtime = createFakeRuntime();
  let active = 0;
  let peak = 0;
  const originalPrepare = runtime.prepare;
  runtime.prepare = async (unit) => {
    active += 1;
    peak = Math.max(peak, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await originalPrepare(unit);
    } finally { active -= 1; }
  };
  const services = [service(runtime).instance, service(runtime).instance];
  const jobs = [];
  for (let i = 0; i < 6; i += 1) {
    const instance = services[i % 2];
    const task = await instance.create(fixture.projectId, {
      workflowRecordId: record.id, generationSegmentId: units[0].generationSegmentId,
    });
    jobs.push({ instance, task });
  }
  const results = await Promise.all(jobs.map(({ instance, task }) => instance.start(fixture.projectId, task.id)));
  assert.equal(runtime.submitted.length, 6);
  assert.ok(results.every((task) => task.status === 'RUNNING'));
  assert.ok(peak <= 2, `observed ${peak} simultaneous starts; maximum is 2`);
});

/** Test collector: one real generated asset per output (the real collector is covered in A06). */
function fakeCollector() {
  const collected = [];
  return {
    collected,
    async collect(task, outputs) {
      collected.push({ taskId: task.id, outputs });
      return outputs.map(() => generatedAsset(fixture.db, fixture.root, fixture.projectId).assetId);
    },
  };
}

function service(runtime, extra = {}) {
  const collector = extra.collector ?? fakeCollector();
  const changes = [];
  const instance = new ExecutionService({
    db: fixture.db,
    runtime,
    collector,
    onChange: (task) => changes.push(task.status),
    ...extra,
  });
  return { instance, collector, changes };
}

const statuses = (instance, task) =>
  instance.repository.transitions(fixture.projectId, task.id).map((item) => item.to);

test('Generate → validate → submit → poll → collect → COMPLETED, every transition recorded', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const runtime = createFakeRuntime({ outputs: [IMAGE_OUTPUT] });
  const { instance, collector, changes } = service(runtime);
  const unit = units[0];
  let task = await instance.create(fixture.projectId, {
    workflowRecordId: record.id,
    generationSegmentId: unit.generationSegmentId,
  });
  assert.equal(task.status, 'CREATED');
  assert.equal(task.source.workflowPackageId, record.result.exportId);
  assert.equal(task.source.workflowRecordId, record.id);
  assert.equal(task.source.generationPackageId, unit.executionPackageId);
  assert.equal(task.source.packageBindingId, unit.packageBindingId);
  assert.equal(task.source.promptVersionId, unit.promptVersionId);
  assert.equal(task.source.workId, unit.workId);
  assert.equal(task.source.segmentId, unit.segmentId);
  assert.equal(task.source.sceneId, unit.package.sceneId);
  assert.equal(task.model.targetModel, 'minimax_h3');
  assert.equal(task.model.modelVersion, 'h3');
  assert.equal(task.provider.providerId, 'comfyui');
  assert.match(task.name, /^电影 · 第 \d+ 段 · 生成单元 1$/u);

  task = await instance.start(fixture.projectId, task.id);
  assert.equal(task.status, 'RUNNING');
  assert.equal(runtime.prepared[0].promptText, unit.prompt);
  assert.equal(runtime.prepared[0].packageLocation, record.result.location);
  const executionId = runtime.submitted[0].executionId;
  assert.equal(task.runtime.executionId, executionId);
  assert.equal(task.runtime.phase, 'QUEUED');

  await instance.tick(fixture.projectId);
  assert.equal(instance.repository.get(fixture.projectId, task.id).revision, task.revision);
  runtime.set(executionId, 'EXECUTING');
  await instance.tick(fixture.projectId);
  task = instance.repository.get(fixture.projectId, task.id);
  assert.equal(task.status, 'RUNNING');
  assert.equal(task.runtime.phase, 'EXECUTING');
  runtime.set(executionId, 'SUCCEEDED');
  await instance.tick(fixture.projectId);
  task = instance.repository.get(fixture.projectId, task.id);
  assert.equal(task.status, 'COMPLETED');
  assert.equal(task.outputAssetIds.length, 1);
  assert.deepEqual(collector.collected[0].outputs, [IMAGE_OUTPUT]);
  assert.deepEqual(statuses(instance, task), [
    'CREATED',
    'VALIDATING',
    'READY',
    'RUNNING',
    'PROCESSING_OUTPUT',
    'COMPLETED',
  ]);
  assert.ok(changes.includes('COMPLETED'));
  assert.deepEqual(instance.repository.listActive(fixture.projectId), []);
});

test('failures are recorded with code, stage and retry information; retry creates a new task', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const request = {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  };

  const missing = createFakeRuntime({
    prepareError: new ExecutionFailureError('MODEL_MISSING', 'ComfyUI 缺少节点：X'),
  });
  const a = service(missing).instance;
  let task = await a.create(fixture.projectId, request);
  task = await a.start(fixture.projectId, task.id);
  assert.equal(task.status, 'FAILED');
  assert.deepEqual(
    { code: task.failure.code, stage: task.failure.stage, detail: task.failure.detail },
    { code: 'MODEL_MISSING', stage: 'VALIDATING', detail: 'ComfyUI 缺少节点：X' },
  );
  assert.deepEqual(task.failure.retry, { retryable: true, attempt: 1, maxAttempts: 5 });
  assert.deepEqual(statuses(a, task), ['CREATED', 'VALIDATING', 'FAILED']);
  assert.equal(
    a.repository.transitions(fixture.projectId, task.id).at(-1).failure.code,
    'MODEL_MISSING',
  );
  const retried = await a.retry(fixture.projectId, task.id);
  assert.notEqual(retried.id, task.id);
  assert.equal(retried.attempt, 2);
  assert.equal(retried.retryOfTaskId, task.id);
  assert.equal(a.repository.get(fixture.projectId, task.id).status, 'FAILED');

  const offline = createFakeRuntime();
  offline.available = false;
  const b = service(offline).instance;
  task = await b.start(fixture.projectId, (await b.create(fixture.projectId, request)).id);
  assert.equal(task.failure.code, 'PROVIDER_UNAVAILABLE');
  assert.match(task.failure.detail, /provider\.status/u);

  const invalid = createFakeRuntime({
    prepareError: new ExecutionFailureError('WORKFLOW_INVALID'),
  });
  const c = service(invalid).instance;
  task = await c.start(fixture.projectId, (await c.create(fixture.projectId, request)).id);
  assert.equal(task.failure.retry.retryable, false);
  await assert.rejects(c.retry(fixture.projectId, task.id), { code: 'HAIRUIBO_EXE_E_0007' });

  const runtime = createFakeRuntime({ outputs: [] });
  const d = service(runtime, { unknownLimit: 2 }).instance;
  const runs = [];
  for (let i = 0; i < 3; i += 1)
    runs.push(await d.start(fixture.projectId, (await d.create(fixture.projectId, request)).id));
  const [failedRun, emptyRun, lostRun] = runs;
  runtime.set(failedRun.runtime.executionId, 'FAILED', 'MiniMaxH3ImageToVideo 远端失败');
  runtime.set(emptyRun.runtime.executionId, 'SUCCEEDED');
  runtime.forget(lostRun.runtime.executionId);
  await d.tick(fixture.projectId);
  await d.tick(fixture.projectId);
  const get = (item) => d.repository.get(fixture.projectId, item.id);
  assert.deepEqual(
    [get(failedRun).failure.code, get(failedRun).failure.stage, get(failedRun).failure.detail],
    ['EXECUTION_FAILED', 'RUNNING', 'MiniMaxH3ImageToVideo 远端失败'],
  );
  assert.deepEqual(
    [get(emptyRun).failure.code, get(emptyRun).failure.stage],
    ['OUTPUT_MISSING', 'PROCESSING_OUTPUT'],
  );
  assert.deepEqual(
    [get(lostRun).failure.code, get(lostRun).failure.stage],
    ['EXECUTION_FAILED', 'RUNNING'],
  );

  let clock = Date.parse('2026-10-11T03:00:00.000Z');
  const slow = createFakeRuntime();
  const e = service(slow, { now: () => new Date(clock).toISOString(), timeoutMs: 60_000 }).instance;
  const timed = await e.start(fixture.projectId, (await e.create(fixture.projectId, request)).id);
  clock += 61_000;
  await e.tick(fixture.projectId);
  assert.equal(e.repository.get(fixture.projectId, timed.id).failure.code, 'EXECUTION_TIMEOUT');
  assert.deepEqual(slow.cancelled, [timed.runtime.executionId]);
});

test('cancel stops queued, running and in-flight submissions but never a finished execution', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const request = {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  };
  const runtime = createFakeRuntime({ outputs: [IMAGE_OUTPUT] });
  const { instance } = service(runtime);

  const created = await instance.create(fixture.projectId, request);
  assert.equal((await instance.cancel(fixture.projectId, created.id)).status, 'CANCELLED');

  const queued = await instance.start(
    fixture.projectId,
    (await instance.create(fixture.projectId, request)).id,
  );
  const cancelled = await instance.cancel(fixture.projectId, queued.id);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.ok(runtime.cancelled.includes(queued.runtime.executionId));
  assert.equal(
    instance.repository.transitions(fixture.projectId, queued.id).at(-1).note,
    '用户取消，ComfyUI 已确认停止此任务',
  );
  await assert.rejects(instance.cancel(fixture.projectId, queued.id), {
    code: 'HAIRUIBO_EXE_E_0006',
  });

  const done = await instance.start(
    fixture.projectId,
    (await instance.create(fixture.projectId, request)).id,
  );
  runtime.set(done.runtime.executionId, 'SUCCEEDED');
  await assert.rejects(instance.cancel(fixture.projectId, done.id), {
    code: 'HAIRUIBO_EXE_E_0006',
  });
  await instance.tick(fixture.projectId);
  assert.equal(instance.repository.get(fixture.projectId, done.id).status, 'COMPLETED');

  // Cancel arrives while the submission is in flight: the runtime execution is withdrawn.
  const racing = await instance.create(fixture.projectId, request);
  runtime.onSubmit = async () => {
    await instance.cancel(fixture.projectId, racing.id);
  };
  const raced = await instance.start(fixture.projectId, racing.id);
  runtime.onSubmit = null;
  assert.equal(raced.status, 'CANCELLED');
  assert.ok(runtime.cancelled.includes(runtime.submitted.at(-1).executionId));
});

test('restart recovery resumes submitted tasks and marks interrupted ones; history survives', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const request = {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  };
  const runtime = createFakeRuntime({ outputs: [IMAGE_OUTPUT] });
  const first = service(runtime).instance;
  const running = await first.start(
    fixture.projectId,
    (await first.create(fixture.projectId, request)).id,
  );
  const pending = await first.create(fixture.projectId, request);
  const interrupted = await first.create(fixture.projectId, request);
  // Simulate a crash in the middle of validation for one task.
  const repository = new ExecutionRepository(fixture.db);
  const { applyExecutionTransition } = await import('@hairuibo/execution-domain');
  const step = applyExecutionTransition(interrupted, 'VALIDATING', new Date().toISOString(), 2);
  repository.transition(interrupted, step.task, step.transition);
  first.dispose();

  fixture.reconnect();
  const second = service(runtime).instance;
  assert.deepEqual(await second.recover(fixture.projectId), { resumed: 2, interrupted: 1 });
  const after = (task) => second.repository.get(fixture.projectId, task.id);
  assert.equal(after(interrupted).failure.code, 'INTERRUPTED');
  assert.equal(after(interrupted).failure.stage, 'VALIDATING');
  runtime.set(running.runtime.executionId, 'SUCCEEDED');
  await second.tick(fixture.projectId);
  assert.equal(after(running).status, 'COMPLETED');
  assert.equal(after(pending).status, 'RUNNING');
  assert.equal(second.list(fixture.projectId).length, 3);
});

test('changed sources are refused at Generate and at validation', async () => {
  const { record, units } = await exportWorkflow(fixture);
  const request = {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  };
  const runtime = createFakeRuntime();
  const { instance } = service(runtime);
  const task = await instance.create(fixture.projectId, request);
  writeFileSync(join(record.result.location, 'manifest.json'), '{}');
  const failed = await instance.start(fixture.projectId, task.id);
  assert.equal(failed.failure.code, 'SOURCE_CHANGED');
  assert.equal(failed.failure.retry.retryable, false);
  await assert.rejects(instance.create(fixture.projectId, request), {
    code: 'HAIRUIBO_EXE_E_0005',
  });
  await assert.rejects(
    instance.create(fixture.projectId, {
      ...request,
      generationSegmentId: '00000000-0000-4000-8000-000000000000',
    }),
    { code: 'HAIRUIBO_EXE_E_0005' },
  );
  assert.equal(runtime.submitted.length, 0);
});

test('short drama uses the same execution pipeline', async () => {
  const { record, units } = await exportWorkflow(fixture, { kind: 'SHORT_DRAMA' });
  const runtime = createFakeRuntime({ outputs: [IMAGE_OUTPUT] });
  const { instance } = service(runtime);
  let task = await instance.create(fixture.projectId, {
    workflowRecordId: record.id,
    generationSegmentId: units[0].generationSegmentId,
  });
  assert.equal(task.source.workKind, 'SHORT_DRAMA');
  assert.match(task.name, /^短剧 · /u);
  task = await instance.start(fixture.projectId, task.id);
  runtime.set(task.runtime.executionId, 'SUCCEEDED');
  await instance.tick(fixture.projectId);
  assert.equal(instance.repository.get(fixture.projectId, task.id).status, 'COMPLETED');
});

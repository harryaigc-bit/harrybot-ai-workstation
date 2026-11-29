import { afterEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import type { RuntimeWorkflowUnit } from '@hairuibo/execution-domain';
import { STUB_OUTPUT_PNG, startComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import type { ComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import { ComfyRuntimeAdapter } from './comfy-runtime-adapter';
import { writeFixturePackage } from './testing/comfy-fixtures';
import {
  connectedTo,
  createStubFrontend,
  runtimeFixtureRoot,
} from './testing/comfy-runtime-fixtures';
import { ComfyConnection } from './comfy-connection';

const H3 = ['MiniMaxH3ImageToVideo', 'LoadImage'];
const signal = (): AbortSignal => new AbortController().signal;
let stub: ComfyStub | null = null;
afterEach(async () => {
  await stub?.close();
  stub = null;
});

async function setup(
  options: {
    mode?: 't2v' | 'i2v';
    frontendNodes?: string[];
    serverNodes?: string[];
    outcome?: 'success' | 'error' | 'no-output';
    withoutQueueApi?: boolean;
  } = {},
): Promise<{
  adapter: ComfyRuntimeAdapter;
  unit: RuntimeWorkflowUnit;
  stub: ComfyStub;
  pkg: ReturnType<typeof writeFixturePackage>;
}> {
  stub = await startComfyStub({
    nodes: options.serverNodes ?? H3,
    outcome: () => options.outcome ?? 'success',
  });
  const frontend = createStubFrontend(stub.baseUrl, options.frontendNodes ?? H3, {
    withoutQueueApi: options.withoutQueueApi ?? false,
  });
  const connection = connectedTo(stub.port);
  const adapter = new ComfyRuntimeAdapter({
    connection,
    executeInMirror: frontend.execute,
    mirrorUrl: () => stub?.baseUrl ?? '',
    fetcher: (url, init) => fetch(url, init),
  });
  const pkg = writeFixturePackage(runtimeFixtureRoot('adapter'), {
    mode: options.mode ?? 't2v',
    units: 2,
  });
  const unit: RuntimeWorkflowUnit = {
    taskId: '11111111-1111-4111-8111-111111111111',
    workflowPackageId: pkg.exportId,
    packageLocation: pkg.directory,
    generationSegmentId: pkg.unitIds[1] as string,
    promptText: pkg.prompts[1] as string,
    label: '测试单元',
  };
  return { adapter, unit, stub, pkg };
}

async function failureOf(work: Promise<unknown>): Promise<ExecutionFailureError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ExecutionFailureError) return error;
    throw error;
  }
  throw new Error('expected an ExecutionFailureError');
}

describe('ComfyUI runtime adapter (authored stub, not live ComfyUI)', () => {
  it('submits through the frontend queue, tracks the execution id and collects outputs', async () => {
    const { adapter, unit, stub } = await setup();
    expect(adapter.availability()).toMatchObject({ available: true, runtimeVersion: 'stub-1.0.0' });
    await adapter.prepare(unit, signal());
    const submission = await adapter.submit(unit, signal());
    expect(stub.state.prompts).toHaveLength(1);
    const queued = stub.state.prompts[0];
    expect(submission.executionId).toBe(queued?.id);
    expect(submission.clientId).toBe('stub-client');
    expect(submission.runtimeVersion).toBe('0.33.0');
    expect(submission.workflowName).toBe('哈睿波特执行 11111111');
    expect(
      Object.values(queued?.prompt ?? {}).some((node) =>
        Object.values(node.inputs).includes(unit.promptText),
      ),
    ).toBe(true);

    expect(await adapter.queryStatus(submission.executionId, signal())).toEqual({
      state: 'QUEUED',
      queuePosition: 0,
      detail: null,
    });
    stub.advance();
    expect((await adapter.queryStatus(submission.executionId, signal())).state).toBe('EXECUTING');
    stub.advance();
    expect((await adapter.queryStatus(submission.executionId, signal())).state).toBe('SUCCEEDED');
    const outputs = await adapter.collectResult(submission.executionId, signal());
    expect(outputs).toEqual([
      {
        nodeId: '9',
        filename: 'hairuibo_00001_.png',
        subfolder: '',
        storage: 'output',
        kind: 'IMAGE',
        mimeType: 'image/png',
      },
    ]);
    const bytes = await adapter.readOutput(outputs[0] as (typeof outputs)[number], signal());
    expect(Buffer.from(bytes).equals(STUB_OUTPUT_PNG)).toBe(true);
    expect(
      (await adapter.queryStatus('00000000-0000-4000-8000-000000000000', signal())).state,
    ).toBe('UNKNOWN');
  });

  it('stages exact reference media and rewrites only the bound path (i2v)', async () => {
    const { adapter, unit, stub, pkg } = await setup({ mode: 'i2v' });
    await adapter.submit(unit, signal());
    expect(stub.state.uploads.size).toBe(1);
    const queued = stub.state.prompts[0]?.prompt ?? {};
    const reference = pkg.imageReference as string;
    expect(Object.values(queued).some((node) => node.inputs['widget_0'] === reference)).toBe(true);
  });

  it('falls back to Main submission when the frontend exposes no queue API', async () => {
    const { adapter, unit, stub } = await setup({ withoutQueueApi: true });
    const submission = await adapter.submit(unit, signal());
    expect(stub.state.prompts[0]?.clientId).toBe(`hairuibo-${unit.taskId}`);
    expect(submission.executionId).toBe(stub.state.prompts[0]?.id);
  });

  it('reports missing model nodes before submission and runtime rejections after it', async () => {
    const missing = await setup({ frontendNodes: ['LoadImage'] });
    const before = await failureOf(missing.adapter.prepare(missing.unit, signal()));
    expect(before.code).toBe('MODEL_MISSING');
    expect(before.detail).toContain('MiniMaxH3ImageToVideo');
    expect(missing.stub.state.prompts).toHaveLength(0);
    await missing.stub.close();
    stub = null;

    const rejected = await setup({ serverNodes: ['LoadImage'] });
    const after = await failureOf(rejected.adapter.submit(rejected.unit, signal()));
    expect(after.code).toBe('MODEL_MISSING');
    expect(after.detail).toContain('does not exist');
  });

  it('refuses changed sources and tampered packages', async () => {
    const { adapter, unit, pkg } = await setup();
    expect(
      (await failureOf(adapter.prepare({ ...unit, promptText: '另一个提示词' }, signal()))).code,
    ).toBe('SOURCE_CHANGED');
    expect(
      (
        await failureOf(
          adapter.prepare(
            { ...unit, workflowPackageId: '22222222-2222-4222-8222-222222222222' },
            signal(),
          ),
        )
      ).code,
    ).toBe('SOURCE_CHANGED');
    writeFileSync(join(pkg.directory, 'prompts', unit.generationSegmentId, 'prompt.txt'), '篡改');
    expect((await failureOf(adapter.prepare(unit, signal()))).code).toBe('WORKFLOW_INVALID');
    expect(
      (
        await failureOf(
          adapter.prepare({ ...unit, packageLocation: join(pkg.directory, 'gone') }, signal()),
        )
      ).code,
    ).toBe('SOURCE_CHANGED');
  });

  it('is unavailable without a connected ComfyUI', async () => {
    const { unit } = await setup();
    const offline = new ComfyRuntimeAdapter({
      connection: new ComfyConnection(),
      executeInMirror: () => Promise.resolve(null),
      mirrorUrl: () => '',
      fetcher: (url, init) => fetch(url, init),
    });
    expect(offline.availability().available).toBe(false);
    expect((await failureOf(offline.prepare(unit, signal()))).code).toBe('PROVIDER_UNAVAILABLE');
    expect((await failureOf(offline.queryStatus('x', signal()))).code).toBe('PROVIDER_UNAVAILABLE');
  });

  it('cancels queued and running executions and reports finished ones as not active', async () => {
    const { adapter, unit, stub } = await setup();
    const first = await adapter.submit(unit, signal());
    expect(await adapter.cancel(first.executionId, signal())).toBe('CANCELLED');
    expect(stub.state.pending).toHaveLength(0);
    expect((await adapter.queryStatus(first.executionId, signal())).state).toBe('UNKNOWN');

    const second = await adapter.submit(unit, signal());
    stub.advance();
    expect(await adapter.cancel(second.executionId, signal())).toBe('CANCELLED');
    expect(stub.state.interrupts).toBe(1);
    expect((await adapter.queryStatus(second.executionId, signal())).state).toBe('CANCELLED');
    expect(await adapter.cancel(second.executionId, signal())).toBe('NOT_ACTIVE');
  });

  it('surfaces runtime execution errors and missing outputs', async () => {
    const failing = await setup({ outcome: 'error' });
    const run = await failing.adapter.submit(failing.unit, signal());
    failing.stub.advance();
    failing.stub.advance();
    const report = await failing.adapter.queryStatus(run.executionId, signal());
    expect(report.state).toBe('FAILED');
    expect(report.detail).toContain('远端生成失败');
    expect((await failureOf(failing.adapter.collectResult(run.executionId, signal()))).code).toBe(
      'OUTPUT_MISSING',
    );
    await failing.stub.close();
    stub = null;

    const empty = await setup({ outcome: 'no-output' });
    const done = await empty.adapter.submit(empty.unit, signal());
    empty.stub.advance();
    empty.stub.advance();
    expect((await empty.adapter.queryStatus(done.executionId, signal())).state).toBe('SUCCEEDED');
    expect((await failureOf(empty.adapter.collectResult(done.executionId, signal()))).code).toBe(
      'OUTPUT_MISSING',
    );
  });
});

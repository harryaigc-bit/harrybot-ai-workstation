import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { EXECUTION_CHANNELS } from '@hairuibo/ipc-contracts';
import type { ExecutionChangedEvent } from '@hairuibo/ipc-contracts';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import type {
  RuntimeAdapter,
  RuntimeOutputDescriptor,
  RuntimeStatusReport,
} from '@hairuibo/execution-domain';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { exportWorkflow } from '../../../../../packages/execution-production/tests/source-fixture.mjs';
import { STUB_OUTPUT_PNG } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import { ExecutionMainService } from './execution-main-service';
import type { ExecutionActiveSession } from './execution-main-service';
import { executionIpcError } from './execution-boundary';

const fixture = useWorkspaceFixture();
const OUTPUT: RuntimeOutputDescriptor = {
  nodeId: '9',
  filename: 'hairuibo_00001_.png',
  subfolder: '',
  storage: 'output',
  kind: 'IMAGE',
  mimeType: 'image/png',
};

/** AUTHORED in-memory runtime double (not ComfyUI). */
function fakeRuntime(): RuntimeAdapter & { finish(): void; available: boolean } {
  const states = new Map<string, RuntimeStatusReport['state']>();
  const runtime = {
    kind: 'COMFYUI' as const,
    available: true,
    availability: () => ({
      available: runtime.available,
      endpoint: runtime.available ? 'http://127.0.0.1:8188' : null,
      runtimeVersion: 'fake',
    }),
    prepare: () => Promise.resolve(),
    submit: () => {
      const executionId = randomUUID();
      states.set(executionId, 'QUEUED');
      return Promise.resolve({
        executionId,
        clientId: 'fake',
        endpoint: 'http://127.0.0.1:8188',
        runtimeVersion: 'fake',
        workflowName: '测试',
        queuePosition: 0,
      });
    },
    queryStatus: (id: string) =>
      Promise.resolve({ state: states.get(id) ?? 'UNKNOWN', queuePosition: null, detail: null }),
    cancel: () => Promise.resolve('CANCELLED' as const),
    collectResult: () => Promise.resolve([OUTPUT]),
    readOutput: () => Promise.resolve(new Uint8Array(STUB_OUTPUT_PNG)),
    finish: () => {
      for (const id of states.keys()) states.set(id, 'SUCCEEDED');
    },
  };
  return runtime;
}

function main(
  runtime: RuntimeAdapter,
  session: { current: ExecutionActiveSession | null },
  extra: { opened?: string[]; events?: ExecutionChangedEvent[] } = {},
): ExecutionMainService {
  return new ExecutionMainService({
    current: () => session.current,
    db: () => fixture.db,
    runtime,
    openPath: (path) => {
      extra.opened?.push(path);
      return Promise.resolve('');
    },
    notify: (event) => extra.events?.push(event),
  });
}

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    return executionIpcError(error).code;
  }
  throw new Error('expected a rejection');
}

/** Drive the runner until the task reaches `status` (bounded; robust under full-suite load). */
async function settle(
  service: ExecutionMainService,
  scope: { projectId: string; sessionId: string },
  taskId: string,
  status: string,
): Promise<void> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    await service.heartbeat();
    const detail = await service.run(EXECUTION_CHANNELS.DETAIL, { ...scope, taskId });
    if (detail.task.status === status) return;
    if (Date.now() > deadline)
      throw new Error(`task stayed ${detail.task.status}, expected ${status}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('M13 Main execution service', () => {
  it('runs Generate through the session, reports changes and keeps paths out of DTOs', async () => {
    const exported = await exportWorkflow(fixture);
    const runtime = fakeRuntime();
    const session = {
      current: {
        projectId: fixture.projectId,
        sessionId: 'session-a',
        projectRoot: fixture.root,
        readOnly: false,
      } as ExecutionActiveSession | null,
    };
    const opened: string[] = [];
    const events: ExecutionChangedEvent[] = [];
    const service = main(runtime, session, { opened, events });
    const scope = { projectId: fixture.projectId, sessionId: 'session-a' };

    const sources = await service.run(EXECUTION_CHANNELS.SOURCES, scope);
    expect(sources.runtime).toEqual({ available: true, endpoint: 'http://127.0.0.1:8188' });
    const group = sources.groups[0];
    expect(group?.workflowPackageId).toBe(exported.record.result.exportId);
    const unit = group?.units[0];
    const created = await service.run(EXECUTION_CHANNELS.CREATE, {
      ...scope,
      workflowRecordId: group?.workflowRecordId ?? '',
      generationSegmentId: unit?.generationSegmentId ?? '',
    });
    expect(created.statusLabel).toBe('等待中');
    await settle(service, scope, created.id, 'RUNNING');
    let detail = await service.run(EXECUTION_CHANNELS.DETAIL, { ...scope, taskId: created.id });
    expect(detail.task.status).toBe('RUNNING');
    expect(detail.task.statusLabel).toBe('运行中');
    expect(detail.task.canCancel).toBe(true);
    runtime.finish();
    await settle(service, scope, created.id, 'COMPLETED');
    detail = await service.run(EXECUTION_CHANNELS.DETAIL, { ...scope, taskId: created.id });
    expect(detail.task.statusLabel).toBe('完成');
    expect(detail.transitions.map((item) => item.toLabel)).toEqual([
      '等待中',
      '正在验证',
      '准备就绪',
      '运行中',
      '正在处理输出',
      '完成',
    ]);
    expect(detail.results).toHaveLength(1);
    expect(detail.results[0]?.available).toBe(true);
    expect(JSON.stringify(detail)).not.toContain(fixture.root);
    expect(JSON.stringify(detail)).not.toMatch(/assets[\\/]generated/u);
    expect(events.map((event) => event.status)).toContain('COMPLETED');

    await service.run(EXECUTION_CHANNELS.OPEN_RESULT, {
      ...scope,
      taskId: created.id,
      resultId: detail.results[0]?.id ?? '',
    });
    expect(opened[0]?.startsWith(fixture.root)).toBe(true);

    const list = await service.run(EXECUTION_CHANNELS.LIST, scope);
    expect(list.tasks.map((task) => task.id)).toEqual([created.id]);
    expect(list.tasks[0]?.canRetry).toBe(true);
    service.dispose();
  }, 120_000);

  it('refuses stale sessions, malformed requests and writes to read-only projects', async () => {
    const session = {
      current: {
        projectId: fixture.projectId,
        sessionId: 'session-b',
        projectRoot: fixture.root,
        readOnly: true,
      } as ExecutionActiveSession | null,
    };
    const service = main(fakeRuntime(), session);
    const scope = { projectId: fixture.projectId, sessionId: 'session-b' };
    expect((await service.run(EXECUTION_CHANNELS.LIST, scope)).tasks).toEqual([]);
    expect(
      await codeOf(
        service.run(EXECUTION_CHANNELS.CREATE, {
          ...scope,
          workflowRecordId: randomUUID(),
          generationSegmentId: randomUUID(),
        }),
      ),
    ).toBe('HAIRUIBO_EXE_E_0009');
    expect(await codeOf(service.run(EXECUTION_CHANNELS.LIST, { ...scope, sessionId: 'old' }))).toBe(
      'HAIRUIBO_EXE_E_0008',
    );
    expect(await codeOf(service.run(EXECUTION_CHANNELS.LIST, { ...scope, extra: 1 }))).toBe(
      'HAIRUIBO_EXE_E_0001',
    );
    expect(await codeOf(service.run(EXECUTION_CHANNELS.DETAIL, { ...scope, taskId: '../x' }))).toBe(
      'HAIRUIBO_EXE_E_0001',
    );
    session.current = null;
    expect(await codeOf(service.run(EXECUTION_CHANNELS.LIST, scope))).toBe('HAIRUIBO_EXE_E_0008');
    expect(executionIpcError(new ExecutionFailureError('MODEL_MISSING')).message).toMatch(/节点/u);
    expect(executionIpcError(new Error('C:\\secret\\path')).message).toBe(
      '生成任务操作未完成，请重试。',
    );
  });

  it('resumes a running task after an application restart (new Main service, same project DB)', async () => {
    const exported = await exportWorkflow(fixture);
    const runtime = fakeRuntime();
    const session = {
      current: {
        projectId: fixture.projectId,
        sessionId: 'before-restart',
        projectRoot: fixture.root,
        readOnly: false,
      } as ExecutionActiveSession | null,
    };
    const first = main(runtime, session);
    const scope = { projectId: fixture.projectId, sessionId: 'before-restart' };
    const created = await first.run(EXECUTION_CHANNELS.CREATE, {
      ...scope,
      workflowRecordId: exported.record.id,
      generationSegmentId: exported.units[0]?.generationSegmentId ?? '',
    });
    await settle(first, scope, created.id, 'RUNNING');
    expect(
      (await first.run(EXECUTION_CHANNELS.DETAIL, { ...scope, taskId: created.id })).task.status,
    ).toBe('RUNNING');
    first.dispose();

    // "Restart": a new session id and a new Main service over the same project database.
    session.current = {
      ...(session.current as ExecutionActiveSession),
      sessionId: 'after-restart',
    };
    const second = main(runtime, session);
    const after = { projectId: fixture.projectId, sessionId: 'after-restart' };
    runtime.finish();
    await settle(second, after, created.id, 'COMPLETED');
    const detail = await second.run(EXECUTION_CHANNELS.DETAIL, { ...after, taskId: created.id });
    expect(detail.task.status).toBe('COMPLETED');
    expect(detail.transitions).toHaveLength(6);
    second.dispose();
  }, 120_000);
});

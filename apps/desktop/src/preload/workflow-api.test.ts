import { it, expect, vi } from 'vitest';
import { WORKFLOW_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';
import type { WorkflowRequestScope, IpcChannel, IpcResponseMap } from '@hairuibo/ipc-contracts';
import * as apiModule from './workflow-api';
it('preload exposes typed named Workflow operations without raw filesystem or execution methods', () => {
  expect(apiModule.createWorkflowApi).toBeTypeOf('function');
  const api = apiModule.createWorkflowApi(vi.fn());
  expect(Object.keys(api).sort()).toEqual(
    [
      'CONTEXT',
      'SOURCE',
      'IMPORT',
      'SAVE_TEMPLATE',
      'INSPECT_TEMPLATE',
      'CHECK',
      'EXPORT',
      'RECORDS',
      'OPEN_RECORD',
      'CANCEL',
    ].sort(),
  );
  expect(api).not.toHaveProperty('readFile');
  expect(api).not.toHaveProperty('execute');
});
it('transport failures expose a Chinese error without internal SQL or paths', async () => {
  const api = apiModule.createWorkflowApi(async () => {
    throw new Error('SELECT * FROM private C:/private.sqlite token=secret');
  });
  await expect(
    api.IMPORT({
      projectId: 'contract-only',
      sessionId: 'contract-only',
      requestId: 'contract-only',
    }),
  ).rejects.toThrow('工作流');
});
it('typed Main error envelopes preserve the actionable Chinese reason', async () => {
  const invoke = <T extends IpcChannel>(): Promise<
    T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown
  > =>
    Promise.resolve({
      ok: false,
      error: { code: 'HAIRUIBO_WF_E_0001', message: '需要重新适配生成内容' },
    }) as Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown>;
  const api = apiModule.createWorkflowApi(invoke);
  await expect(
    api.IMPORT({
      projectId: 'contract-only',
      sessionId: 'contract-only',
      requestId: 'contract-only',
    }),
  ).rejects.toThrow('需要重新适配生成内容');
});
it('every typed workflow method invokes exactly its registered channel', async () => {
  const called = vi.fn();
  const invoke = <T extends IpcChannel>(
    channel: T,
    ...args: unknown[]
  ): Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown> => {
    called(channel, ...args);
    return Promise.resolve({ ok: true, value: {} }) as Promise<
      T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown
    >;
  };
  const api = apiModule.createWorkflowApi(invoke);
  const request = {
    projectId: 'test-contract-only',
    sessionId: 'test-session',
    requestId: 'test-request',
  };
  for (const key of Object.keys(WORKFLOW_CHANNELS) as (keyof typeof WORKFLOW_CHANNELS)[]) {
    expect(isAllowedChannel(WORKFLOW_CHANNELS[key])).toBe(true);
    await (api[key] as (request: WorkflowRequestScope) => Promise<unknown>)(request);
    expect(called).toHaveBeenLastCalledWith(WORKFLOW_CHANNELS[key], request);
  }
});

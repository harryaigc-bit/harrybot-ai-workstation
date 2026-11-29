// AUTHORED TEST DOUBLE: an in-memory RuntimeAdapter with scripted behaviour (not ComfyUI).
import { randomUUID } from 'node:crypto';
import { ExecutionFailureError } from '@hairuibo/execution-domain';

export function createFakeRuntime(options = {}) {
  const executions = new Map();
  const runtime = {
    kind: 'COMFYUI',
    available: true,
    endpoint: 'http://127.0.0.1:8188',
    prepared: [],
    submitted: [],
    cancelled: [],
    prepareError: options.prepareError ?? null,
    submitError: options.submitError ?? null,
    /** Called inside submit before returning (to simulate concurrent actions). */
    onSubmit: null,
    /** A09 fault injection. */
    cancelOutcome: null,
    cancelError: null,
    queryError: null,
    readOutputErrors: 0,
    queries: 0,
    reads: 0,
    availability() {
      return {
        available: runtime.available,
        endpoint: runtime.available ? (runtime.reportedEndpoint ?? runtime.endpoint) : null,
        runtimeVersion: 'fake-1',
      };
    },
    async prepare(unit) {
      if (!runtime.available) throw new ExecutionFailureError('PROVIDER_UNAVAILABLE');
      runtime.prepared.push(unit);
      if (runtime.prepareError) throw runtime.prepareError;
    },
    async submit(unit) {
      if (runtime.submitError) throw runtime.submitError;
      const executionId = randomUUID();
      executions.set(executionId, {
        state: 'QUEUED',
        outputs: options.outputs ?? null,
        detail: null,
      });
      runtime.submitted.push({ executionId, unit });
      await runtime.onSubmit?.(executionId);
      return {
        executionId,
        clientId: 'fake-client',
        endpoint: runtime.endpoint,
        runtimeVersion: 'fake-1',
        workflowName: `哈睿波特执行 ${unit.taskId.slice(0, 8)}`,
        queuePosition: 0,
      };
    },
    async queryStatus(executionId) {
      runtime.queries += 1;
      if (!runtime.available) throw new ExecutionFailureError('PROVIDER_UNAVAILABLE');
      if (runtime.queryError) throw runtime.queryError;
      const execution = executions.get(executionId);
      if (!execution) return { state: 'UNKNOWN', queuePosition: null, detail: null };
      return {
        state: execution.state,
        queuePosition: execution.state === 'QUEUED' ? 0 : null,
        detail: execution.detail,
      };
    },
    async cancel(executionId) {
      const execution = executions.get(executionId);
      runtime.cancelled.push(executionId);
      if (runtime.cancelError) throw runtime.cancelError;
      if (runtime.cancelOutcome) return runtime.cancelOutcome;
      if (!execution || !['QUEUED', 'EXECUTING'].includes(execution.state)) return 'NOT_ACTIVE';
      execution.state = 'CANCELLED';
      return 'CANCELLED';
    },
    async collectResult(executionId) {
      const execution = executions.get(executionId);
      if (!execution?.outputs?.length) throw new ExecutionFailureError('OUTPUT_MISSING');
      return execution.outputs;
    },
    async readOutput() {
      runtime.reads += 1;
      if (runtime.readOutputErrors > 0) {
        runtime.readOutputErrors -= 1;
        throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', '网络中断（测试）');
      }
      return options.bytes ?? new Uint8Array([1, 2, 3]);
    },
    set(executionId, state, detail = null) {
      const execution = executions.get(executionId);
      execution.state = state;
      execution.detail = detail;
    },
    forget(executionId) {
      executions.delete(executionId);
    },
  };
  return runtime;
}

export const IMAGE_OUTPUT = {
  nodeId: '9',
  filename: 'hairuibo_00001_.png',
  subfolder: '',
  storage: 'output',
  kind: 'IMAGE',
  mimeType: 'image/png',
};

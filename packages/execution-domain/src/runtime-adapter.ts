import type { ExecutionRuntimeKind } from './execution-task';
import type { RuntimeOutputDescriptor } from './result-asset';
export interface RuntimeWorkflowUnit {
  taskId: string;
  workflowPackageId: string;
  packageLocation: string;
  generationSegmentId: string;
  promptText: string;
  label: string;
}
export interface RuntimeAvailability {
  available: boolean;
  endpoint: string | null;
  runtimeVersion: string | null;
}
export interface RuntimeSubmission {
  executionId: string;
  clientId: string;
  endpoint: string;
  runtimeVersion: string | null;
  workflowName: string | null;
  queuePosition: number | null;
}
export type RuntimeExecutionState =
  | 'QUEUED'
  | 'EXECUTING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  /** The runtime no longer knows the execution (for example ComfyUI was restarted). */
  | 'UNKNOWN';
export interface RuntimeStatusReport {
  state: RuntimeExecutionState;
  queuePosition: number | null;
  detail: string | null;
}
export type RuntimeCancelOutcome = 'CANCELLED' | 'REQUESTED' | 'NOT_ACTIVE' | 'NOT_SUPPORTED';
export interface RuntimeAdapter {
  readonly kind: ExecutionRuntimeKind;
  availability(): RuntimeAvailability;
  prepare(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<void>;
  submit(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<RuntimeSubmission>;
  queryStatus(executionId: string, signal: AbortSignal): Promise<RuntimeStatusReport>;
  cancel(executionId: string, signal: AbortSignal): Promise<RuntimeCancelOutcome>;
  collectResult(executionId: string, signal: AbortSignal): Promise<RuntimeOutputDescriptor[]>;
  readOutput(output: RuntimeOutputDescriptor, signal: AbortSignal): Promise<Uint8Array>;
}

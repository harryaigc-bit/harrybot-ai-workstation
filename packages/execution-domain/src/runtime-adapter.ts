/* global AbortSignal */
/**
 * Runtime abstraction between an Execution Task and the runtime that performs generation.
 *
 * The adapter only submits a prepared workflow unit, tracks the runtime execution id, reports status,
 * cancels and collects outputs. It never edits workflows, installs models or performs inference
 * itself. Failures are thrown as ExecutionFailureError with an M13 failure code.
 */
import type { ExecutionRuntimeKind } from './execution-task';
import type { RuntimeOutputDescriptor } from './result-asset';

/** The workflow unit to execute: one generation unit of one M11 workflow package directory. */
export interface RuntimeWorkflowUnit {
  taskId: string;
  workflowPackageId: string;
  /** Absolute directory of the completed M11 package, owned by the current project. */
  packageLocation: string;
  generationSegmentId: string;
  /** Exact Prompt Version text that the compiled graph must still carry. */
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
  /** Bounded runtime error text for FAILED. */
  detail: string | null;
}

/**
 * Cancellation never affects other executions:
 * - CANCELLED: the runtime confirmed that THIS execution was removed or interrupted.
 * - REQUESTED: a targeted stop was sent but not yet confirmed; the caller keeps polling.
 * - NOT_ACTIVE: the runtime no longer queues or runs it (finished or unknown); re-check status.
 * - NOT_SUPPORTED: it is running and the runtime cannot stop only this execution; nothing was sent.
 */
export type RuntimeCancelOutcome = 'CANCELLED' | 'REQUESTED' | 'NOT_ACTIVE' | 'NOT_SUPPORTED';

export interface RuntimeAdapter {
  readonly kind: ExecutionRuntimeKind;
  availability(): RuntimeAvailability;
  /** Validation-stage checks against the unit and the live runtime; throws on any blocker. */
  prepare(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<void>;
  submit(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<RuntimeSubmission>;
  queryStatus(executionId: string, signal: AbortSignal): Promise<RuntimeStatusReport>;
  cancel(executionId: string, signal: AbortSignal): Promise<RuntimeCancelOutcome>;
  /** Output files of a finished execution (locations only). */
  collectResult(executionId: string, signal: AbortSignal): Promise<RuntimeOutputDescriptor[]>;
  /** Exact bytes of one collected output. */
  readOutput(output: RuntimeOutputDescriptor, signal: AbortSignal): Promise<Uint8Array>;
}

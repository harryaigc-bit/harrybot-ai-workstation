/** Contract violations inside the execution domain (malformed records, illegal transitions). */
export type ExecutionContractErrorCode =
  'ILLEGAL_TRANSITION' | 'INVALID_TASK' | 'INVALID_RESULT' | 'INVALID_FAILURE' | 'INVALID_OUTPUT';

export class ExecutionContractError extends Error {
  constructor(
    readonly code: ExecutionContractErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ExecutionContractError';
  }
}

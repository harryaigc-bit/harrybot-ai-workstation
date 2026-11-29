/**
 * HairuiboError - Custom error class for all Hairuibo errors.
 *
 * Every error in the system must be a HairuiboError with a valid error code
 * from @hairuibo/error-codes.
 */

import type { HairuiboErrorCode } from './error-codes';

/**
 * Custom error class that carries a structured error code and optional context.
 */
export class HairuiboError extends Error {
  public readonly code: HairuiboErrorCode;
  public readonly context?: Record<string, unknown>;

  constructor(code: HairuiboErrorCode, message: string, context?: Record<string, unknown>) {
    super(message);
    this.name = 'HairuiboError';
    this.code = code;
    this.context = context;
  }

  /** String representation includes code for easy debugging */
  override toString(): string {
    const ctx = this.context ? ` ${JSON.stringify(this.context)}` : '';
    return `${this.name}: [${this.code}] ${this.message}${ctx}`;
  }

  /** JSON-serializable representation */
  toJSON(): {
    name: string;
    code: HairuiboErrorCode;
    message: string;
    context?: Record<string, unknown>;
  } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.context ? { context: this.context } : {}),
    };
  }
}

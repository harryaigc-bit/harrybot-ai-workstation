import type { HairuiboErrorCode } from './error-codes';
export class HairuiboError extends Error {
  public readonly code: HairuiboErrorCode;
  public readonly context?: Record<string, unknown>;
  constructor(code: HairuiboErrorCode, message: string, context?: Record<string, unknown>) {
    super(message);
    this.name = 'HairuiboError';
    this.code = code;
    this.context = context;
  }
  override toString(): string {
    const ctx = this.context ? ` ${JSON.stringify(this.context)}` : '';
    return `${this.name}: [${this.code}] ${this.message}${ctx}`;
  }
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

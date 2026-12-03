/**
 * Logger interface and implementations.
 *
 * All logging in the project must go through ILogger.
 * Production minimum level: info
 * Development minimum level: debug or trace
 */

import type { HairuiboErrorCode } from '@hairuibo/error-codes';
import type { LogModule } from './log-module';
import type { LogLevel } from './log-level';
import { isLogLevelEnabled } from './log-level';

/** Structured log entry */
export interface LogEntry {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly module: LogModule;
  readonly message: string;
  readonly errorCode?: HairuiboErrorCode;
  readonly context?: Record<string, unknown>;
}

/** Logger interface - all loggers must implement this */
export interface ILogger {
  trace(message: string, context?: Record<string, unknown>): void;
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
  error(message: string, errorCode: HairuiboErrorCode, context?: Record<string, unknown>): void;
}

const SENSITIVE_KEY_PATTERN = /password|token|api[_-]?key|secret|authorization|cookie|session|credential/i;

/** Sanitize context by removing sensitive keys */
export function sanitizeContext(context: Record<string, unknown>): Record<string, unknown> {
  const seen = new WeakSet<object>();
  function clean(value: unknown, depth: number): unknown {
    if (typeof value === 'bigint') return value.toString();
    if (!value || typeof value !== 'object') return value;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (value instanceof Error) return { name: value.name, message: value.message };
    if (ArrayBuffer.isView(value)) return `[Binary ${value.byteLength} bytes]`;
    if (depth >= 16 || seen.has(value)) return '[REDACTED]';
    seen.add(value);
    let result: unknown;
    if (Array.isArray(value)) {
      result = value.map((item) => clean(item, depth + 1));
    } else if (value instanceof Map) {
      result = Object.fromEntries(
        [...value.entries()].map(([key, item]) => {
          const name = String(key);
          return [name, SENSITIVE_KEY_PATTERN.test(name) ? '[REDACTED]' : clean(item, depth + 1)];
        }),
      );
    } else if (value instanceof Set) {
      result = [...value].map((item) => clean(item, depth + 1));
    } else {
      result = Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : clean(item, depth + 1),
        ]),
      );
    }
    seen.delete(value);
    return result;
  }
  return clean(context, 0) as Record<string, unknown>;
}

/** Format a log entry as a string */
export function formatLogEntry(entry: LogEntry): string {
  const ts = entry.timestamp;
  const level = entry.level.toUpperCase().padEnd(5);
  const mod = entry.module;
  const code = entry.errorCode ? ` [${entry.errorCode}]` : '';
  let ctx = '';
  if (entry.context) {
    try {
      ctx = ` ${JSON.stringify(entry.context)}`;
    } catch {
      ctx = ' [Unserializable context]';
    }
  }
  return `[${ts}] [${level}] [${mod}]${code} ${entry.message}${ctx}`;
}

/** Base logger with module and level filtering */
export abstract class BaseLogger implements ILogger {
  protected readonly module: LogModule;
  protected readonly minLevel: LogLevel;

  constructor(module: LogModule, minLevel: LogLevel = 'info') {
    this.module = module;
    this.minLevel = minLevel;
  }

  trace(message: string, context?: Record<string, unknown>): void {
    if (isLogLevelEnabled('trace', this.minLevel)) {
      this.writeLog('trace', message, undefined, context);
    }
  }

  debug(message: string, context?: Record<string, unknown>): void {
    if (isLogLevelEnabled('debug', this.minLevel)) {
      this.writeLog('debug', message, undefined, context);
    }
  }

  info(message: string, context?: Record<string, unknown>): void {
    if (isLogLevelEnabled('info', this.minLevel)) {
      this.writeLog('info', message, undefined, context);
    }
  }

  warn(message: string, context?: Record<string, unknown>): void {
    if (isLogLevelEnabled('warn', this.minLevel)) {
      this.writeLog('warn', message, undefined, context);
    }
  }

  error(message: string, context?: Record<string, unknown>): void;
  error(message: string, errorCode: HairuiboErrorCode, context?: Record<string, unknown>): void;
  error(
    message: string,
    errorCodeOrContext?: HairuiboErrorCode | Record<string, unknown>,
    context?: Record<string, unknown>,
  ): void {
    if (isLogLevelEnabled('error', this.minLevel)) {
      if (typeof errorCodeOrContext === 'string') {
        this.writeLog('error', message, errorCodeOrContext, context);
      } else {
        this.writeLog('error', message, undefined, errorCodeOrContext);
      }
    }
  }

  protected abstract writeLog(
    level: LogLevel,
    message: string,
    errorCode?: HairuiboErrorCode,
    context?: Record<string, unknown>,
  ): void;
}

/** Console-based logger for development */
export class ConsoleLogger extends BaseLogger {
  constructor(module: LogModule, minLevel: LogLevel = 'debug') {
    super(module, minLevel);
  }

  protected writeLog(
    level: LogLevel,
    message: string,
    errorCode?: HairuiboErrorCode,
    context?: Record<string, unknown>,
  ): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      module: this.module,
      message,
      ...(errorCode ? { errorCode } : {}),
      ...(context ? { context: sanitizeContext(context) } : {}),
    };
    const formatted = formatLogEntry(entry);
    const consoleFn =
      // eslint-disable-next-line no-console -- Logger intentionally uses console output
      level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
    consoleFn(formatted);
  }
}

/** Create a child logger with a specific module */
export function createLogger(module: LogModule, minLevel?: LogLevel): ILogger {
  return new ConsoleLogger(module, minLevel);
}

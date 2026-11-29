/**
 * Log Level definitions.
 */

/** Log severity levels, ordered from most to least verbose */
export const LOG_LEVELS = {
  trace: 0,
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
} as const;

/** Log level type */
export type LogLevel = keyof typeof LOG_LEVELS;

/** Numeric log level for comparison */
export type LogLevelValue = (typeof LOG_LEVELS)[LogLevel];

/** Check if a log level is at or above the minimum threshold */
export function isLogLevelEnabled(level: LogLevel, minLevel: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[minLevel];
}

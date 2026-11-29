/**
 * Timestamp Utilities
 *
 * All timestamps are stored as ISO 8601 strings in SQLite.
 */

/** Get current timestamp as ISO 8601 string */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Convert a Date to ISO 8601 string */
export function toIso(date: Date): string {
  return date.toISOString();
}

/** Parse an ISO 8601 string to a Date */
export function fromIso(iso: string): Date {
  return new Date(iso);
}

/** Check if a string is a valid ISO 8601 timestamp */
export function isValidIso(value: string): boolean {
  const date = new Date(value);
  return !isNaN(date.getTime()) && value === date.toISOString();
}

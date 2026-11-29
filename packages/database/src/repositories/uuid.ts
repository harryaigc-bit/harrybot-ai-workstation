/**
 * UUID Generation Utility
 *
 * All entity IDs use UUID v4 for uniqueness.
 */

import { randomUUID } from 'node:crypto';

/** Generate a new UUID v4 string */
export function generateUuid(): string {
  return randomUUID();
}

/** Check if a string is a valid UUID v4 format */
export function isValidUuid(value: string): boolean {
  const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return UUID_V4_REGEX.test(value);
}

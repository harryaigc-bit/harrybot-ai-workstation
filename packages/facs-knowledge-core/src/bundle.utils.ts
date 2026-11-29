/**
 * Small pure helpers: hashing, JSON parsing, deep freeze, semver compare.
 */

import { createHash } from 'node:crypto';
import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';

/** Lowercase hex SHA-256 of bytes. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Parse UTF-8 JSON (BOM tolerated). Throws with the given code on failure. */
export function parseJsonBytes(
  bytes: Uint8Array,
  path: string,
  code: (typeof FACS_KNOWLEDGE_ERROR_CODES)[keyof typeof FACS_KNOWLEDGE_ERROR_CODES],
): unknown {
  let text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HairuiboError(code, 'Bundle file is not valid JSON', { path });
  }
}

/** Recursively freeze a parsed JSON value so committed state is immutable. */
export function deepFreeze<TValue>(value: TValue): TValue {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

const SEMVER = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

/** Parse "MAJOR.MINOR.PATCH" (no pre-release). Returns null when invalid. */
export function parseSemver(version: string): [number, number, number] | null {
  const match = SEMVER.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Compare two parsed semver tuples. */
export function compareSemver(
  left: [number, number, number],
  right: [number, number, number],
): number {
  for (let index = 0; index < 3; index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** True when value is a plain JSON object. */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

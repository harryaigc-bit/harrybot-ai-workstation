import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';

export function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT,
    'Invalid portfolio production contract.',
  );
}
export function invalidParent(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
    'Portfolio reference has an invalid parent.',
  );
}
export function invalidOwner(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
    'Portfolio data belongs to another Project.',
  );
}
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function exact(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!record(value) || Object.keys(value).some((key) => !fields.includes(key))) invalid();
  return value;
}
export function uuid(value: unknown): void {
  if (typeof value !== 'string') invalid();
  try {
    assertPromptSourceId(value, 'portfolio reference');
  } catch {
    invalid();
  }
}
export function archiveId(value: unknown): void {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value)) invalid();
}
export function opaqueArchiveId(value: unknown): void {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 2048 ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    invalid();
}
export function text(value: unknown, max = 2000, allowEmpty = false): void {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) invalid();
}
export function finite(value: unknown, minimum = 0): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) invalid();
}
export function order(value: unknown): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalid();
}
export function iso(value: unknown): void {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    invalid();
}
export function provenance(value: unknown): void {
  const data = exact(value, [
    'sourceId',
    'sourceRevision',
    'createdAt',
    'confirmed',
    'sourceFingerprint',
  ]);
  opaqueArchiveId(data['sourceId']);
  if (data['sourceRevision'] !== null) text(data['sourceRevision'], 256);
  iso(data['createdAt']);
  if (typeof data['confirmed'] !== 'boolean') invalid();
  if (data['sourceFingerprint'] !== undefined) text(data['sourceFingerprint'], 512);
}

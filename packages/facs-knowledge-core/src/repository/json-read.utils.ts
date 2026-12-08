import { isJsonObject } from '../bundle.utils';
export type JsonRecord = Readonly<Record<string, unknown>>;
export function asRecord(value: unknown): JsonRecord {
  return isJsonObject(value) ? value : {};
}
export function asRecordList(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}
export function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}
export function reqStr(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
export function strList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}
export function bool(value: unknown): boolean {
  return value === true;
}
export function slug(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Exact request schemas for Main-owned IPC handlers (Pre-M14).
 *
 * A schema lists every allowed field with a checker. Unknown fields, missing required fields
 * and wrongly typed values are refused with a structured Chinese error BEFORE any service
 * runs. Values are checked only for shape and size; business validation stays in the services.
 */

import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

export interface FieldCheck {
  readonly test: (value: unknown) => boolean;
  readonly label: string;
}

/** A non-empty, bounded string. */
export const str = (max = 1000): FieldCheck => ({
  label: '文字',
  test: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= max,
});
/** A string that may be empty (still bounded). */
export const text = (max = 200_000): FieldCheck => ({
  label: '文字',
  test: (v) => typeof v === 'string' && v.length <= max,
});
/** An identifier: bounded, no control characters or path separators. */
export const id: FieldCheck = {
  label: '标识',
  test: (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v),
};
export const bool: FieldCheck = { label: '布尔值', test: (v) => typeof v === 'boolean' };
export const int = (min = 0, max = 1_000_000): FieldCheck => ({
  label: '整数',
  test: (v) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max,
});
export const oneOf = (values: readonly string[]): FieldCheck => ({
  label: '取值',
  test: (v) => typeof v === 'string' && values.includes(v),
});
export const nullable = (inner: FieldCheck): FieldCheck => ({
  label: inner.label,
  test: (v) => v === null || inner.test(v),
});
export const listOf = (inner: FieldCheck, max = 10_000): FieldCheck => ({
  label: '列表',
  test: (v) => Array.isArray(v) && v.length <= max && v.every((item) => inner.test(item)),
});
/** A string holding valid JSON (bounded), or any bounded string when `json` is false. */
export const jsonText = (max = 100_000): FieldCheck => ({
  label: 'JSON 文字',
  test: (v) => {
    if (typeof v !== 'string' || v.length > max) return false;
    try {
      JSON.parse(v);
      return true;
    } catch {
      return false;
    }
  },
});
export const obj: FieldCheck = {
  label: '对象',
  test: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
};

export interface Schema {
  readonly required?: Readonly<Record<string, FieldCheck>>;
  readonly optional?: Readonly<Record<string, FieldCheck>>;
}

function bad(message: string, field?: string): HairuiboError {
  return new HairuiboError(
    PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    message,
    field ? { field: field.slice(0, 48) } : undefined,
  );
}

/** Validate a request against an exact schema and return it as a record. */
export function validateRequest(request: unknown, schema: Schema): Record<string, unknown> {
  if (typeof request !== 'object' || request === null || Array.isArray(request)) {
    throw bad('请求参数无效：必须是对象');
  }
  const record = request as Record<string, unknown>;
  const required = schema.required ?? {};
  const optional = schema.optional ?? {};
  for (const key of Object.keys(record)) {
    if (!(key in required) && !(key in optional)) {
      throw bad('请求参数无效：包含不支持的字段', key);
    }
  }
  for (const [key, check] of Object.entries(required)) {
    if (!check.test(record[key])) throw bad(`请求参数无效：${key} 缺失或不符合要求`, key);
  }
  for (const [key, check] of Object.entries(optional)) {
    if (record[key] !== undefined && !check.test(record[key])) {
      throw bad(`请求参数无效：${key} 不符合要求`, key);
    }
  }
  return record;
}

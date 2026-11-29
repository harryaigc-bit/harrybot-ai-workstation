/**
 * Turns the engine's field-by-field comparison of a library entry and the project's snapshot into the
 * rows the author should see. The snapshot is stored as a separate entry, so the comparison also
 * reports bookkeeping (a "[Snapshot]" name prefix, who created it, where it came from); only
 * differences in what the author wrote are listed, with the professional fields named and
 * lists / parts shown as text.
 */
import type { LibraryFieldMeta, LibraryMeta } from './library-meta';
import { fieldText } from './field-text';

export interface RawDifference {
  readonly field: string;
  readonly changeType: string;
  readonly sourceValue: unknown;
  readonly targetValue: unknown;
}

export interface DiffRow {
  readonly key: string;
  readonly label: string;
  readonly global: string;
  readonly project: string;
}

const BOOKKEEPING = new Set([
  'id',
  'sourceIdentity',
  'sourceType',
  'sourceVersion',
  'sourceFingerprint',
  'isBuiltIn',
  'sortOrder',
  'metadata',
  'createdAt',
  'updatedAt',
]);

const SNAPSHOT_PREFIX = '[Snapshot] ';
const BASE_LABELS: Readonly<Record<string, string>> = {
  name: '名称',
  description: '简介',
  category: '分类',
  contentJson: '专业内容',
};

function fieldsOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const fields = (parsed as Record<string, unknown>)['fields'];
      if (typeof fields === 'object' && fields !== null && !Array.isArray(fields)) {
        return fields as Record<string, unknown>;
      }
    }
  } catch {
    // An unreadable content block is shown as it is below.
  }
  return {};
}

const plain = (value: unknown): string =>
  value === null || value === undefined || value === ''
    ? '—'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value);

function showField(field: LibraryFieldMeta | undefined, value: unknown): string {
  if (!field) return plain(value);
  const text = fieldText(field, value);
  return text === '' ? '—' : text.replace(/\n/gu, '、');
}

export function diffRows(
  differences: readonly RawDifference[],
  library: LibraryMeta | undefined,
): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const difference of differences) {
    if (BOOKKEEPING.has(difference.field)) continue;
    if (difference.field === 'name') {
      const target = plain(difference.targetValue).replace(SNAPSHOT_PREFIX, '');
      if (target === plain(difference.sourceValue)) continue;
      rows.push({
        key: 'name',
        label: BASE_LABELS['name'] ?? '名称',
        global: plain(difference.sourceValue),
        project: target,
      });
      continue;
    }
    if (difference.field === 'contentJson') {
      const source = fieldsOf(difference.sourceValue);
      const target = fieldsOf(difference.targetValue);
      const unreadable = Object.keys(source).length === 0 && Object.keys(target).length === 0;
      if (unreadable) {
        rows.push({
          key: 'contentJson',
          label: BASE_LABELS['contentJson'] ?? '专业内容',
          global: plain(difference.sourceValue),
          project: plain(difference.targetValue),
        });
        continue;
      }
      for (const key of new Set([...Object.keys(source), ...Object.keys(target)])) {
        if (JSON.stringify(source[key]) === JSON.stringify(target[key])) continue;
        const meta = library?.fields.find((field) => field.key === key);
        rows.push({
          key,
          label: meta?.label ?? key,
          global: showField(meta, source[key]),
          project: showField(meta, target[key]),
        });
      }
      continue;
    }
    rows.push({
      key: difference.field,
      label: BASE_LABELS[difference.field] ?? difference.field,
      global: plain(difference.sourceValue),
      project: plain(difference.targetValue),
    });
  }
  return rows;
}

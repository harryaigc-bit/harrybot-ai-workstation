/**
 * Conversion between the validated field values of a generic library entry and the plain text the
 * author edits: a list is one item per line, a set of parts is one part per line (`名称 | 备注`).
 */
import type { LibraryFieldMeta } from './library-meta';

export interface Part {
  readonly name: string;
  readonly note?: string;
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export function partsOf(value: unknown): Part[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Part[] => {
    if (typeof item !== 'object' || item === null) return [];
    const record = item as Record<string, unknown>;
    if (typeof record['name'] !== 'string') return [];
    return [
      typeof record['note'] === 'string' && record['note'] !== ''
        ? { name: record['name'], note: record['note'] }
        : { name: record['name'] },
    ];
  });
}

/** The text a field shows in its editor. */
export function fieldText(field: LibraryFieldMeta, value: unknown): string {
  switch (field.kind) {
    case 'text':
      return typeof value === 'string' ? value : '';
    case 'textList':
      return stringList(value).join('\n');
    case 'parts':
      return partsOf(value)
        .map((part) => (part.note ? `${part.name} | ${part.note}` : part.name))
        .join('\n');
    default:
      return '';
  }
}

/** The value a field takes from the text the author typed (blank lines are dropped). */
export function fieldsFromText(field: LibraryFieldMeta, text: string): unknown {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  switch (field.kind) {
    case 'textList':
      return lines;
    case 'parts':
      return lines.map((line): Part => {
        const [name = '', ...rest] = line.split('|');
        const note = rest.join('|').trim();
        return note === '' ? { name: name.trim() } : { name: name.trim(), note };
      });
    default:
      return text;
  }
}

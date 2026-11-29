/** Shared safe parser for visualMetadata & JSON metadata fields across 角色库 tabs. */

export function parseJsonRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const VISUAL_METADATA_FIELDS: readonly {
  readonly key: string;
  readonly label: string;
}[] = [
  { key: 'bodyType', label: '体型体态' },
  { key: 'face', label: '面容神态' },
  { key: 'costumePalette', label: '服饰色系' },
  { key: 'signatureItems', label: '标志随身物' },
  { key: 'visualNotes', label: '视觉风格备注' },
];

export function readVisualMetadata(raw: string | null): Readonly<Record<string, string>> {
  const obj = parseJsonRecord(raw);
  if (!obj) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string' && value.trim() !== '') {
      out[key] = value.trim();
    } else if (Array.isArray(value)) {
      const joined = value
        .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        .map((item) => item.trim())
        .join(' · ');
      if (joined) out[key] = joined;
    }
  }
  return out;
}

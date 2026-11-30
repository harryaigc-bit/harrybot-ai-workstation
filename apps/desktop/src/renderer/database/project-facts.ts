/**
 * A project fact is what a project holds after a library entry was used: a binding to the Global
 * entry plus a snapshot of it. The snapshot is the project's own copy; this reads it for display.
 */
import type { LibraryKeyDto, WorkScopeBindResponse } from '@hairuibo/ipc-contracts';
import { libraryOfEntryType } from './library-meta';

export interface ProjectFact {
  readonly bindingId: string;
  readonly sourceEntryId: string;
  /** CURRENT, UPDATE_AVAILABLE, SOURCE_MISSING, DISCONNECTED or LOCAL_FORK. */
  readonly status: string;
  readonly relationship: string;
  readonly library: LibraryKeyDto | null;
  readonly name: string;
  readonly description: string | null;
  readonly entryType: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Reads one binding record; a snapshot that cannot be read still yields a fact with a placeholder name. */
export function factOf(record: WorkScopeBindResponse): ProjectFact {
  const snapshot = isRecord(record.snapshot) ? record.snapshot : null;
  const entry = snapshot ? parseJson(snapshot['snapshotPayload']) : null;
  // The snapshot carries the serialized entry as `entryRecord` (older snapshots hold it flat).
  const nested = isRecord(entry) && isRecord(entry['entryRecord']) ? entry['entryRecord'] : null;
  const entryRecord = nested ?? (isRecord(entry) ? entry : null);
  const content = entryRecord ? parseJson(entryRecord['contentJson']) : null;
  const fields = isRecord(content) && isRecord(content['fields']) ? { ...content['fields'] } : {};
  const scene = isRecord(entry) && isRecord(entry['sceneTemplatePayload'])
    ? entry['sceneTemplatePayload']
    : null;
  const template = isRecord(scene?.['template']) ? scene['template'] : null;
  for (const [key, value] of Object.entries({
    sceneDescription: scene?.['architecture'],
    lightingNote: scene?.['baseEnvironmentJson'],
    promptDescription: scene?.['visualTraitsJson'],
  })) {
    if (typeof value === 'string' && value.trim()) fields[key] = value;
  }
  const description = template?.['description'] ?? entryRecord?.['description'];
  const entryType =
    typeof entryRecord?.['entryType'] === 'string'
      ? entryRecord['entryType']
      : typeof entryRecord?.['category'] === 'string'
        ? entryRecord['category']
        : '';
  return {
    bindingId: record.binding.id,
    sourceEntryId: record.binding.sourceEntryId,
    status: record.status,
    relationship: record.binding.relationshipType,
    library: libraryOfEntryType(entryType) ?? null,
    name: typeof entryRecord?.['name'] === 'string' ? entryRecord['name'] : '（无法读取名称）',
    description: typeof description === 'string' ? description : null,
    entryType,
    fields,
  };
}

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  CURRENT: '与通用库一致',
  UPDATE_AVAILABLE: '通用库有更新',
  LOCAL_FORK: '已独立修改',
  SOURCE_MISSING: '通用库条目已不存在',
  DISCONNECTED: '已断联',
};

import { createHash } from 'node:crypto';
import { DatabaseEntryBindingSnapshotRepository } from '@hairuibo/database-entry-core';
import type { DatabaseClient } from '@hairuibo/database';
import type {
  SequenceTimelineDTO,
  DialogueTimelineDTO,
  DatabaseEntry,
} from '@hairuibo/database-entry-core';
import type { PromptSourceProvenance } from '@hairuibo/prompt-domain';
import type { M08PromptFactReaders } from '@hairuibo/prompt-engine';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
    'Bound Project snapshot is unavailable, ambiguous or invalid.',
  );
}

/** Reads existing portable snapshots; no auto-sync and no reconstruction from a changed Global source. */
export function createPromptPortableReaders(
  db: ReturnType<DatabaseClient['getDb']>,
  owner: () => string,
): {
  source(owner: string, id: string): PromptSourceProvenance | undefined;
  expression(id: string): ReturnType<M08PromptFactReaders['expression']> | undefined;
  action(id: string): SequenceTimelineDTO | undefined;
  dialogue(id: string): DialogueTimelineDTO | undefined;
  entry(id: string): DatabaseEntry | undefined;
} {
  const snapshots = new DatabaseEntryBindingSnapshotRepository(db);
  const sources = new Map<string, PromptSourceProvenance>();
  const pick = (
    family: 'sequence' | 'dialogue' | 'entry' | 'expression',
    sourceId: string,
    factOwner: string,
  ): Record<string, unknown> | undefined => {
    const key = `${factOwner}:${sourceId}`;
    sources.delete(key);
    const projectId = owner();
    const selected = snapshots.findForProjectByPayloadId(projectId, family, sourceId);
    if (!selected.length) return undefined;
    if (selected.length !== 1) return invalid();
    const snapshot = selected[0];
    if (!snapshot?.snapshotPayload || snapshot.snapshotPayload.length > 8 * 1024 * 1024)
      return invalid();
    let value: unknown;
    try {
      value = JSON.parse(snapshot.snapshotPayload);
    } catch {
      return invalid();
    }
    if (!record(value)) return invalid();
    // M08's declared snapshot checksum is a canonical domain checksum, not a raw JSON digest.
    // This observation records the actual payload bytes independently without changing that contract.
    sources.set(key, {
      owner: factOwner,
      sourceId,
      projectId,
      scope: 'PROJECT',
      revision: createHash('sha256').update(snapshot.snapshotPayload).digest('hex'),
      snapshotId: snapshot.id,
      bindingId: snapshot.linkId,
    });
    return value;
  };
  return {
    source: (factOwner: string, id: string): PromptSourceProvenance | undefined =>
      sources.get(`${factOwner}:${id}`),
    expression(id: string): ReturnType<M08PromptFactReaders['expression']> | undefined {
      const snapshot = pick('expression', id, 'Expression');
      if (!snapshot) return undefined;
      const payload = snapshot['expressionPayload'],
        entry = snapshot['entryRecord'];
      if (
        !record(payload) ||
        payload['schemaVersion'] !== 'hairuibo-expression-portable/1' ||
        !Array.isArray(payload['expressions'])
      )
        return invalid();
      const value: unknown = payload['expressions'].find(
        (item: unknown) =>
          record(item) && record(item['expression']) && item['expression']['id'] === id,
      );
      if (
        !record(value) ||
        !record(value['expression']) ||
        !record(value['performance']) ||
        value['performance']['expressionId'] !== id ||
        !Array.isArray(value['performance']['auComposition']) ||
        !Array.isArray(value['performance']['phases']) ||
        !record(entry) ||
        typeof entry['id'] !== 'string' ||
        typeof entry['name'] !== 'string'
      )
        return invalid();
      return {
        expression: value['expression'],
        performance: value['performance'],
        entry,
      } as unknown as ReturnType<M08PromptFactReaders['expression']>;
    },
    action(id: string): SequenceTimelineDTO | undefined {
      const snapshot = pick('sequence', id, 'ActionSequence');
      if (!snapshot) return undefined;
      const value = snapshot['sequencePayload'];
      if (
        !record(value) ||
        !record(value['sequence']) ||
        value['sequence']['id'] !== id ||
        !['participants', 'tracks', 'phases', 'trackPhases', 'videoRanges', 'interactions'].every(
          (field) => Array.isArray(value[field]),
        )
      )
        return invalid();
      return value as unknown as SequenceTimelineDTO;
    },
    dialogue(id: string): DialogueTimelineDTO | undefined {
      const snapshot = pick('dialogue', id, 'DialogueCase');
      if (!snapshot) return undefined;
      const value = snapshot['dialoguePayload'];
      if (
        !record(value) ||
        !record(value['dialogueCase']) ||
        value['dialogueCase']['id'] !== id ||
        !Array.isArray(value['participantSlots']) ||
        !Array.isArray(value['turns'])
      )
        return invalid();
      return value as unknown as DialogueTimelineDTO;
    },
    entry(id: string): DatabaseEntry | undefined {
      const snapshot = pick('entry', id, 'DatabaseEntry');
      if (!snapshot) return undefined;
      const value = snapshot['entryRecord'];
      if (
        !record(value) ||
        value['id'] !== id ||
        typeof value['name'] !== 'string' ||
        typeof value['entryType'] !== 'string'
      )
        return invalid();
      return value as unknown as DatabaseEntry;
    },
  };
}

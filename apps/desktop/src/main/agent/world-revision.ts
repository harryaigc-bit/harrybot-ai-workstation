import { createHash } from 'node:crypto';
import type { WorldEntryView } from '@hairuibo/story-engine';

export function worldEntryRevision(entry: WorldEntryView): string {
  return createHash('sha256').update(JSON.stringify(entry)).digest('hex');
}

export function worldEntryWithRevision(
  entry: WorldEntryView,
): WorldEntryView & { revision: string } {
  return { ...entry, revision: worldEntryRevision(entry) };
}

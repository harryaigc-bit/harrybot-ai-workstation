/**
 * Dialogue Domain Payload Contributor (M08-A16 Architecture Fix)
 *
 * Migrated from DatabaseBindingService hardcoded DIALOGUE branch.
 * Provides canonical payload for DIALOGUE entries.
 *
 * Canonical payload includes:
 * - dialogueCase
 * - participantSlots
 * - turns
 *
 * A07 and A08 share this single canonical source.
 */

import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import type { DialogueCaseService } from './dialogue-case-service';

/**
 * Contributor for DIALOGUE domain entries.
 * Handles DIALOGUE entries that have DialogueCase timeline data.
 */
export class DialogueDomainPayloadContributor implements DomainPayloadContributor {
  readonly key = 'DIALOGUE';
  private readonly dialogueCaseService?: DialogueCaseService;

  constructor(dialogueCaseService?: DialogueCaseService) {
    this.dialogueCaseService = dialogueCaseService;
  }

  supports(entry: DatabaseEntry): boolean {
    return entry.entryType === 'DIALOGUE';
  }

  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null {
    if (!this.dialogueCaseService) {
      return null;
    }

    const dialogueCase = this.dialogueCaseService.getDialogueCaseByEntryId(entry.id);
    if (!dialogueCase) {
      return null;
    }

    const timeline = this.dialogueCaseService.getTimeline(dialogueCase.id);

    return {
      key: 'dialoguePayload',
      payload: {
        dialogueCase: timeline.dialogueCase,
        participantSlots: timeline.participantSlots,
        turns: timeline.turns,
      },
    };
  }
}

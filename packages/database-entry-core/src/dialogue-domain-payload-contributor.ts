import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import type { DialogueCaseService } from './dialogue-case-service';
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

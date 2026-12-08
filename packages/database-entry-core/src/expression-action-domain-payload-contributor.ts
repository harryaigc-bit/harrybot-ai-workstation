import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import { ExpressionActionRepository } from './expression-action-repository';
export class ExpressionActionDomainPayloadContributor implements DomainPayloadContributor {
  readonly key = 'EXPRESSION_ACTION';
  private readonly eaRepo: ExpressionActionRepository;
  constructor(eaRepo: ExpressionActionRepository) {
    this.eaRepo = eaRepo;
  }
  supports(entry: DatabaseEntry): boolean {
    return entry.entryType === 'EXPRESSION_ACTION';
  }
  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null {
    const ea = this.eaRepo.findByEntryId(entry.id);
    if (!ea) {
      return null;
    }
    return {
      key: 'expressionActionPayload',
      payload: {
        id: ea.id,
        entryId: ea.entryId,
        expressionId: ea.expressionId,
        actionId: ea.actionId,
        relationType: ea.relationType,
        intensity: ea.intensity,
        phaseAlignment: ea.phaseAlignment,
        phaseOffsetMs: ea.phaseOffsetMs,
        emotionContext: ea.emotionContext,
        performanceNotes: ea.performanceNotes,
        promptDescription: ea.promptDescription,
        sortOrder: ea.sortOrder,
        metadata: ea.metadata,
      },
    };
  }
}

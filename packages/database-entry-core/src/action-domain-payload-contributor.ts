/**
 * Action Domain Payload Contributor (M08-A16 Architecture Fix)
 *
 * Migrated from DatabaseBindingService hardcoded ACTION branch.
 * Provides canonical payload for ACTION+SEQUENCE entries.
 *
 * Canonical payload includes:
 * - sequence
 * - participants
 * - tracks
 * - phases
 * - trackPhases
 * - videoRanges
 * - interactions
 *
 * A07 and A08 share this single canonical source.
 */

import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import type { ActionSequenceService } from './action-sequence-service';
import { ActionRepository } from './action-repository';

/**
 * Contributor for ACTION domain entries.
 * Handles ACTION entries with mode=SEQUENCE that have sequence timeline data.
 */
export class ActionDomainPayloadContributor implements DomainPayloadContributor {
  readonly key = 'ACTION';
  private readonly actionRepo: ActionRepository;
  private readonly actionSequenceService?: ActionSequenceService;

  constructor(actionRepo: ActionRepository, actionSequenceService?: ActionSequenceService) {
    this.actionRepo = actionRepo;
    this.actionSequenceService = actionSequenceService;
  }

  supports(entry: DatabaseEntry): boolean {
    return entry.entryType === 'ACTION';
  }

  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null {
    if (!this.actionSequenceService) {
      return null;
    }

    const action = this.actionRepo.findByEntryId(entry.id);
    if (!action || action.mode !== 'SEQUENCE') {
      return null;
    }

    const sequence = this.actionSequenceService.getSequenceByActionId(action.id);
    if (!sequence) {
      return null;
    }

    const timeline = this.actionSequenceService.getTimeline(sequence.id);
    if (!timeline) {
      return null;
    }

    return {
      key: 'sequencePayload',
      payload: {
        assetReferences: this.actionSequenceService.listAssetReferences(action.id),
        sequence: timeline.sequence,
        participants: timeline.participants,
        tracks: timeline.tracks,
        phases: timeline.phases,
        trackPhases: timeline.trackPhases,
        videoRanges: timeline.videoRanges,
        interactions: timeline.interactions,
      },
    };
  }
}

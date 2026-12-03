/**
 * Action Sequence Service (M08-A14)
 *
 * Orchestration service for the Action Sequence Domain.
 * Manages ActionSequence, ParticipantSlot, ParticipantTrack,
 * ActionPhase, ActionTrackPhase, and ActionPhaseAssetRange.
 *
 * Key design principles:
 * 1. ActionSequence = 1:0..1 with SEQUENCE Action
 * 2. N participants (no 2-person hard limit); V1 TwoParticipantSequenceDTO for UI
 * 3. Shared timeline with milliseconds; V1 no phase overlap
 * 4. slotId = stable identity for A15 Interaction
 * 5. Cascade delete: Action → Sequence → Participants → Tracks → Phases → TrackPhases → PhaseAssetRanges
 * 6. Transaction safety for multi-entity operations
 * 7. No Character.id in any A14 table
 * 8. Mode change guard: SEQUENCE→SINGLE blocked when sequence data exists
 *
 * HARD CONSTRAINTS:
 * - Only SEQUENCE Action can own ActionSequence
 * - duration >= 0, startTime >= 0, endTime >= 0, endTime > startTime
 * - orderIndex unique per sequence for phases
 * - slotId unique per sequence for participants
 * - V1: no phase time overlap (startTime..endTime must not intersect)
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  ActionSequence,
  ActionParticipantSlot,
  ActionParticipantTrack,
  ActionPhase,
  ActionTrackPhase,
  ActionPhaseAssetRange,
  TwoParticipantSequenceDTO,
  SequenceTimelineDTO,
} from '@hairuibo/shared-types';
import type {
  CreateActionSequenceInput,
  UpdateActionSequenceInput,
  CreateActionParticipantSlotInput,
  UpdateActionParticipantSlotInput,
  UpdateActionParticipantTrackInput,
  CreateActionPhaseInput,
  UpdateActionPhaseInput,
  CreateActionTrackPhaseInput,
  CreateActionPhaseAssetRangeInput,
  UpdateActionPhaseAssetRangeInput,
} from './types';
import { ActionSequenceRepository } from './action-sequence-repository';
import { ActionParticipantSlotRepository } from './action-participant-slot-repository';
import { ActionParticipantTrackRepository } from './action-participant-track-repository';
import { ActionPhaseRepository } from './action-phase-repository';
import { ActionTrackPhaseRepository } from './action-track-phase-repository';
import { ActionPhaseAssetRangeRepository } from './action-phase-asset-range-repository';
import { ActionRepository } from './action-repository';
import { ActionAssetReferenceRepository } from './action-asset-reference-repository';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionSequenceService {
  private readonly sequenceRepo: ActionSequenceRepository;
  private readonly slotRepo: ActionParticipantSlotRepository;
  private readonly trackRepo: ActionParticipantTrackRepository;
  private readonly phaseRepo: ActionPhaseRepository;
  private readonly trackPhaseRepo: ActionTrackPhaseRepository;
  private readonly phaseAssetRangeRepo: ActionPhaseAssetRangeRepository;
  private readonly actionRepo: ActionRepository;
  private readonly actionAssetRefRepo: ActionAssetReferenceRepository;
  private interactionService:
    import('./action-interaction-service').ActionInteractionService | null = null;

  constructor(db: Database.Database) {
    this.sequenceRepo = new ActionSequenceRepository(db);
    this.slotRepo = new ActionParticipantSlotRepository(db);
    this.trackRepo = new ActionParticipantTrackRepository(db);
    this.phaseRepo = new ActionPhaseRepository(db);
    this.trackPhaseRepo = new ActionTrackPhaseRepository(db);
    this.phaseAssetRangeRepo = new ActionPhaseAssetRangeRepository(db);
    this.actionRepo = new ActionRepository(db);
    this.actionAssetRefRepo = new ActionAssetReferenceRepository(db);
  }

  /** M08-A15: Inject ActionInteractionService for timeline and guard integration */
  setInteractionService(
    service: import('./action-interaction-service').ActionInteractionService,
  ): void {
    this.interactionService = service;
  }

  // ================================================================
  // Sequence Lifecycle
  // ================================================================

  /** List ActionAssetReferences for an Action ID. */
  listAssetReferences(actionId: string) {
    return this.actionAssetRefRepo.findByActionId(actionId);
  }

  /** Create an ActionSequence for a SEQUENCE Action. Validates mode and 1:0..1 constraint. */
  createSequence(input: CreateActionSequenceInput): ActionSequence {
    // Validate Action exists and is SEQUENCE mode
    const action = this.actionRepo.findById(input.actionId);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${input.actionId}`,
      );
    }
    if (action.mode !== 'SEQUENCE') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_REQUIRED_MODE,
        `Action must be SEQUENCE mode to create sequence. Current mode: ${action.mode}`,
      );
    }

    // 1:0..1 constraint: Action can have at most one ActionSequence
    if (this.sequenceRepo.existsByActionId(input.actionId)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_ALREADY_EXISTS,
        `Action ${input.actionId} already has an ActionSequence`,
      );
    }

    // Validate duration
    const duration = input.duration ?? 0;
    this.validateDuration(duration);

    return this.sequenceRepo.create({ ...input, duration });
  }

  /** Get ActionSequence by ID */
  getSequence(id: string): ActionSequence | null {
    return this.sequenceRepo.findById(id);
  }

  /** Get ActionSequence by Action ID */
  getSequenceByActionId(actionId: string): ActionSequence | null {
    return this.sequenceRepo.findByActionId(actionId);
  }

  /** Check if Action has sequence data (for mode change guard) */
  hasSequenceData(actionId: string): boolean {
    return this.sequenceRepo.existsByActionId(actionId);
  }

  /** Update ActionSequence. Validates duration if changed. */
  updateSequence(id: string, input: UpdateActionSequenceInput): ActionSequence {
    if (input.duration !== undefined) {
      this.validateDuration(input.duration);
    }
    return this.sequenceRepo.update(id, input);
  }

  /**
   * Delete ActionSequence with full cascade cleanup.
   * Removes: PhaseAssetRanges → TrackPhases → Phases → Tracks → Slots → Sequence
   */
  deleteSequence(id: string): void {
    const sequence = this.sequenceRepo.findById(id);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${id}`,
      );
    }

    // Cascade cleanup in dependency order
    this.cascadeDeleteSequenceData(sequence.id);
    this.sequenceRepo.delete(id);
  }

  // ================================================================
  // Participants (Slots + Tracks)
  // ================================================================

  /** Add a participant slot to a sequence. Creates default track. */
  addParticipant(input: CreateActionParticipantSlotInput): {
    slot: ActionParticipantSlot;
    track: ActionParticipantTrack;
  } {
    // Validate sequence exists
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }

    // Validate slotId unique within sequence
    if (this.slotRepo.existsBySequenceIdAndSlotId(input.sequenceId, input.slotId)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_DUPLICATE_SLOT,
        `slotId '${input.slotId}' already exists in sequence ${input.sequenceId}`,
      );
    }

    const slot = this.slotRepo.create(input);

    // Create default 1:1 track for this slot
    const track = this.trackRepo.create({
      sequenceId: input.sequenceId,
      slotId: input.slotId,
      name: `Track for ${input.label}`,
      orderIndex: input.orderIndex ?? 0,
    });

    return { slot, track };
  }

  /** Update participant slot */
  updateParticipant(id: string, input: UpdateActionParticipantSlotInput): ActionParticipantSlot {
    return this.slotRepo.update(id, input);
  }

  /** Update participant track */
  updateParticipantTrack(
    id: string,
    input: UpdateActionParticipantTrackInput,
  ): ActionParticipantTrack {
    return this.trackRepo.update(id, input);
  }

  /**
   * Remove a participant slot. Validates no track phases or interactions reference this slot.
   * Cleans up: TrackPhases → Track → Slot
   * M08-A15: Added interaction reference guard.
   */
  removeParticipant(id: string): void {
    const slot = this.slotRepo.findById(id);
    if (!slot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantSlot not found: ${id}`,
      );
    }

    // M08-A15: Check if any interaction references this slot
    if (
      this.interactionService &&
      this.interactionService.hasInteractionsForSlot(slot.sequenceId, slot.slotId)
    ) {
      const interactions = this.interactionService.getInteractionsForSlot(
        slot.sequenceId,
        slot.slotId,
      );
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_REFERENCED,
        `Cannot remove participant: slot '${slot.slotId}' is referenced by ${interactions.length} interaction(s). Remove interactions first.`,
      );
    }

    // Find the track for this slot
    const track = this.trackRepo.findBySequenceIdAndSlotId(slot.sequenceId, slot.slotId);
    if (track) {
      // Check if track has any track phases
      const trackPhases = this.trackPhaseRepo.findByTrackId(track.id);
      if (trackPhases.length > 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_REFERENCED,
          `Cannot remove participant: track has ${trackPhases.length} track phase(s). Remove phases first.`,
        );
      }
      this.trackRepo.delete(track.id);
    }

    this.slotRepo.delete(id);
  }

  /** List participant slots for a sequence */
  listParticipants(sequenceId: string): ActionParticipantSlot[] {
    return this.slotRepo.findBySequenceId(sequenceId);
  }

  /** List participant tracks for a sequence */
  listParticipantTracks(sequenceId: string): ActionParticipantTrack[] {
    return this.trackRepo.findBySequenceId(sequenceId);
  }

  // ================================================================
  // Phases
  // ================================================================

  /** Create a phase on the shared timeline. Validates orderIndex and time. */
  createPhase(input: CreateActionPhaseInput): ActionPhase {
    // Validate sequence exists
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }

    // Validate orderIndex unique
    if (this.phaseRepo.existsBySequenceIdAndOrderIndex(input.sequenceId, input.orderIndex)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ORDER_INVALID,
        `orderIndex ${input.orderIndex} already exists in sequence ${input.sequenceId}`,
      );
    }

    // Validate time
    this.validatePhaseTime(input.startTime, input.endTime);

    // V1: validate no overlap with existing phases
    this.validateNoPhaseOverlap(input.sequenceId, input.startTime, input.endTime);

    return this.phaseRepo.create(input);
  }

  /** Update a phase. Validates time if changed. */
  updatePhase(id: string, input: UpdateActionPhaseInput): ActionPhase {
    const existing = this.phaseRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${id}`,
      );
    }

    // Validate orderIndex if changing
    if (input.orderIndex !== undefined && input.orderIndex !== existing.orderIndex) {
      if (this.phaseRepo.existsBySequenceIdAndOrderIndex(existing.sequenceId, input.orderIndex)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ORDER_INVALID,
          `orderIndex ${input.orderIndex} already exists in sequence ${existing.sequenceId}`,
        );
      }
    }

    // Validate time if changing
    const startTime = input.startTime ?? existing.startTime;
    const endTime = input.endTime ?? existing.endTime;
    this.validatePhaseTime(startTime, endTime);

    // V1: validate no overlap with other phases (excluding self)
    if (input.startTime !== undefined || input.endTime !== undefined) {
      this.validateNoPhaseOverlap(existing.sequenceId, startTime, endTime, id);
    }

    return this.phaseRepo.update(id, input);
  }

  /**
   * Remove a phase with cascade cleanup.
   * Removes: PhaseAssetRanges → TrackPhases (for this phase) → Phase
   */
  removePhase(id: string): void {
    const phase = this.phaseRepo.findById(id);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${id}`,
      );
    }

    // Cascade: remove phase asset ranges
    this.phaseAssetRangeRepo.deleteByPhaseId(phase.id);

    // Cascade: remove track phases for this phase
    const trackPhases = this.trackPhaseRepo.findByPhaseId(phase.id);
    for (const tp of trackPhases) {
      this.trackPhaseRepo.delete(tp.id);
    }

    this.phaseRepo.delete(id);
  }

  /** List phases for a sequence, ordered by orderIndex */
  listPhases(sequenceId: string): ActionPhase[] {
    return this.phaseRepo.findBySequenceId(sequenceId);
  }

  /** List phases for a sequence, ordered by start time */
  listPhasesByTime(sequenceId: string): ActionPhase[] {
    return this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);
  }

  // ================================================================
  // Track Phases
  // ================================================================

  /** Set track phase data (create or update) */
  setTrackPhaseData(input: CreateActionTrackPhaseInput): ActionTrackPhase {
    // Validate track exists
    const track = this.trackRepo.findById(input.trackId);
    if (!track) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantTrack not found: ${input.trackId}`,
      );
    }

    // Validate phase exists
    const phase = this.phaseRepo.findById(input.phaseId);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${input.phaseId}`,
      );
    }

    // Check if track+phase combination already exists
    const existing = this.trackPhaseRepo.findByTrackIdAndPhaseId(input.trackId, input.phaseId);
    if (existing) {
      // Update existing
      return this.trackPhaseRepo.update(existing.id, {
        actionDescription: input.actionDescription,
        pose: input.pose,
        movement: input.movement,
        intensity: input.intensity,
        notes: input.notes,
        metadata: input.metadata,
      });
    }

    // Create new
    return this.trackPhaseRepo.create(input);
  }

  /** Get track phase data for a specific track and phase */
  getTrackPhaseData(trackId: string, phaseId: string): ActionTrackPhase | null {
    return this.trackPhaseRepo.findByTrackIdAndPhaseId(trackId, phaseId);
  }

  /** List all track phases for a track */
  listTrackPhases(trackId: string): ActionTrackPhase[] {
    return this.trackPhaseRepo.findByTrackId(trackId);
  }

  // ================================================================
  // Phase Video Ranges
  // ================================================================

  /** Add a video range to a phase. Validates asset reference exists. */
  addPhaseVideoRange(input: CreateActionPhaseAssetRangeInput): ActionPhaseAssetRange {
    // Validate phase exists
    const phase = this.phaseRepo.findById(input.phaseId);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${input.phaseId}`,
      );
    }

    // Validate asset reference exists
    const assetRef = this.actionAssetRefRepo.findById(input.assetReferenceId);
    if (!assetRef) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_VIDEO_RANGE_INVALID,
        `ActionAssetReference not found: ${input.assetReferenceId}`,
      );
    }

    // Validate time
    if (input.sourceStartTime < 0 || input.sourceEndTime < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_VIDEO_RANGE_INVALID,
        'Source time must be non-negative',
      );
    }
    if (input.sourceEndTime <= input.sourceStartTime) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_VIDEO_RANGE_INVALID,
        'sourceEndTime must be greater than sourceStartTime',
      );
    }

    return this.phaseAssetRangeRepo.create(input);
  }

  /** Update a phase video range */
  updatePhaseVideoRange(
    id: string,
    input: UpdateActionPhaseAssetRangeInput,
  ): ActionPhaseAssetRange {
    if (input.sourceStartTime !== undefined && input.sourceEndTime !== undefined) {
      if (input.sourceEndTime <= input.sourceStartTime) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_VIDEO_RANGE_INVALID,
          'sourceEndTime must be greater than sourceStartTime',
        );
      }
    }
    return this.phaseAssetRangeRepo.update(id, input);
  }

  /** Remove a phase video range */
  removePhaseVideoRange(id: string): void {
    const range = this.phaseAssetRangeRepo.findById(id);
    if (!range) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ASSET_RANGE_NOT_FOUND,
        `ActionPhaseAssetRange not found: ${id}`,
      );
    }
    this.phaseAssetRangeRepo.delete(id);
  }

  /** List video ranges for a phase */
  listPhaseVideoRanges(phaseId: string): ActionPhaseAssetRange[] {
    return this.phaseAssetRangeRepo.findByPhaseId(phaseId);
  }

  // ================================================================
  // DTO Queries
  // ================================================================

  /** Get full timeline view for UI/Prompt/Blocking */
  getTimeline(sequenceId: string): SequenceTimelineDTO | null {
    const sequence = this.sequenceRepo.findById(sequenceId);
    if (!sequence) return null;

    const participants = this.slotRepo.findBySequenceId(sequenceId);
    const tracks = this.trackRepo.findBySequenceId(sequenceId);
    const phases = this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);

    // Collect all track phases
    const trackPhases: ActionTrackPhase[] = [];
    for (const track of tracks) {
      const tps = this.trackPhaseRepo.findByTrackId(track.id);
      trackPhases.push(...tps);
    }

    // Collect all video ranges
    const videoRanges: ActionPhaseAssetRange[] = [];
    for (const phase of phases) {
      const ranges = this.phaseAssetRangeRepo.findByPhaseId(phase.id);
      videoRanges.push(...ranges);
    }

    // M08-A15: Collect all interactions (sorted by time)
    const interactions = this.interactionService
      ? this.interactionService.listInteractions(sequenceId)
      : [];

    return { sequence, participants, tracks, phases, trackPhases, videoRanges, interactions };
  }

  /** Get V1 two-participant DTO for UI */
  getTwoParticipantDTO(sequenceId: string): TwoParticipantSequenceDTO | null {
    const timeline = this.getTimeline(sequenceId);
    if (!timeline) return null;

    const participants = timeline.participants;
    if (participants.length < 2) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        'TwoParticipantDTO requires at least 2 participants',
      );
    }

    const participantA = assertDefined(
      participants[0],
      'Expected defined value (participants[0]) in action-sequence-service.ts',
    );
    const participantB = assertDefined(
      participants[1],
      'Expected defined value (participants[1]) in action-sequence-service.ts',
    );
    const trackA = timeline.tracks.find((t) => t.slotId === participantA.slotId);
    const trackB = timeline.tracks.find((t) => t.slotId === participantB.slotId);

    if (!trackA || !trackB) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        'TwoParticipantDTO requires tracks for both participants',
      );
    }

    return {
      sequence: timeline.sequence,
      participantA,
      participantB,
      trackA,
      trackB,
      phases: timeline.phases,
      trackPhases: timeline.trackPhases,
    };
  }

  // ================================================================
  // Validation
  // ================================================================

  /** Validate sequence integrity: duration >= max phase end time */
  validateSequence(sequenceId: string): void {
    const sequence = this.sequenceRepo.findById(sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${sequenceId}`,
      );
    }

    // Validate duration
    this.validateDuration(sequence.duration);

    // Validate phases don't exceed duration
    const phases = this.phaseRepo.findBySequenceId(sequenceId);
    for (const phase of phases) {
      if (phase.endTime > sequence.duration && sequence.duration > 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
          `Phase '${phase.name}' endTime ${phase.endTime}ms exceeds sequence duration ${sequence.duration}ms`,
        );
      }
    }

    // Validate no phase overlap
    const sortedPhases = [...phases].sort((a, b) => a.startTime - b.startTime);
    for (let i = 1; i < sortedPhases.length; i++) {
      if (
        assertDefined(
          sortedPhases[i],
          'Expected defined value (sortedPhases[i]) in action-sequence-service.ts',
        ).startTime <
        assertDefined(
          sortedPhases[i - 1],
          'Expected defined value (sortedPhases[i - 1]) in action-sequence-service.ts',
        ).endTime
      ) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
          `Phase overlap detected: '${assertDefined(sortedPhases[i - 1], 'Expected defined value (sortedPhases[i - 1]) in action-sequence-service.ts').name}' [${assertDefined(sortedPhases[i - 1], 'Expected defined value (sortedPhases[i - 1]) in action-sequence-service.ts').startTime}-${assertDefined(sortedPhases[i - 1], 'Expected defined value (sortedPhases[i - 1]) in action-sequence-service.ts').endTime}] and '${assertDefined(sortedPhases[i], 'Expected defined value (sortedPhases[i]) in action-sequence-service.ts').name}' [${assertDefined(sortedPhases[i], 'Expected defined value (sortedPhases[i]) in action-sequence-service.ts').startTime}-${assertDefined(sortedPhases[i], 'Expected defined value (sortedPhases[i]) in action-sequence-service.ts').endTime}]`,
        );
      }
    }
  }

  // ================================================================
  // Cascade Delete (internal)
  // ================================================================

  /** Cascade delete all sequence data (used by deleteSequence and ActionService.deleteAction) */
  cascadeDeleteSequenceData(sequenceId: string): void {
    // 0. M08-A15: Delete interactions first (they reference slots)
    if (this.interactionService) {
      this.interactionService.deleteInteractionsBySequenceId(sequenceId);
    }

    // 1. Delete phase asset ranges for all phases
    const phases = this.phaseRepo.findBySequenceId(sequenceId);
    for (const phase of phases) {
      this.phaseAssetRangeRepo.deleteByPhaseId(phase.id);
    }

    // 2. Delete track phases for all tracks
    const tracks = this.trackRepo.findBySequenceId(sequenceId);
    for (const track of tracks) {
      this.trackPhaseRepo.deleteByTrackId(track.id);
    }

    // 3. Delete phases
    this.phaseRepo.deleteBySequenceId(sequenceId);

    // 4. Delete tracks
    this.trackRepo.deleteBySequenceId(sequenceId);

    // 5. Delete slots
    this.slotRepo.deleteBySequenceId(sequenceId);
  }

  // ================================================================
  // Private Validation
  // ================================================================

  private validateDuration(duration: number): void {
    if (duration < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_DURATION_INVALID,
        `Duration must be non-negative, got: ${duration}`,
      );
    }
  }

  private validatePhaseTime(startTime: number, endTime: number): void {
    if (startTime < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
        `startTime must be non-negative, got: ${startTime}`,
      );
    }
    if (endTime < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
        `endTime must be non-negative, got: ${endTime}`,
      );
    }
    if (endTime <= startTime) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
        `endTime (${endTime}) must be greater than startTime (${startTime})`,
      );
    }
  }

  /** V1: Validate no phase overlap. excludePhaseId is used when updating an existing phase. */
  private validateNoPhaseOverlap(
    sequenceId: string,
    startTime: number,
    endTime: number,
    excludePhaseId?: string,
  ): void {
    const existingPhases = this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);
    for (const phase of existingPhases) {
      if (excludePhaseId && phase.id === excludePhaseId) continue;
      // Check overlap: [startTime, endTime) intersects [phase.startTime, phase.endTime)
      if (startTime < phase.endTime && endTime > phase.startTime) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
          `Phase time [${startTime}, ${endTime}) overlaps with existing phase '${phase.name}' [${phase.startTime}, ${phase.endTime})`,
        );
      }
    }
  }
}

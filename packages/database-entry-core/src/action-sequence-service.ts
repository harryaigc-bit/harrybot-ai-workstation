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
  setInteractionService(
    service: import('./action-interaction-service').ActionInteractionService,
  ): void {
    this.interactionService = service;
  }
  listAssetReferences(actionId: string) {
    return this.actionAssetRefRepo.findByActionId(actionId);
  }
  createSequence(input: CreateActionSequenceInput): ActionSequence {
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
    if (this.sequenceRepo.existsByActionId(input.actionId)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_ALREADY_EXISTS,
        `Action ${input.actionId} already has an ActionSequence`,
      );
    }
    const duration = input.duration ?? 0;
    this.validateDuration(duration);
    return this.sequenceRepo.create({ ...input, duration });
  }
  getSequence(id: string): ActionSequence | null {
    return this.sequenceRepo.findById(id);
  }
  getSequenceByActionId(actionId: string): ActionSequence | null {
    return this.sequenceRepo.findByActionId(actionId);
  }
  hasSequenceData(actionId: string): boolean {
    return this.sequenceRepo.existsByActionId(actionId);
  }
  updateSequence(id: string, input: UpdateActionSequenceInput): ActionSequence {
    if (input.duration !== undefined) {
      this.validateDuration(input.duration);
    }
    return this.sequenceRepo.update(id, input);
  }
  deleteSequence(id: string): void {
    const sequence = this.sequenceRepo.findById(id);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${id}`,
      );
    }
    this.cascadeDeleteSequenceData(sequence.id);
    this.sequenceRepo.delete(id);
  }
  addParticipant(input: CreateActionParticipantSlotInput): {
    slot: ActionParticipantSlot;
    track: ActionParticipantTrack;
  } {
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }
    if (this.slotRepo.existsBySequenceIdAndSlotId(input.sequenceId, input.slotId)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_DUPLICATE_SLOT,
        `slotId '${input.slotId}' already exists in sequence ${input.sequenceId}`,
      );
    }
    const slot = this.slotRepo.create(input);
    const track = this.trackRepo.create({
      sequenceId: input.sequenceId,
      slotId: input.slotId,
      name: `Track for ${input.label}`,
      orderIndex: input.orderIndex ?? 0,
    });
    return { slot, track };
  }
  updateParticipant(id: string, input: UpdateActionParticipantSlotInput): ActionParticipantSlot {
    return this.slotRepo.update(id, input);
  }
  updateParticipantTrack(
    id: string,
    input: UpdateActionParticipantTrackInput,
  ): ActionParticipantTrack {
    return this.trackRepo.update(id, input);
  }
  removeParticipant(id: string): void {
    const slot = this.slotRepo.findById(id);
    if (!slot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantSlot not found: ${id}`,
      );
    }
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
    const track = this.trackRepo.findBySequenceIdAndSlotId(slot.sequenceId, slot.slotId);
    if (track) {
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
  listParticipants(sequenceId: string): ActionParticipantSlot[] {
    return this.slotRepo.findBySequenceId(sequenceId);
  }
  listParticipantTracks(sequenceId: string): ActionParticipantTrack[] {
    return this.trackRepo.findBySequenceId(sequenceId);
  }
  createPhase(input: CreateActionPhaseInput): ActionPhase {
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }
    if (this.phaseRepo.existsBySequenceIdAndOrderIndex(input.sequenceId, input.orderIndex)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ORDER_INVALID,
        `orderIndex ${input.orderIndex} already exists in sequence ${input.sequenceId}`,
      );
    }
    this.validatePhaseTime(input.startTime, input.endTime);
    this.validateNoPhaseOverlap(input.sequenceId, input.startTime, input.endTime);
    return this.phaseRepo.create(input);
  }
  updatePhase(id: string, input: UpdateActionPhaseInput): ActionPhase {
    const existing = this.phaseRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${id}`,
      );
    }
    if (input.orderIndex !== undefined && input.orderIndex !== existing.orderIndex) {
      if (this.phaseRepo.existsBySequenceIdAndOrderIndex(existing.sequenceId, input.orderIndex)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_ORDER_INVALID,
          `orderIndex ${input.orderIndex} already exists in sequence ${existing.sequenceId}`,
        );
      }
    }
    const startTime = input.startTime ?? existing.startTime;
    const endTime = input.endTime ?? existing.endTime;
    this.validatePhaseTime(startTime, endTime);
    if (input.startTime !== undefined || input.endTime !== undefined) {
      this.validateNoPhaseOverlap(existing.sequenceId, startTime, endTime, id);
    }
    return this.phaseRepo.update(id, input);
  }
  removePhase(id: string): void {
    const phase = this.phaseRepo.findById(id);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${id}`,
      );
    }
    this.phaseAssetRangeRepo.deleteByPhaseId(phase.id);
    const trackPhases = this.trackPhaseRepo.findByPhaseId(phase.id);
    for (const tp of trackPhases) {
      this.trackPhaseRepo.delete(tp.id);
    }
    this.phaseRepo.delete(id);
  }
  listPhases(sequenceId: string): ActionPhase[] {
    return this.phaseRepo.findBySequenceId(sequenceId);
  }
  listPhasesByTime(sequenceId: string): ActionPhase[] {
    return this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);
  }
  setTrackPhaseData(input: CreateActionTrackPhaseInput): ActionTrackPhase {
    const track = this.trackRepo.findById(input.trackId);
    if (!track) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PARTICIPANT_NOT_FOUND,
        `ParticipantTrack not found: ${input.trackId}`,
      );
    }
    const phase = this.phaseRepo.findById(input.phaseId);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${input.phaseId}`,
      );
    }
    const existing = this.trackPhaseRepo.findByTrackIdAndPhaseId(input.trackId, input.phaseId);
    if (existing) {
      return this.trackPhaseRepo.update(existing.id, {
        actionDescription: input.actionDescription,
        pose: input.pose,
        movement: input.movement,
        intensity: input.intensity,
        notes: input.notes,
        metadata: input.metadata,
      });
    }
    return this.trackPhaseRepo.create(input);
  }
  getTrackPhaseData(trackId: string, phaseId: string): ActionTrackPhase | null {
    return this.trackPhaseRepo.findByTrackIdAndPhaseId(trackId, phaseId);
  }
  listTrackPhases(trackId: string): ActionTrackPhase[] {
    return this.trackPhaseRepo.findByTrackId(trackId);
  }
  addPhaseVideoRange(input: CreateActionPhaseAssetRangeInput): ActionPhaseAssetRange {
    const phase = this.phaseRepo.findById(input.phaseId);
    if (!phase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_NOT_FOUND,
        `ActionPhase not found: ${input.phaseId}`,
      );
    }
    const assetRef = this.actionAssetRefRepo.findById(input.assetReferenceId);
    if (!assetRef) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_VIDEO_RANGE_INVALID,
        `ActionAssetReference not found: ${input.assetReferenceId}`,
      );
    }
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
  listPhaseVideoRanges(phaseId: string): ActionPhaseAssetRange[] {
    return this.phaseAssetRangeRepo.findByPhaseId(phaseId);
  }
  getTimeline(sequenceId: string): SequenceTimelineDTO | null {
    const sequence = this.sequenceRepo.findById(sequenceId);
    if (!sequence) return null;
    const participants = this.slotRepo.findBySequenceId(sequenceId);
    const tracks = this.trackRepo.findBySequenceId(sequenceId);
    const phases = this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);
    const trackPhases: ActionTrackPhase[] = [];
    for (const track of tracks) {
      const tps = this.trackPhaseRepo.findByTrackId(track.id);
      trackPhases.push(...tps);
    }
    const videoRanges: ActionPhaseAssetRange[] = [];
    for (const phase of phases) {
      const ranges = this.phaseAssetRangeRepo.findByPhaseId(phase.id);
      videoRanges.push(...ranges);
    }
    const interactions = this.interactionService
      ? this.interactionService.listInteractions(sequenceId)
      : [];
    return { sequence, participants, tracks, phases, trackPhases, videoRanges, interactions };
  }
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
  validateSequence(sequenceId: string): void {
    const sequence = this.sequenceRepo.findById(sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${sequenceId}`,
      );
    }
    this.validateDuration(sequence.duration);
    const phases = this.phaseRepo.findBySequenceId(sequenceId);
    for (const phase of phases) {
      if (phase.endTime > sequence.duration && sequence.duration > 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
          `Phase '${phase.name}' endTime ${phase.endTime}ms exceeds sequence duration ${sequence.duration}ms`,
        );
      }
    }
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
  cascadeDeleteSequenceData(sequenceId: string): void {
    if (this.interactionService) {
      this.interactionService.deleteInteractionsBySequenceId(sequenceId);
    }
    const phases = this.phaseRepo.findBySequenceId(sequenceId);
    for (const phase of phases) {
      this.phaseAssetRangeRepo.deleteByPhaseId(phase.id);
    }
    const tracks = this.trackRepo.findBySequenceId(sequenceId);
    for (const track of tracks) {
      this.trackPhaseRepo.deleteByTrackId(track.id);
    }
    this.phaseRepo.deleteBySequenceId(sequenceId);
    this.trackRepo.deleteBySequenceId(sequenceId);
    this.slotRepo.deleteBySequenceId(sequenceId);
  }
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
  private validateNoPhaseOverlap(
    sequenceId: string,
    startTime: number,
    endTime: number,
    excludePhaseId?: string,
  ): void {
    const existingPhases = this.phaseRepo.findBySequenceIdOrderByTime(sequenceId);
    for (const phase of existingPhases) {
      if (excludePhaseId && phase.id === excludePhaseId) continue;
      if (startTime < phase.endTime && endTime > phase.startTime) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_PHASE_TIME_INVALID,
          `Phase time [${startTime}, ${endTime}) overlaps with existing phase '${phase.name}' [${phase.startTime}, ${phase.endTime})`,
        );
      }
    }
  }
}

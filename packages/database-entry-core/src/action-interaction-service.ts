import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ActionInteractionPoint } from '@hairuibo/shared-types';
import { ACTION_INTERACTION_TYPES, ACTION_BODY_PARTS } from '@hairuibo/shared-types';
import type { CreateActionInteractionPointInput, UpdateActionInteractionPointInput } from './types';
import { ActionInteractionRepository } from './action-interaction-repository';
import { ActionSequenceRepository } from './action-sequence-repository';
import { ActionParticipantSlotRepository } from './action-participant-slot-repository';
const VALID_INTERACTION_TYPES: readonly string[] = ACTION_INTERACTION_TYPES;
const VALID_BODY_PARTS: readonly string[] = ACTION_BODY_PARTS;
export class ActionInteractionService {
  private readonly interactionRepo: ActionInteractionRepository;
  private readonly sequenceRepo: ActionSequenceRepository;
  private readonly slotRepo: ActionParticipantSlotRepository;
  constructor(db: Database.Database) {
    this.interactionRepo = new ActionInteractionRepository(db);
    this.sequenceRepo = new ActionSequenceRepository(db);
    this.slotRepo = new ActionParticipantSlotRepository(db);
  }
  createInteraction(input: CreateActionInteractionPointInput): ActionInteractionPoint {
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }
    this.validateInteractionType(input.interactionType);
    const sourceSlot = this.slotRepo.findBySequenceIdAndSlotId(
      input.sequenceId,
      input.sourceSlotId,
    );
    if (!sourceSlot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_SOURCE_SLOT_NOT_FOUND,
        `Source slot '${input.sourceSlotId}' not found in sequence ${input.sequenceId}`,
      );
    }
    const targetSlot = this.slotRepo.findBySequenceIdAndSlotId(
      input.sequenceId,
      input.targetSlotId,
    );
    if (!targetSlot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_TARGET_SLOT_NOT_FOUND,
        `Target slot '${input.targetSlotId}' not found in sequence ${input.sequenceId}`,
      );
    }
    if (input.sourceSlotId === input.targetSlotId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_SAME_SLOT,
        `Source and target slot cannot be the same: ${input.sourceSlotId}`,
      );
    }
    this.validateTime(input.time, sequence.duration);
    if (input.targetBodyPart !== undefined && input.targetBodyPart !== null) {
      this.validateBodyPart(input.targetBodyPart);
    }
    if (input.distance !== undefined && input.distance !== null) {
      this.validateDistance(input.distance);
    }
    return this.interactionRepo.create(input);
  }
  getInteraction(id: string): ActionInteractionPoint | null {
    return this.interactionRepo.findById(id);
  }
  listInteractions(sequenceId: string): ActionInteractionPoint[] {
    return this.interactionRepo.findBySequenceId(sequenceId);
  }
  updateInteraction(id: string, input: UpdateActionInteractionPointInput): ActionInteractionPoint {
    const existing = this.interactionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NOT_FOUND,
        `ActionInteractionPoint not found: ${id}`,
      );
    }
    if (input.interactionType !== undefined) {
      this.validateInteractionType(input.interactionType);
    }
    if (input.time !== undefined) {
      const sequence = this.sequenceRepo.findById(existing.sequenceId);
      if (sequence) {
        this.validateTime(input.time, sequence.duration);
      }
    }
    if (input.targetBodyPart !== undefined && input.targetBodyPart !== null) {
      this.validateBodyPart(input.targetBodyPart);
    }
    if (input.distance !== undefined && input.distance !== null) {
      this.validateDistance(input.distance);
    }
    return this.interactionRepo.update(id, input);
  }
  deleteInteraction(id: string): void {
    const existing = this.interactionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NOT_FOUND,
        `ActionInteractionPoint not found: ${id}`,
      );
    }
    this.interactionRepo.delete(id);
  }
  hasInteractionsForSlot(sequenceId: string, slotId: string): boolean {
    return this.interactionRepo.existsBySequenceIdAndSlotId(sequenceId, slotId);
  }
  getInteractionsForSlot(sequenceId: string, slotId: string): ActionInteractionPoint[] {
    return this.interactionRepo.findBySequenceIdAndSlotId(sequenceId, slotId);
  }
  deleteInteractionsBySequenceId(sequenceId: string): void {
    this.interactionRepo.deleteBySequenceId(sequenceId);
  }
  countInteractions(sequenceId: string): number {
    return this.interactionRepo.countBySequenceId(sequenceId);
  }
  private validateInteractionType(type: string): void {
    if (!VALID_INTERACTION_TYPES.includes(type)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_INVALID_TYPE,
        `Invalid interaction type: '${type}'. Must be one of: ${VALID_INTERACTION_TYPES.join(', ')}`,
      );
    }
  }
  private validateTime(time: number, duration: number): void {
    if (!Number.isFinite(time) || time < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_TIME_INVALID,
        `Interaction time must be a finite non-negative number, got: ${time}`,
      );
    }
    if (time > duration) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_TIME_INVALID,
        `Interaction time ${time}ms exceeds sequence duration ${duration}ms`,
      );
    }
  }
  private validateBodyPart(bodyPart: string): void {
    if (!VALID_BODY_PARTS.includes(bodyPart)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_INVALID_BODY_PART,
        `Invalid body part: '${bodyPart}'. Must be one of: ${VALID_BODY_PARTS.join(', ')}`,
      );
    }
  }
  private validateDistance(distance: number): void {
    if (distance < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NEGATIVE_DISTANCE,
        `Distance must be >= 0, got: ${distance}`,
      );
    }
  }
}

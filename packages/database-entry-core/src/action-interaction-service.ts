/**
 * Action Interaction Service (M08-A15)
 *
 * Orchestration service for ActionInteractionPoint entities.
 * Manages structured interactions between participants on the shared timeline.
 *
 * Key design principles:
 * 1. InteractionPoint belongs to ActionSequence (owned child)
 * 2. sourceSlotId != targetSlotId (no self-interaction)
 * 3. Both slots must belong to the same ActionSequence (no cross-sequence)
 * 4. 0 <= time <= ActionSequence.duration
 * 5. Interaction enters getTimeline() → automatic A07/A08 integration
 * 6. No second Version/Snapshot engine for Interaction
 * 7. targetBodyPart validated against ACTION_BODY_PARTS
 * 8. distance >= 0 (null = unspecified)
 * 9. No Character.id in any A15 table
 *
 * HARD CONSTRAINTS:
 * - sourceSlotId and targetSlotId must exist as ParticipantSlot in the same sequence
 * - interactionType must be one of ACTION_INTERACTION_TYPES
 * - time must be finite, non-negative, <= sequence duration
 * - targetBodyPart must be valid ActionBodyPart or null
 * - distance must be >= 0 or null
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ActionInteractionPoint } from '@hairuibo/shared-types';
import { ACTION_INTERACTION_TYPES, ACTION_BODY_PARTS } from '@hairuibo/shared-types';
import type { CreateActionInteractionPointInput, UpdateActionInteractionPointInput } from './types';
import { ActionInteractionRepository } from './action-interaction-repository';
import { ActionSequenceRepository } from './action-sequence-repository';
import { ActionParticipantSlotRepository } from './action-participant-slot-repository';

/** Valid interaction types from the const array */
const VALID_INTERACTION_TYPES: readonly string[] = ACTION_INTERACTION_TYPES;

/** Valid body parts from the const array */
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

  // ================================================================
  // Interaction CRUD
  // ================================================================

  /**
   * Create an ActionInteractionPoint.
   * Validates: sequence exists, slots exist in same sequence,
   * sourceSlotId != targetSlotId, interactionType valid,
   * time valid, targetBodyPart valid, distance valid.
   */
  createInteraction(input: CreateActionInteractionPointInput): ActionInteractionPoint {
    // 1. Validate sequence exists
    const sequence = this.sequenceRepo.findById(input.sequenceId);
    if (!sequence) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `ActionSequence not found: ${input.sequenceId}`,
      );
    }

    // 2. Validate interactionType
    this.validateInteractionType(input.interactionType);

    // 3. Validate sourceSlotId exists in sequence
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

    // 4. Validate targetSlotId exists in sequence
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

    // 5. Validate sourceSlotId != targetSlotId (no self-interaction)
    if (input.sourceSlotId === input.targetSlotId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_SAME_SLOT,
        `Source and target slot cannot be the same: ${input.sourceSlotId}`,
      );
    }

    // 6. Validate time
    this.validateTime(input.time, sequence.duration);

    // 7. Validate targetBodyPart (if provided)
    if (input.targetBodyPart !== undefined && input.targetBodyPart !== null) {
      this.validateBodyPart(input.targetBodyPart);
    }

    // 8. Validate distance (if provided)
    if (input.distance !== undefined && input.distance !== null) {
      this.validateDistance(input.distance);
    }

    return this.interactionRepo.create(input);
  }

  /** Get ActionInteractionPoint by ID */
  getInteraction(id: string): ActionInteractionPoint | null {
    return this.interactionRepo.findById(id);
  }

  /** List all interactions for a sequence, sorted by time */
  listInteractions(sequenceId: string): ActionInteractionPoint[] {
    return this.interactionRepo.findBySequenceId(sequenceId);
  }

  /**
   * Update an ActionInteractionPoint.
   * Re-validates: interactionType, time, targetBodyPart, distance.
   * Note: sourceSlotId, targetSlotId, sequenceId are immutable after creation.
   */
  updateInteraction(id: string, input: UpdateActionInteractionPointInput): ActionInteractionPoint {
    const existing = this.interactionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NOT_FOUND,
        `ActionInteractionPoint not found: ${id}`,
      );
    }

    // Validate interactionType if changed
    if (input.interactionType !== undefined) {
      this.validateInteractionType(input.interactionType);
    }

    // Validate time if changed
    if (input.time !== undefined) {
      const sequence = this.sequenceRepo.findById(existing.sequenceId);
      if (sequence) {
        this.validateTime(input.time, sequence.duration);
      }
    }

    // Validate targetBodyPart if changed
    if (input.targetBodyPart !== undefined && input.targetBodyPart !== null) {
      this.validateBodyPart(input.targetBodyPart);
    }

    // Validate distance if changed
    if (input.distance !== undefined && input.distance !== null) {
      this.validateDistance(input.distance);
    }

    return this.interactionRepo.update(id, input);
  }

  /** Delete an ActionInteractionPoint by ID */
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

  /**
   * Check if any interaction references a slot in a sequence.
   * Used by removeParticipant guard.
   */
  hasInteractionsForSlot(sequenceId: string, slotId: string): boolean {
    return this.interactionRepo.existsBySequenceIdAndSlotId(sequenceId, slotId);
  }

  /**
   * Get interactions referencing a specific slot.
   * Used by removeParticipant guard for error messages.
   */
  getInteractionsForSlot(sequenceId: string, slotId: string): ActionInteractionPoint[] {
    return this.interactionRepo.findBySequenceIdAndSlotId(sequenceId, slotId);
  }

  /** Delete all interactions for a sequence (cascade cleanup) */
  deleteInteractionsBySequenceId(sequenceId: string): void {
    this.interactionRepo.deleteBySequenceId(sequenceId);
  }

  /** Count interactions for a sequence */
  countInteractions(sequenceId: string): number {
    return this.interactionRepo.countBySequenceId(sequenceId);
  }

  // ================================================================
  // Validation (internal)
  // ================================================================

  /** Validate interactionType is in ACTION_INTERACTION_TYPES */
  private validateInteractionType(type: string): void {
    if (!VALID_INTERACTION_TYPES.includes(type)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_INVALID_TYPE,
        `Invalid interaction type: '${type}'. Must be one of: ${VALID_INTERACTION_TYPES.join(', ')}`,
      );
    }
  }

  /** Validate time: finite, non-negative, <= duration */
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

  /** Validate targetBodyPart is in ACTION_BODY_PARTS */
  private validateBodyPart(bodyPart: string): void {
    if (!VALID_BODY_PARTS.includes(bodyPart)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_INVALID_BODY_PART,
        `Invalid body part: '${bodyPart}'. Must be one of: ${VALID_BODY_PARTS.join(', ')}`,
      );
    }
  }

  /** Validate distance: >= 0 or null */
  private validateDistance(distance: number): void {
    if (distance < 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INTERACTION_NEGATIVE_DISTANCE,
        `Distance must be >= 0, got: ${distance}`,
      );
    }
  }
}

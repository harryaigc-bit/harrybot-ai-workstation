/**
 * Dialogue Case Service (M08-A16)
 *
 * Orchestration service for DialogueCase, DialogueParticipantSlot, and DialogueTurn.
 * DialogueCase is the domain payload of DatabaseEntry(DIALOGUE).
 *
 * Key design principles:
 * 1. DialogueCase is always owned by a DatabaseEntry(DIALOGUE) — no second entry table
 * 2. ParticipantSlot represents role/identity position, NOT a concrete Character
 * 3. Turn ordering by `index` (stable, deterministic)
 * 4. speakerSlotId must reference a ParticipantSlot in the same DialogueCase
 * 5. responseToTurnId: no self-ref, no cycle, same DialogueCase only
 * 6. actionRef → DatabaseEntry(ACTION), expressionRef → DatabaseEntry(EXPRESSION)
 * 7. Delete guard: slot referenced by turns, turn referenced by responseToTurnId
 * 8. Cascade delete: DialogueCase → Slots → Turns (owned children)
 * 9. No Character.id in any A16 table
 * 10. A07/A08 integration via getTimeline() → automatic checksum/snapshot
 *
 * Provider-neutral: no OpenAI/Anthropic/MiniMax/etc. references
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  DialogueCase,
  DialogueParticipantSlot,
  DialogueTurn,
  DialogueTimelineDTO,
} from '@hairuibo/shared-types';
import type {
  CreateDialogueCaseInput,
  UpdateDialogueCaseInput,
  CreateDialogueParticipantSlotInput,
  UpdateDialogueParticipantSlotInput,
  CreateDialogueTurnInput,
  UpdateDialogueTurnInput,
} from './types';
import { DialogueCaseRepository } from './dialogue-case-repository';
import { DialogueParticipantSlotRepository } from './dialogue-participant-slot-repository';
import { DialogueTurnRepository } from './dialogue-turn-repository';
import { DatabaseEntryRepository } from './database-entry-repository';
import { assertDefined } from '@hairuibo/shared-types';

export class DialogueCaseService {
  private readonly caseRepo: DialogueCaseRepository;
  private readonly slotRepo: DialogueParticipantSlotRepository;
  private readonly turnRepo: DialogueTurnRepository;
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    this.caseRepo = new DialogueCaseRepository(db);
    this.slotRepo = new DialogueParticipantSlotRepository(db);
    this.turnRepo = new DialogueTurnRepository(db);
    this.entryRepo = new DatabaseEntryRepository(db);
  }

  // ================================================================
  // DialogueCase CRUD
  // ================================================================

  /** Get DialogueCase by ID */
  getDialogueCase(id: string): DialogueCase | null {
    return this.caseRepo.findById(id);
  }

  /** Get DialogueCase by DatabaseEntry ID */
  getDialogueCaseByEntryId(entryId: string): DialogueCase | null {
    return this.caseRepo.findByEntryId(entryId);
  }

  /** Create DialogueCase domain payload — 1:1 with DatabaseEntry(DIALOGUE) */
  createDialogueCase(input: CreateDialogueCaseInput): DialogueCase {
    // 1:1 guard: one DialogueCase per DatabaseEntry
    const existing = this.caseRepo.findByEntryId(input.entryId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_ALREADY_EXISTS,
        `DialogueCase already exists for entry '${input.entryId}' — 1:1 identity mapping`,
      );
    }
    return this.caseRepo.create(input);
  }

  /** Update DialogueCase domain payload */
  updateDialogueCase(id: string, input: UpdateDialogueCaseInput): DialogueCase {
    const existing = this.caseRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${id}`,
      );
    }
    const result = this.caseRepo.update(id, input);
    return assertDefined(result, 'Expected defined value (result) in dialogue-case-service.ts');
  }

  /** Delete DialogueCase and cascade owned children (slots, turns) */
  deleteDialogueCase(id: string): void {
    const existing = this.caseRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${id}`,
      );
    }
    // Cascade: turns first (FK to slots), then slots, then case
    this.turnRepo.deleteByCaseId(id);
    this.slotRepo.deleteByCaseId(id);
    this.caseRepo.delete(id);
  }

  // ================================================================
  // Participant Slot CRUD
  // ================================================================

  /** Add a participant slot to a DialogueCase */
  addParticipantSlot(input: CreateDialogueParticipantSlotInput): DialogueParticipantSlot {
    // Validate DialogueCase exists
    const caseExists = this.caseRepo.existsById(input.dialogueCaseId);
    if (!caseExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${input.dialogueCaseId}`,
      );
    }
    // Validate slotId uniqueness within case
    const existing = this.slotRepo.existsByCaseIdAndSlotId(input.dialogueCaseId, input.slotId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_DUPLICATE_SLOT,
        `Participant slot '${input.slotId}' already exists in DialogueCase '${input.dialogueCaseId}'`,
      );
    }
    return this.slotRepo.create(input);
  }

  /** Get participant slot by ID */
  getParticipantSlot(id: string): DialogueParticipantSlot | null {
    return this.slotRepo.findById(id);
  }

  /** List participant slots for a DialogueCase */
  listParticipantSlots(dialogueCaseId: string): DialogueParticipantSlot[] {
    return this.slotRepo.findByCaseId(dialogueCaseId);
  }

  /** Update participant slot */
  updateParticipantSlot(
    id: string,
    input: UpdateDialogueParticipantSlotInput,
  ): DialogueParticipantSlot {
    const existing = this.slotRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_NOT_FOUND,
        `Participant slot not found: ${id}`,
      );
    }
    const result = this.slotRepo.update(id, input);
    return assertDefined(result, 'Expected defined value (result) in dialogue-case-service.ts');
  }

  /** Remove participant slot — guarded if referenced by turns */
  removeParticipantSlot(id: string): void {
    const slot = this.slotRepo.findById(id);
    if (!slot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_NOT_FOUND,
        `Participant slot not found: ${id}`,
      );
    }
    // Guard: check if any turn references this slot as speaker
    const turnCount = this.turnRepo.countBySpeakerSlotId(slot.dialogueCaseId, slot.slotId);
    if (turnCount > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_REFERENCED,
        `Cannot remove participant slot '${slot.slotId}': referenced by ${turnCount} turn(s). Remove turns first.`,
      );
    }
    this.slotRepo.delete(id);
  }

  // ================================================================
  // DialogueTurn CRUD
  // ================================================================

  /** Add a turn to a DialogueCase */
  addTurn(input: CreateDialogueTurnInput): DialogueTurn {
    // 1. Validate DialogueCase exists
    const caseExists = this.caseRepo.existsById(input.dialogueCaseId);
    if (!caseExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${input.dialogueCaseId}`,
      );
    }
    // 2. Validate index uniqueness within case
    const indexExists = this.turnRepo.existsByCaseIdAndIndex(input.dialogueCaseId, input.index);
    if (indexExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_INDEX_CONFLICT,
        `Turn index ${input.index} already exists in DialogueCase '${input.dialogueCaseId}'`,
      );
    }
    // 3. Validate speakerSlotId exists in the same DialogueCase
    const slotExists = this.slotRepo.existsByCaseIdAndSlotId(
      input.dialogueCaseId,
      input.speakerSlotId,
    );
    if (!slotExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_SPEAKER_INVALID,
        `Speaker slot '${input.speakerSlotId}' does not exist in DialogueCase '${input.dialogueCaseId}'`,
      );
    }
    // 4. Validate responseToTurnId (if provided)
    if (input.responseToTurnId) {
      this.validateResponseToTurn(input.dialogueCaseId, input.responseToTurnId, null);
    }
    // 5. Validate numeric fields
    this.validateNumericFields(input.speechSpeed, input.pause);
    // 6. Validate actionRef/expressionRef entry type
    if (input.actionRef) {
      this.validateActionRef(input.actionRef);
    }
    if (input.expressionRef) {
      this.validateExpressionRef(input.expressionRef);
    }
    return this.turnRepo.create(input);
  }

  /** Get turn by ID */
  getTurn(id: string): DialogueTurn | null {
    return this.turnRepo.findById(id);
  }

  /** List turns for a DialogueCase, ordered by index */
  listTurns(dialogueCaseId: string): DialogueTurn[] {
    return this.turnRepo.findByCaseId(dialogueCaseId);
  }

  /** Update turn */
  updateTurn(id: string, input: UpdateDialogueTurnInput): DialogueTurn {
    const existing = this.turnRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_NOT_FOUND,
        `DialogueTurn not found: ${id}`,
      );
    }
    // Validate index uniqueness if changing
    if (input.index !== undefined && input.index !== existing.index) {
      const indexExists = this.turnRepo.existsByCaseIdAndIndex(
        existing.dialogueCaseId,
        input.index,
      );
      if (indexExists) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_INDEX_CONFLICT,
          `Turn index ${input.index} already exists in DialogueCase '${existing.dialogueCaseId}'`,
        );
      }
    }
    // Validate speakerSlotId if changing
    if (input.speakerSlotId !== undefined && input.speakerSlotId !== existing.speakerSlotId) {
      const slotExists = this.slotRepo.existsByCaseIdAndSlotId(
        existing.dialogueCaseId,
        input.speakerSlotId,
      );
      if (!slotExists) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_SPEAKER_INVALID,
          `Speaker slot '${input.speakerSlotId}' does not exist in DialogueCase '${existing.dialogueCaseId}'`,
        );
      }
    }
    // Validate responseToTurnId if changing
    if (input.responseToTurnId !== undefined) {
      if (input.responseToTurnId !== null) {
        this.validateResponseToTurn(existing.dialogueCaseId, input.responseToTurnId, id);
      }
    }
    // Validate numeric fields
    this.validateNumericFields(
      input.speechSpeed !== undefined ? input.speechSpeed : existing.speechSpeed,
      input.pause !== undefined ? input.pause : existing.pause,
    );
    // Validate actionRef/expressionRef entry type if changing
    if (input.actionRef !== undefined && input.actionRef !== null) {
      this.validateActionRef(input.actionRef);
    }
    if (input.expressionRef !== undefined && input.expressionRef !== null) {
      this.validateExpressionRef(input.expressionRef);
    }
    const result = this.turnRepo.update(id, input);
    return assertDefined(result, 'Expected defined value (result) in dialogue-case-service.ts');
  }

  /** Remove turn — guarded if referenced by responseToTurnId */
  removeTurn(id: string): void {
    const turn = this.turnRepo.findById(id);
    if (!turn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_NOT_FOUND,
        `DialogueTurn not found: ${id}`,
      );
    }
    // Guard: check if any other turn references this turn via responseToTurnId
    const referencingTurns = this.turnRepo.findByResponseToTurnId(id);
    if (referencingTurns.length > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_TARGET_INVALID,
        `Cannot remove turn '${id}': referenced by ${referencingTurns.length} turn(s) via responseToTurnId. Remove references first.`,
      );
    }
    this.turnRepo.delete(id);
  }

  /** Count turns for a DialogueCase */
  countTurns(dialogueCaseId: string): number {
    return this.turnRepo.countByCaseId(dialogueCaseId);
  }

  // ================================================================
  // Reorder Turns (transactional)
  // ================================================================

  /**
   * Reorder turns by providing a mapping of turn ID → new index.
   * Must be atomic — all or nothing.
   */
  reorderTurns(dialogueCaseId: string, orderMap: ReadonlyMap<string, number>): void {
    const transaction = this.db.transaction(() => {
      for (const [turnId, newIndex] of orderMap) {
        const turn = this.turnRepo.findById(turnId);
        if (!turn || turn.dialogueCaseId !== dialogueCaseId) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_CASE_MISMATCH,
            `Turn '${turnId}' does not belong to DialogueCase '${dialogueCaseId}'`,
          );
        }
        this.turnRepo.update(turnId, { index: newIndex });
      }
    });
    transaction();
  }

  // ================================================================
  // Timeline DTO (for A07/A08 integration)
  // ================================================================

  /**
   * Get the full dialogue timeline DTO for a DialogueCase.
   * Used by A07 checksum and A08 snapshot.
   */
  getTimeline(dialogueCaseId: string): DialogueTimelineDTO {
    const dialogueCase = this.caseRepo.findById(dialogueCaseId);
    if (!dialogueCase) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${dialogueCaseId}`,
      );
    }
    const participantSlots = this.slotRepo.findByCaseId(dialogueCaseId);
    const turns = this.turnRepo.findByCaseId(dialogueCaseId);
    return { dialogueCase, participantSlots, turns };
  }

  // ================================================================
  // Cascade delete support
  // ================================================================

  /** Delete all turns for a DialogueCase (for cascade delete) */
  deleteTurnsByCaseId(dialogueCaseId: string): number {
    return this.turnRepo.deleteByCaseId(dialogueCaseId);
  }

  /** Delete all participant slots for a DialogueCase (for cascade delete) */
  deleteSlotsByCaseId(dialogueCaseId: string): number {
    return this.slotRepo.deleteByCaseId(dialogueCaseId);
  }

  // ================================================================
  // Delete guard support
  // ================================================================

  /** Check if any turn references a speaker slot */
  hasTurnsForSlot(dialogueCaseId: string, slotId: string): boolean {
    return this.turnRepo.countBySpeakerSlotId(dialogueCaseId, slotId) > 0;
  }

  // ================================================================
  // Private validation helpers
  // ================================================================

  /**
   * Validate responseToTurnId:
   * 1. Target turn must exist
   * 2. Target turn must belong to the same DialogueCase
   * 3. No self-reference (if selfId provided)
   * 4. No circular response graph
   */
  private validateResponseToTurn(
    dialogueCaseId: string,
    responseToTurnId: string,
    selfId: string | null,
  ): void {
    // Self-reference check
    if (selfId && responseToTurnId === selfId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_SELF,
        `Turn cannot reference itself via responseToTurnId`,
      );
    }
    // Target exists and belongs to same case
    const targetTurn = this.turnRepo.findById(responseToTurnId);
    if (!targetTurn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_TARGET_INVALID,
        `Response target turn not found: ${responseToTurnId}`,
      );
    }
    if (targetTurn.dialogueCaseId !== dialogueCaseId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_CASE_MISMATCH,
        `Response target turn '${responseToTurnId}' belongs to a different DialogueCase`,
      );
    }
    // Cycle detection: follow responseToTurnId chain from target
    const visited = new Set<string>();
    let current: DialogueTurn | null = targetTurn;
    while (current) {
      if (selfId && current.id === selfId) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_CYCLE,
          `Circular response detected: turn '${selfId}' would create a cycle via '${responseToTurnId}'`,
        );
      }
      if (visited.has(current.id)) {
        // Existing cycle in the graph — don't add to it
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_CYCLE,
          `Circular response detected in existing response chain`,
        );
      }
      visited.add(current.id);
      current = current.responseToTurnId ? this.turnRepo.findById(current.responseToTurnId) : null;
    }
  }

  /** Validate numeric performance fields: finite, non-NaN, non-negative where applicable */
  private validateNumericFields(
    speechSpeed: number | null | undefined,
    pause: number | null | undefined,
  ): void {
    if (speechSpeed !== null && speechSpeed !== undefined) {
      if (!Number.isFinite(speechSpeed)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_VALIDATION_FAILED,
          `speechSpeed must be a finite number, got: ${speechSpeed}`,
        );
      }
      if (speechSpeed < 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_VALIDATION_FAILED,
          `speechSpeed must be non-negative, got: ${speechSpeed}`,
        );
      }
    }
    if (pause !== null && pause !== undefined) {
      if (!Number.isFinite(pause)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_VALIDATION_FAILED,
          `pause must be a finite number, got: ${pause}`,
        );
      }
      if (pause < 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_VALIDATION_FAILED,
          `pause must be non-negative, got: ${pause}`,
        );
      }
    }
  }

  /**
   * Validate actionRef: must reference a DatabaseEntry(ACTION).
   * actionRef stores the DatabaseEntry.id of an ACTION entry.
   */
  private validateActionRef(actionRef: string): void {
    const entry = this.entryRepo.findById(actionRef);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ACTION_REF_INVALID,
        `actionRef references non-existent DatabaseEntry: ${actionRef}`,
      );
    }
    if (entry.category !== 'ACTION') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_ACTION_REF_INVALID,
        `actionRef must reference an ACTION entry, got: ${entry.category}`,
      );
    }
  }

  /**
   * Validate expressionRef: must reference a DatabaseEntry(EXPRESSION).
   * expressionRef stores the DatabaseEntry.id of an EXPRESSION entry.
   */
  private validateExpressionRef(expressionRef: string): void {
    const entry = this.entryRepo.findById(expressionRef);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_EXPRESSION_REF_INVALID,
        `expressionRef references non-existent DatabaseEntry: ${expressionRef}`,
      );
    }
    if (entry.category !== 'EXPRESSION') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_EXPRESSION_REF_INVALID,
        `expressionRef must reference an EXPRESSION entry, got: ${entry.category}`,
      );
    }
  }
}

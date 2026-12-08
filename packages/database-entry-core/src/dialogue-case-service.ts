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
  getDialogueCase(id: string): DialogueCase | null {
    return this.caseRepo.findById(id);
  }
  getDialogueCaseByEntryId(entryId: string): DialogueCase | null {
    return this.caseRepo.findByEntryId(entryId);
  }
  createDialogueCase(input: CreateDialogueCaseInput): DialogueCase {
    const existing = this.caseRepo.findByEntryId(input.entryId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_ALREADY_EXISTS,
        `DialogueCase already exists for entry '${input.entryId}' — 1:1 identity mapping`,
      );
    }
    return this.caseRepo.create(input);
  }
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
  deleteDialogueCase(id: string): void {
    const existing = this.caseRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${id}`,
      );
    }
    this.turnRepo.deleteByCaseId(id);
    this.slotRepo.deleteByCaseId(id);
    this.caseRepo.delete(id);
  }
  addParticipantSlot(input: CreateDialogueParticipantSlotInput): DialogueParticipantSlot {
    const caseExists = this.caseRepo.existsById(input.dialogueCaseId);
    if (!caseExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${input.dialogueCaseId}`,
      );
    }
    const existing = this.slotRepo.existsByCaseIdAndSlotId(input.dialogueCaseId, input.slotId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_DUPLICATE_SLOT,
        `Participant slot '${input.slotId}' already exists in DialogueCase '${input.dialogueCaseId}'`,
      );
    }
    return this.slotRepo.create(input);
  }
  getParticipantSlot(id: string): DialogueParticipantSlot | null {
    return this.slotRepo.findById(id);
  }
  listParticipantSlots(dialogueCaseId: string): DialogueParticipantSlot[] {
    return this.slotRepo.findByCaseId(dialogueCaseId);
  }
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
  removeParticipantSlot(id: string): void {
    const slot = this.slotRepo.findById(id);
    if (!slot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_NOT_FOUND,
        `Participant slot not found: ${id}`,
      );
    }
    const turnCount = this.turnRepo.countBySpeakerSlotId(slot.dialogueCaseId, slot.slotId);
    if (turnCount > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_PARTICIPANT_REFERENCED,
        `Cannot remove participant slot '${slot.slotId}': referenced by ${turnCount} turn(s). Remove turns first.`,
      );
    }
    this.slotRepo.delete(id);
  }
  addTurn(input: CreateDialogueTurnInput): DialogueTurn {
    const caseExists = this.caseRepo.existsById(input.dialogueCaseId);
    if (!caseExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `DialogueCase not found: ${input.dialogueCaseId}`,
      );
    }
    const indexExists = this.turnRepo.existsByCaseIdAndIndex(input.dialogueCaseId, input.index);
    if (indexExists) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_INDEX_CONFLICT,
        `Turn index ${input.index} already exists in DialogueCase '${input.dialogueCaseId}'`,
      );
    }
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
    if (input.responseToTurnId) {
      this.validateResponseToTurn(input.dialogueCaseId, input.responseToTurnId, null);
    }
    this.validateNumericFields(input.speechSpeed, input.pause);
    if (input.actionRef) {
      this.validateActionRef(input.actionRef);
    }
    if (input.expressionRef) {
      this.validateExpressionRef(input.expressionRef);
    }
    return this.turnRepo.create(input);
  }
  getTurn(id: string): DialogueTurn | null {
    return this.turnRepo.findById(id);
  }
  listTurns(dialogueCaseId: string): DialogueTurn[] {
    return this.turnRepo.findByCaseId(dialogueCaseId);
  }
  updateTurn(id: string, input: UpdateDialogueTurnInput): DialogueTurn {
    const existing = this.turnRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_NOT_FOUND,
        `DialogueTurn not found: ${id}`,
      );
    }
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
    if (input.responseToTurnId !== undefined) {
      if (input.responseToTurnId !== null) {
        this.validateResponseToTurn(existing.dialogueCaseId, input.responseToTurnId, id);
      }
    }
    this.validateNumericFields(
      input.speechSpeed !== undefined ? input.speechSpeed : existing.speechSpeed,
      input.pause !== undefined ? input.pause : existing.pause,
    );
    if (input.actionRef !== undefined && input.actionRef !== null) {
      this.validateActionRef(input.actionRef);
    }
    if (input.expressionRef !== undefined && input.expressionRef !== null) {
      this.validateExpressionRef(input.expressionRef);
    }
    const result = this.turnRepo.update(id, input);
    return assertDefined(result, 'Expected defined value (result) in dialogue-case-service.ts');
  }
  removeTurn(id: string): void {
    const turn = this.turnRepo.findById(id);
    if (!turn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_NOT_FOUND,
        `DialogueTurn not found: ${id}`,
      );
    }
    const referencingTurns = this.turnRepo.findByResponseToTurnId(id);
    if (referencingTurns.length > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_TARGET_INVALID,
        `Cannot remove turn '${id}': referenced by ${referencingTurns.length} turn(s) via responseToTurnId. Remove references first.`,
      );
    }
    this.turnRepo.delete(id);
  }
  countTurns(dialogueCaseId: string): number {
    return this.turnRepo.countByCaseId(dialogueCaseId);
  }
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
  deleteTurnsByCaseId(dialogueCaseId: string): number {
    return this.turnRepo.deleteByCaseId(dialogueCaseId);
  }
  deleteSlotsByCaseId(dialogueCaseId: string): number {
    return this.slotRepo.deleteByCaseId(dialogueCaseId);
  }
  hasTurnsForSlot(dialogueCaseId: string, slotId: string): boolean {
    return this.turnRepo.countBySpeakerSlotId(dialogueCaseId, slotId) > 0;
  }
  private validateResponseToTurn(
    dialogueCaseId: string,
    responseToTurnId: string,
    selfId: string | null,
  ): void {
    if (selfId && responseToTurnId === selfId) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_SELF,
        `Turn cannot reference itself via responseToTurnId`,
      );
    }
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
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DIALOGUE_RESPONSE_CYCLE,
          `Circular response detected in existing response chain`,
        );
      }
      visited.add(current.id);
      current = current.responseToTurnId ? this.turnRepo.findById(current.responseToTurnId) : null;
    }
  }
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

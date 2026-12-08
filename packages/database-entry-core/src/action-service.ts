import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { Action, ActionAssetReference } from '@hairuibo/shared-types';
import { ACTION_BODY_PARTS } from '@hairuibo/shared-types';
import type {
  CreateActionInput,
  UpdateActionInput,
  CreateActionAssetReferenceInput,
} from './types';
import { ActionRepository } from './action-repository';
import { ActionAssetReferenceRepository } from './action-asset-reference-repository';
import { ActionSequenceRepository } from './action-sequence-repository';
import { ActionSequenceService } from './action-sequence-service';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { assertDefined } from '@hairuibo/shared-types';
export const VALID_ACTION_MODES = ['SINGLE', 'SEQUENCE'] as const;
export const VALID_ACTION_BODY_PARTS: readonly string[] = [...ACTION_BODY_PARTS];
const VALID_ASSET_ROLES = [
  'ACTION_REFERENCE',
  'POSE_REFERENCE',
  'PERFORMANCE_VIDEO',
  'MOTION_REFERENCE',
  'OTHER',
] as const;
export class ActionService {
  private readonly actionRepo: ActionRepository;
  private readonly actionAssetRefRepo: ActionAssetReferenceRepository;
  private readonly actionSequenceRepo: ActionSequenceRepository;
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly db: Database.Database;
  constructor(db: Database.Database) {
    this.db = db;
    this.actionRepo = new ActionRepository(db);
    this.actionAssetRefRepo = new ActionAssetReferenceRepository(db);
    this.actionSequenceRepo = new ActionSequenceRepository(db);
    this.entryRepo = new DatabaseEntryRepository(db);
    this.versionRepo = new DatabaseEntryVersionRepository(db);
  }
  createAction(input: CreateActionInput): Action {
    const mode = input.mode ?? 'SINGLE';
    this.validateMode(mode);
    if (input.bodyParts && input.bodyParts.length > 0) {
      this.validateBodyParts(input.bodyParts);
    }
    if (input.entryId) {
      const entry = this.entryRepo.findById(input.entryId);
      if (!entry) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_REFERENCE_ASSET_INVALID,
          `DatabaseEntry not found for entryId: ${input.entryId}`,
        );
      }
    }
    const action = this.actionRepo.create(input);
    return action;
  }
  getAction(id: string): Action | null {
    return this.actionRepo.findById(id);
  }
  updateAction(id: string, input: UpdateActionInput): Action {
    const existing = this.actionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${id}`,
      );
    }
    if (existing.isBuiltIn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
        '内置动作受保护，不能修改或删除。',
      );
    }
    if (input.mode !== undefined) {
      this.validateMode(input.mode);
      if (input.mode === 'SINGLE' && existing.mode === 'SEQUENCE') {
        if (this.actionSequenceRepo.existsByActionId(id)) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.ACTION_MODE_CHANGE_BLOCKED,
            `Cannot change Action ${id} from SEQUENCE to SINGLE: sequence data exists. Delete sequence first.`,
          );
        }
      }
    }
    if (input.bodyParts !== undefined && input.bodyParts.length > 0) {
      this.validateBodyParts(input.bodyParts);
    }
    return this.actionRepo.update(id, input);
  }
  archiveAction(id: string): Action {
    const existing = this.actionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${id}`,
      );
    }
    if (existing.isBuiltIn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
        '内置动作受保护，不能修改或删除。',
      );
    }
    this.actionRepo.softDelete(id);
    return assertDefined(
      this.actionRepo.findByIdIncludingArchived(id),
      'Expected defined value (this.actionRepo.findByIdIncludingArchived(id)) in action-service.ts',
    );
  }
  deleteAction(id: string): void {
    const existing = this.actionRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${id}`,
      );
    }
    if (existing.isBuiltIn) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
        '内置动作受保护，不能修改或删除。',
      );
    }
    const assetRefs = this.actionAssetRefRepo.findByActionId(id);
    for (const ref of assetRefs) {
      this.actionAssetRefRepo.delete(ref.id);
    }
    const sequence = this.actionSequenceRepo.findByActionId(id);
    if (sequence) {
      const sequenceService = new ActionSequenceService(this.db);
      sequenceService.cascadeDeleteSequenceData(sequence.id);
      this.actionSequenceRepo.delete(sequence.id);
    }
    this.actionRepo.softDelete(id);
  }
  listActions(): Action[] {
    return this.actionRepo.findAll();
  }
  findByMode(mode: string): Action[] {
    this.validateMode(mode);
    return this.actionRepo.findByMode(mode);
  }
  findByBodyPart(bodyPart: string): Action[] {
    this.validateBodyPart(bodyPart);
    return this.actionRepo.findByBodyPart(bodyPart);
  }
  validateAction(action: Action): void {
    this.validateMode(action.mode);
    if (action.bodyParts.length > 0) {
      this.validateBodyParts(action.bodyParts);
    }
  }
  addReferenceAsset(input: CreateActionAssetReferenceInput): ActionAssetReference {
    const action = this.actionRepo.findById(input.actionId);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${input.actionId}`,
      );
    }
    this.validateAssetRole(input.role);
    return this.actionAssetRefRepo.create(input);
  }
  removeReferenceAsset(referenceId: string): void {
    const ref = this.actionAssetRefRepo.findById(referenceId);
    if (!ref) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_REFERENCE_ASSET_INVALID,
        `Action asset reference not found: ${referenceId}`,
      );
    }
    this.actionAssetRefRepo.delete(referenceId);
  }
  listReferenceAssets(actionId: string): ActionAssetReference[] {
    return this.actionAssetRefRepo.findByActionId(actionId);
  }
  getBodyParts(actionId: string): string[] {
    return this.actionRepo.getBodyParts(actionId);
  }
  getVersionChecksum(actionId: string): string | null {
    const action = this.actionRepo.findById(actionId);
    if (!action || !action.entryId) return null;
    const version = this.versionRepo.findLatestByEntryId(action.entryId);
    return version?.checksum ?? null;
  }
  private validateMode(mode: string): void {
    if (!VALID_ACTION_MODES.includes(mode as (typeof VALID_ACTION_MODES)[number])) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INVALID_MODE,
        `Invalid Action mode: ${mode}. Must be SINGLE or SEQUENCE.`,
      );
    }
  }
  private validateBodyParts(bodyParts: readonly string[]): void {
    for (const bp of bodyParts) {
      this.validateBodyPart(bp);
    }
  }
  private validateBodyPart(bodyPart: string): void {
    if (!VALID_ACTION_BODY_PARTS.includes(bodyPart)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_INVALID_BODY_PART,
        `Invalid Action body part: ${bodyPart}. Must be one of: ${VALID_ACTION_BODY_PARTS.join(', ')}`,
      );
    }
  }
  private validateAssetRole(role: string): void {
    if (!VALID_ASSET_ROLES.includes(role as (typeof VALID_ASSET_ROLES)[number])) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_REFERENCE_ASSET_INVALID,
        `Invalid Action asset reference role: ${role}. Must be one of: ${VALID_ASSET_ROLES.join(', ')}`,
      );
    }
  }
}

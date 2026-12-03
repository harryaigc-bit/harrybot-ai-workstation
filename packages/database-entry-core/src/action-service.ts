/**
 * Action Service (M08-A13)
 *
 * Core service for the Action Domain.
 *
 * Key design principles:
 * 1. Action = reusable physical action/gesture asset in Global DB
 * 2. Action uses DatabaseEntry(ACTION) for version/tag/category
 * 3. mode: SINGLE (atomic action) | SEQUENCE (choreographed series)
 * 4. bodyParts: structured set via join table (not free text, not JSON blob)
 * 5. emotionContext: structured string / extensible DTO (not closed enum)
 * 6. promptDescription: model-friendly description for future M09 Prompt Engine
 * 7. Reference media uses M04 Asset Engine (no SQLite BLOB)
 * 8. Global Action does NOT contain Character.id
 * 9. Transaction safety: create/update/delete are atomic
 * 10. Mode change requires validation (future guard for A14 sequence data)
 *
 * M08-A13 Architecture Fix:
 * - bodyParts: t_action_body_part is the SINGLE SOURCE OF TRUTH
 * - ActionAssetReference = owned child relation (auto-cleaned on Action delete)
 * - ACTION_REFERENCED error reserved for future external consumers (DialogueTurn, Blocking)
 * - Asset reference CRUD consolidated to ActionAssetReferenceRepository
 *
 * HARD CONSTRAINTS:
 * - No second ActionVersion (uses DatabaseEntryVersion)
 * - No ActionTag/ActionCategory (uses DatabaseEntry Tag/Category)
 * - No media stored in SQLite BLOB
 * - No Character.id in Global Action
 */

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

// ---- Validation Constants ----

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

  // ================================================================
  // Action Lifecycle
  // ================================================================

  /** Create a new Action with optional bodyParts and entryId (transaction) */
  createAction(input: CreateActionInput): Action {
    // Validate mode
    const mode = input.mode ?? 'SINGLE';
    this.validateMode(mode);

    // Validate bodyParts
    if (input.bodyParts && input.bodyParts.length > 0) {
      this.validateBodyParts(input.bodyParts);
    }

    // Validate entryId exists if provided
    if (input.entryId) {
      const entry = this.entryRepo.findById(input.entryId);
      if (!entry) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.ACTION_REFERENCE_ASSET_INVALID,
          `DatabaseEntry not found for entryId: ${input.entryId}`,
        );
      }
    }

    // SINGLE mode: no sequence data allowed (A13 constraint)
    // SEQUENCE mode: A13 allows core identity only; A14 adds sequence detail

    const action = this.actionRepo.create(input);
    return action;
  }

  /** Get Action by ID */
  getAction(id: string): Action | null {
    return this.actionRepo.findById(id);
  }

  /** Update Action with validation (transaction) */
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

    // Validate mode if changing
    if (input.mode !== undefined) {
      this.validateMode(input.mode);
      // A14 Mode change guard: block SEQUENCE→SINGLE when sequence data exists
      if (input.mode === 'SINGLE' && existing.mode === 'SEQUENCE') {
        if (this.actionSequenceRepo.existsByActionId(id)) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.ACTION_MODE_CHANGE_BLOCKED,
            `Cannot change Action ${id} from SEQUENCE to SINGLE: sequence data exists. Delete sequence first.`,
          );
        }
      }
    }

    // Validate bodyParts if changing
    if (input.bodyParts !== undefined && input.bodyParts.length > 0) {
      this.validateBodyParts(input.bodyParts);
    }

    return this.actionRepo.update(id, input);
  }

  /** Archive Action (soft delete) */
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

  /**
   * Delete Action with owned child auto-cleanup.
   *
   * M08-A13 Architecture Fix:
   * - ActionAssetReference = owned child relation → auto-cleaned on delete
   * - Asset entities themselves are managed by M04 Asset Engine and are NOT deleted
   * - ACTION_REFERENCED error reserved for future external consumers:
   *   - DialogueTurn.actionRef (A14+)
   *   - Blocking Action reference (A14+)
   * - Extension point: when external consumers exist, check them BEFORE cleanup
   */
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

    // EXTENSION POINT (A14+): Check external references here.
    // When DialogueTurn.actionRef or Blocking references exist, throw:
    //   throw new HairuiboError(
    //     DATABASE_ENTRY_ERROR_CODES.ACTION_REFERENCED,
    //     `Action ${id} is referenced by external consumers and cannot be deleted`,
    //   );
    // Currently no external consumers exist in A13, so this check is skipped.

    // Clean up owned child relations (ActionAssetReference)
    // Asset entities themselves are managed by M04 Asset Engine and are NOT deleted.
    const assetRefs = this.actionAssetRefRepo.findByActionId(id);
    for (const ref of assetRefs) {
      this.actionAssetRefRepo.delete(ref.id);
    }

    // A14: Cascade cleanup of ActionSequence domain data
    const sequence = this.actionSequenceRepo.findByActionId(id);
    if (sequence) {
      const sequenceService = new ActionSequenceService(this.db);
      sequenceService.cascadeDeleteSequenceData(sequence.id);
      this.actionSequenceRepo.delete(sequence.id);
    }

    this.actionRepo.softDelete(id);
  }

  /** List all Actions */
  listActions(): Action[] {
    return this.actionRepo.findAll();
  }

  /** Find Actions by mode */
  findByMode(mode: string): Action[] {
    this.validateMode(mode);
    return this.actionRepo.findByMode(mode);
  }

  /** Find Actions by bodyPart */
  findByBodyPart(bodyPart: string): Action[] {
    this.validateBodyPart(bodyPart);
    return this.actionRepo.findByBodyPart(bodyPart);
  }

  /** Validate Action: check mode, bodyParts, no Character.id */
  validateAction(action: Action): void {
    this.validateMode(action.mode);

    // Validate bodyParts from join table (already an array, no JSON parse needed)
    if (action.bodyParts.length > 0) {
      this.validateBodyParts(action.bodyParts);
    }
  }

  // ================================================================
  // Asset References (delegated to ActionAssetReferenceRepository)
  // ================================================================

  /** Add an Asset reference to an Action */
  addReferenceAsset(input: CreateActionAssetReferenceInput): ActionAssetReference {
    // Validate Action exists
    const action = this.actionRepo.findById(input.actionId);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${input.actionId}`,
      );
    }

    // Validate role
    this.validateAssetRole(input.role);

    return this.actionAssetRefRepo.create(input);
  }

  /** Remove an Asset reference from an Action */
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

  /** List Asset references for an Action */
  listReferenceAssets(actionId: string): ActionAssetReference[] {
    return this.actionAssetRefRepo.findByActionId(actionId);
  }

  // ================================================================
  // Body Parts
  // ================================================================

  /** Get structured body parts for an Action */
  getBodyParts(actionId: string): string[] {
    return this.actionRepo.getBodyParts(actionId);
  }

  // ================================================================
  // Version Integration
  // ================================================================

  /** Get current version checksum for an Action (via entryId) */
  getVersionChecksum(actionId: string): string | null {
    const action = this.actionRepo.findById(actionId);
    if (!action || !action.entryId) return null;

    const version = this.versionRepo.findLatestByEntryId(action.entryId);
    return version?.checksum ?? null;
  }

  // ================================================================
  // Private Validation
  // ================================================================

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

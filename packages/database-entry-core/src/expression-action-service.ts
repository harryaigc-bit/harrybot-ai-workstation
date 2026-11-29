/**
 * ExpressionAction Service (M08-Supplement)
 *
 * Core service for the Expression-Action Library Domain.
 *
 * Key design principles:
 * 1. ExpressionAction = first-class relation between Expression and Action
 * 2. entryId links to DatabaseEntry(EXPRESSION_ACTION) for version/tag/category
 * 3. expressionId/actionId are stable ID references (no truth duplication)
 * 4. relationType: ACCOMPANIMENT | SEQUENCE | TRIGGER | OVERRIDE | CUSTOM
 * 5. intensity: normalized 0.0–1.0
 * 6. phaseAlignment: SYNC | OFFSET | INDEPENDENT | NONE
 * 7. expressionId/actionId are immutable after creation (need new relation)
 * 8. Transaction safety: create/update/delete are atomic
 * 9. Delete guard: cannot delete Expression/Action while referenced
 * 10. Duplicate guard: same expression-action pair cannot exist twice
 *
 * HARD CONSTRAINTS:
 * - No second Expression/Action truth (references only)
 * - No Character.id in ExpressionAction (it's a global library relation)
 * - ExpressionAction is NOT a join table — it's a first-class library entry
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  ExpressionAction,
  ExpressionActionContext,
  ExpressionActionRelationType,
} from '@hairuibo/shared-types';
import {
  EXPRESSION_ACTION_RELATION_TYPES,
  EXPRESSION_ACTION_PHASE_ALIGNMENTS,
} from '@hairuibo/shared-types';
import type {
  CreateExpressionActionInput,
  UpdateExpressionActionInput,
  CreateExpressionActionWithEntryInput,
} from './types';
import { ExpressionActionRepository } from './expression-action-repository';
import { ExpressionRepository } from './expression-repository';
import { ActionRepository } from './action-repository';
import { DatabaseEntryRepository } from './database-entry-repository';

// ---- Validation Constants ----

const VALID_RELATION_TYPES: readonly string[] = [...EXPRESSION_ACTION_RELATION_TYPES];
const VALID_PHASE_ALIGNMENTS: readonly string[] = [...EXPRESSION_ACTION_PHASE_ALIGNMENTS];
const MIN_INTENSITY = 0.0;
const MAX_INTENSITY = 1.0;

export class ExpressionActionService {
  private readonly db: Database.Database;
  private readonly eaRepo: ExpressionActionRepository;
  private readonly exprRepo: ExpressionRepository;
  private readonly actionRepo: ActionRepository;
  private readonly entryRepo: DatabaseEntryRepository;

  constructor(db: Database.Database) {
    this.db = db;
    this.eaRepo = new ExpressionActionRepository(db);
    this.exprRepo = new ExpressionRepository(db);
    this.actionRepo = new ActionRepository(db);
    this.entryRepo = new DatabaseEntryRepository(db);
  }

  // ================================================================
  // ExpressionAction Lifecycle
  // ================================================================

  /** Create a new ExpressionAction with validation */
  createExpressionAction(input: CreateExpressionActionInput): ExpressionAction {
    // Validate relationType
    this.validateRelationType(input.relationType);

    // Validate intensity
    const intensity = input.intensity ?? 1.0;
    this.validateIntensity(intensity);

    // Validate phaseAlignment
    const phaseAlignment = input.phaseAlignment ?? 'NONE';
    this.validatePhaseAlignment(phaseAlignment);

    // Validate expressionId exists
    const expression = this.exprRepo.findById(input.expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_EXPRESSION_NOT_FOUND,
        `Expression not found: ${input.expressionId}`,
      );
    }

    // Validate actionId exists
    const action = this.actionRepo.findById(input.actionId);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_ACTION_NOT_FOUND,
        `Action not found: ${input.actionId}`,
      );
    }

    // Validate entryId exists and has correct entryType
    if (input.entryId) {
      const entry = this.entryRepo.findById(input.entryId);
      if (!entry) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_ENTRY_REQUIRED,
          `DatabaseEntry not found for entryId: ${input.entryId}`,
        );
      }
      if (entry.entryType !== 'EXPRESSION_ACTION') {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_ENTRY_TYPE_MISMATCH,
          `DatabaseEntry entryType must be EXPRESSION_ACTION, got: ${entry.entryType}`,
        );
      }
    }

    // Duplicate guard: same expression-action pair
    if (this.eaRepo.existsPair(input.expressionId, input.actionId)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_DUPLICATE_PAIR,
        `ExpressionAction pair already exists: expression=${input.expressionId}, action=${input.actionId}`,
      );
    }

    return this.eaRepo.create(input);
  }

  /** Get ExpressionAction by ID */
  getExpressionAction(id: string): ExpressionAction | null {
    return this.eaRepo.findById(id);
  }

  /** Get ExpressionAction by entryId */
  getByEntryId(entryId: string): ExpressionAction | null {
    return this.eaRepo.findByEntryId(entryId);
  }

  /** Update ExpressionAction (expressionId/actionId are immutable) */
  updateExpressionAction(id: string, input: UpdateExpressionActionInput): ExpressionAction {
    const existing = this.eaRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_NOT_FOUND,
        `ExpressionAction not found: ${id}`,
      );
    }

    // Validate relationType if changing
    if (input.relationType !== undefined) {
      this.validateRelationType(input.relationType);
    }

    // Validate intensity if changing
    if (input.intensity !== undefined) {
      this.validateIntensity(input.intensity);
    }

    // Validate phaseAlignment if changing
    if (input.phaseAlignment !== undefined) {
      this.validatePhaseAlignment(input.phaseAlignment);
    }

    return this.eaRepo.update(id, input);
  }

  /** Delete ExpressionAction (soft delete) */
  deleteExpressionAction(id: string): void {
    const existing = this.eaRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_NOT_FOUND,
        `ExpressionAction not found: ${id}`,
      );
    }

    // EXTENSION POINT: Check if referenced by DialogueTurn
    // When DialogueTurn.expressionActionRef exists (future), check here:
    //   throw new HairuiboError(
    //     DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_REFERENCED,
    //     `ExpressionAction ${id} is referenced by DialogueTurn and cannot be deleted`,
    //   );

    this.eaRepo.softDelete(id);
  }

  // ================================================================
  // Aggregate Root: Entry + ExpressionAction (transaction)
  // ================================================================

  /**
   * Create ExpressionAction with DatabaseEntry atomically.
   * Forces entryType = 'EXPRESSION_ACTION' and category = 'EXPRESSION_ACTION'.
   */
  createExpressionActionWithEntry(input: CreateExpressionActionWithEntryInput): ExpressionAction {
    const createTxn = this.db.transaction(() => {
      // 1. Create DatabaseEntry with entryType forced to EXPRESSION_ACTION
      const entry = this.entryRepo.create({
        ...input.entry,
        entryType: 'EXPRESSION_ACTION',
        category: 'EXPRESSION_ACTION',
      });

      // 2. Create ExpressionAction with entryId linking to the new entry
      const ea = this.eaRepo.create({
        ...input.expressionAction,
        entryId: entry.id,
      });

      return ea;
    });

    return createTxn();
  }

  // ================================================================
  // Query Methods
  // ================================================================

  /** List all ExpressionActions */
  listExpressionActions(limit?: number, offset?: number): ExpressionAction[] {
    return this.eaRepo.findAll(limit, offset);
  }

  /** Find ExpressionActions by expressionId */
  findByExpressionId(expressionId: string): ExpressionAction[] {
    return this.eaRepo.findByExpressionId(expressionId);
  }

  /** Find ExpressionActions by actionId */
  findByActionId(actionId: string): ExpressionAction[] {
    return this.eaRepo.findByActionId(actionId);
  }

  /** Find ExpressionActions by relationType */
  findByRelationType(relationType: ExpressionActionRelationType): ExpressionAction[] {
    this.validateRelationType(relationType);
    return this.eaRepo.findByRelationType(relationType);
  }

  /** Get total count of active ExpressionActions */
  count(): number {
    return this.eaRepo.count();
  }

  // ================================================================
  // ExpressionActionContext (runtime DTO)
  // ================================================================

  /**
   * Resolve ExpressionActionContext: relation + expression + action.
   * Returns null if any component is missing or archived.
   */
  getExpressionActionContext(id: string): ExpressionActionContext | null {
    const relation = this.eaRepo.findById(id);
    if (!relation) return null;

    const expression = this.exprRepo.findById(relation.expressionId);
    if (!expression) return null;

    const action = this.actionRepo.findById(relation.actionId);
    if (!action) return null;

    return { relation, expression, action };
  }

  /**
   * Resolve all ExpressionActionContexts for a given expression.
   * Skips entries where action is missing/archived.
   */
  resolveContextsByExpressionId(expressionId: string): ExpressionActionContext[] {
    const relations = this.eaRepo.findByExpressionId(expressionId);
    const contexts: ExpressionActionContext[] = [];

    for (const relation of relations) {
      const action = this.actionRepo.findById(relation.actionId);
      if (action) {
        const expression = this.exprRepo.findById(relation.expressionId);
        if (expression) {
          contexts.push({ relation, expression, action });
        }
      }
    }

    return contexts;
  }

  /**
   * Resolve all ExpressionActionContexts for a given action.
   * Skips entries where expression is missing/archived.
   */
  resolveContextsByActionId(actionId: string): ExpressionActionContext[] {
    const relations = this.eaRepo.findByActionId(actionId);
    const contexts: ExpressionActionContext[] = [];

    for (const relation of relations) {
      const expression = this.exprRepo.findById(relation.expressionId);
      if (expression) {
        const action = this.actionRepo.findById(relation.actionId);
        if (action) {
          contexts.push({ relation, expression, action });
        }
      }
    }

    return contexts;
  }

  // ================================================================
  // Delete Guard Checks (for Expression/Action services to call)
  // ================================================================

  /**
   * Check if any ExpressionAction references a given expression.
   * Called by ExpressionService before deleting an Expression.
   */
  isExpressionReferenced(expressionId: string): boolean {
    return this.eaRepo.existsByExpressionId(expressionId);
  }

  /**
   * Check if any ExpressionAction references a given action.
   * Called by ActionService before deleting an Action.
   */
  isActionReferenced(actionId: string): boolean {
    return this.eaRepo.existsByActionId(actionId);
  }

  // ================================================================
  // Validation
  // ================================================================

  validateRelationType(relationType: string): void {
    if (!VALID_RELATION_TYPES.includes(relationType)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_RELATION_TYPE,
        `Invalid relationType: ${relationType}. Valid: ${VALID_RELATION_TYPES.join(', ')}`,
      );
    }
  }

  validateIntensity(intensity: number): void {
    if (
      typeof intensity !== 'number' ||
      isNaN(intensity) ||
      intensity < MIN_INTENSITY ||
      intensity > MAX_INTENSITY
    ) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_INTENSITY,
        `Invalid intensity: ${intensity}. Must be ${MIN_INTENSITY}–${MAX_INTENSITY}`,
      );
    }
  }

  validatePhaseAlignment(phaseAlignment: string): void {
    if (!VALID_PHASE_ALIGNMENTS.includes(phaseAlignment)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_PHASE_ALIGNMENT,
        `Invalid phaseAlignment: ${phaseAlignment}. Valid: ${VALID_PHASE_ALIGNMENTS.join(', ')}`,
      );
    }
  }
}

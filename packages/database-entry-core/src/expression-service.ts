/**
 * Expression Service (M08-A11)
 *
 * Core service for the Expression Domain.
 *
 * Key design principles:
 * 1. Expression = reusable facial performance asset
 * 2. STATIC mode: single stable expression state (AU composition + context)
 * 3. DYNAMIC mode: phased performance (ONSET → PEAK → HOLD → RECOVERY)
 * 4. AU Composition is structured (not JSON string)
 * 5. Intensity is normalized 0.0–1.0
 * 6. extensionSetId links to User FACS Extension Set (null = Canonical only)
 * 7. New Expression cannot reference archived Extension Set
 * 8. Existing Expression with archived Extension Set remains resolvable
 * 9. Expression does NOT copy Canonical FACS or Extension Set data
 * 10. Transaction safety: create/update/delete are atomic
 * 11. Phase order is fixed: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3)
 * 12. Built-in Expression (is_built_in=1) is READ-ONLY: every write path here
 *     rejects it, and ordinary create/update cannot set isBuiltIn
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  Expression,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseAU,
  ExpressionAssetReference,
} from '@hairuibo/shared-types';
import type {
  CreateExpressionInput,
  UpdateExpressionInput,
  CreateExpressionAUInput,
  UpdateExpressionAUInput,
  CreateExpressionPhaseInput,
  UpdateExpressionPhaseInput,
  CreateExpressionPhaseAUInput,
  UpdateExpressionPhaseAUInput,
  CreateExpressionAssetReferenceInput,
  UpdateExpressionAssetReferenceInput,
} from './types';
import { DatabaseEntryService } from './database-entry-service';
import { ExpressionRepository } from './expression-repository';
import { ExpressionAURepository } from './expression-au-repository';
import { ExpressionPhaseRepository } from './expression-phase-repository';
import { ExpressionPhaseAURepository } from './expression-phase-au-repository';
import { ExpressionAssetReferenceRepository } from './expression-asset-reference-repository';
import { FACSExtensionSetRepository } from './facs-extension-set-repository';
import { CharacterExpressionReferenceRepository } from './character-expression-reference-repository';
import {
  assertExpressionMutable,
  assertExpressionDeletable,
  assertNoBuiltInEscalation,
} from './expression-builtin-guard';

// ---- Validation Constants ----

const VALID_MODES = ['STATIC', 'DYNAMIC'] as const;
const MIN_INTENSITY = 0.0;
const MAX_INTENSITY = 1.0;

export class ExpressionService {
  private readonly db: Database.Database;
  private readonly exprRepo: ExpressionRepository;
  private readonly auRepo: ExpressionAURepository;
  private readonly phaseRepo: ExpressionPhaseRepository;
  private readonly phaseAuRepo: ExpressionPhaseAURepository;
  private readonly assetRefRepo: ExpressionAssetReferenceRepository;
  private readonly extSetRepo: FACSExtensionSetRepository;
  private readonly charExprRefRepo: CharacterExpressionReferenceRepository;

  constructor(db: Database.Database) {
    this.db = db;
    this.exprRepo = new ExpressionRepository(db);
    this.auRepo = new ExpressionAURepository(db);
    this.phaseRepo = new ExpressionPhaseRepository(db);
    this.phaseAuRepo = new ExpressionPhaseAURepository(db);
    this.assetRefRepo = new ExpressionAssetReferenceRepository(db);
    this.extSetRepo = new FACSExtensionSetRepository(db);
    this.charExprRefRepo = new CharacterExpressionReferenceRepository(db);
  }

  // ================================================================
  // Expression Lifecycle
  // ================================================================

  /** Create a new Expression with optional AU composition (transaction) */
  create(input: CreateExpressionInput, auComposition?: CreateExpressionAUInput[]): Expression {
    assertNoBuiltInEscalation(input.isBuiltIn);

    // Validate mode
    const mode = input.mode ?? 'STATIC';
    if (!VALID_MODES.includes(mode)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_MODE_INVALID,
        `Invalid expression mode "${mode}". Must be STATIC or DYNAMIC.`,
      );
    }

    // Validate extensionSetId
    if (input.extensionSetId) {
      const extSet = this.extSetRepo.findById(input.extensionSetId);
      if (!extSet) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_EXTENSION_SET_NOT_FOUND,
          `FACS Extension Set not found: ${input.extensionSetId}`,
        );
      }
      if (extSet.status === 'ARCHIVED') {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_EXTENSION_SET_ARCHIVED,
          `Cannot create Expression with archived Extension Set "${extSet.name}".`,
        );
      }
    }

    // Transaction: create expression + AU composition
    const doCreate = this.db.transaction(() => {
      const expression = this.exprRepo.create(input);

      if (auComposition && auComposition.length > 0) {
        for (const au of auComposition) {
          this.validateAUIntensity(au.intensity);
          this.auRepo.create({ ...au, expressionId: expression.id });
        }
      }

      return expression;
    });

    return doCreate();
  }

  /** Get Expression by ID */
  getById(id: string): Expression | null {
    return this.exprRepo.findById(id);
  }

  /** List all Expressions */
  list(): Expression[] {
    return this.exprRepo.findAll();
  }

  /** List Expressions by mode */
  listByMode(mode: string): Expression[] {
    return this.exprRepo.findByMode(mode);
  }

  /** Update Expression fields (not AU/Phase — use dedicated methods) */
  update(id: string, input: UpdateExpressionInput): Expression {
    const existing = this.exprRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
      );
    }
    assertExpressionMutable(existing);
    assertNoBuiltInEscalation(input.isBuiltIn);

    // Validate mode change
    if (input.mode !== undefined && !VALID_MODES.includes(input.mode)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_MODE_INVALID,
        `Invalid expression mode "${input.mode}". Must be STATIC or DYNAMIC.`,
      );
    }

    // Validate extensionSetId change
    if (input.extensionSetId !== undefined && input.extensionSetId !== null) {
      const extSet = this.extSetRepo.findById(input.extensionSetId);
      if (!extSet) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_EXTENSION_SET_NOT_FOUND,
          `FACS Extension Set not found: ${input.extensionSetId}`,
        );
      }
      if (extSet.status === 'ARCHIVED') {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_EXTENSION_SET_ARCHIVED,
          `Cannot update Expression to use archived Extension Set "${extSet.name}".`,
        );
      }
    }

    return this.exprRepo.update(id, input);
  }

  /** Archive (soft-delete) Expression and its sub-tables */
  archive(id: string): void {
    const existing = this.exprRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
      );
    }
    assertExpressionDeletable(existing);
    this.exprRepo.softDelete(id);
  }

  /** Hard-delete Expression and all sub-tables (transaction) */
  delete(id: string): void {
    const existing = this.exprRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
      );
    }

    assertExpressionDeletable(existing);

    // M08-A12: Delete guard — block if Character references exist
    const refCount = this.charExprRefRepo.countByExpressionId(id);
    if (refCount > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_REFERENCED_BY_CHARACTER,
        `Cannot delete Expression "${existing.name}" (${id}): it is referenced by ${refCount} Character(s). Remove all Character references first.`,
      );
    }

    const doDelete = this.db.transaction(() => {
      // Delete sub-tables first (FK CASCADE should handle this, but explicit for safety)
      this.assetRefRepo.deleteByExpressionId(id);
      // Phase AUs are cascaded via phase FK
      this.phaseRepo.deleteByExpressionId(id);
      this.auRepo.deleteByExpressionId(id);
      // Finally delete the expression itself
      this.exprRepo.softDelete(id);
    });

    doDelete();
  }

  // ================================================================
  // AU Composition
  // ================================================================

  /** Set complete AU composition (replaces existing, transaction) */
  setAUComposition(expressionId: string, auList: CreateExpressionAUInput[]): ExpressionAU[] {
    const existing = this.exprRepo.findById(expressionId);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }
    assertExpressionMutable(existing);

    const doSet = this.db.transaction(() => {
      // Delete existing AU composition
      this.auRepo.deleteByExpressionId(expressionId);

      // Create new AU composition
      const results: ExpressionAU[] = [];
      for (const au of auList) {
        this.validateAUIntensity(au.intensity);
        results.push(this.auRepo.create({ ...au, expressionId }));
      }
      return results;
    });

    return doSet();
  }

  /** Get AU composition for an Expression */
  getAUComposition(expressionId: string): ExpressionAU[] {
    return this.auRepo.findByExpressionId(expressionId);
  }

  /** Add a single AU to composition */
  addAU(input: CreateExpressionAUInput): ExpressionAU {
    this.assertExpressionIdMutable(input.expressionId);
    this.validateAUIntensity(input.intensity);
    return this.auRepo.create(input);
  }

  /** Update a single AU */
  updateAU(id: string, input: UpdateExpressionAUInput): ExpressionAU {
    this.assertExpressionIdMutable(this.auRepo.findById(id)?.expressionId);
    if (input.intensity !== undefined) {
      this.validateAUIntensity(input.intensity);
    }
    return this.auRepo.update(id, input);
  }

  /** Remove a single AU */
  removeAU(id: string): void {
    this.assertExpressionIdMutable(this.auRepo.findById(id)?.expressionId);
    this.auRepo.deleteById(id);
  }

  // ================================================================
  // DYNAMIC: Phase Management
  // ================================================================

  /** Set complete phase configuration for a DYNAMIC expression (transaction) */
  setPhases(expressionId: string, phases: CreateExpressionPhaseInput[]): ExpressionPhase[] {
    const existing = this.exprRepo.findById(expressionId);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }
    assertExpressionMutable(existing);

    if (existing.mode !== 'DYNAMIC') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_STATIC_NO_PHASES,
        `Cannot set phases on STATIC expression "${existing.name}".`,
      );
    }

    // Validate phase types and order
    this.validatePhases(phases);

    const doSet = this.db.transaction(() => {
      // Delete existing phases (cascade deletes phase AUs)
      this.phaseRepo.deleteByExpressionId(expressionId);

      // Create new phases
      const results: ExpressionPhase[] = [];
      for (const phase of phases) {
        results.push(this.phaseRepo.create({ ...phase, expressionId }));
      }
      return results;
    });

    return doSet();
  }

  /** Get all phases for an Expression */
  getPhases(expressionId: string): ExpressionPhase[] {
    return this.phaseRepo.findByExpressionId(expressionId);
  }

  /** Add a single phase */
  addPhase(input: CreateExpressionPhaseInput): ExpressionPhase {
    this.assertExpressionIdMutable(input.expressionId);
    if (!ExpressionPhaseRepository.isValidPhaseType(input.phaseType)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_TYPE,
        `Invalid phase type "${input.phaseType}". Must be ONSET, PEAK, HOLD, or RECOVERY.`,
      );
    }
    if (input.duration !== undefined && input.duration <= 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
        `Phase duration must be > 0, got ${input.duration}.`,
      );
    }
    return this.phaseRepo.create(input);
  }

  /** Update a single phase */
  updatePhase(id: string, input: UpdateExpressionPhaseInput): ExpressionPhase {
    this.assertExpressionIdMutable(this.phaseRepo.findById(id)?.expressionId);
    if (input.duration !== undefined && input.duration !== null && input.duration <= 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
        `Phase duration must be > 0, got ${input.duration}.`,
      );
    }
    return this.phaseRepo.update(id, input);
  }

  /** Remove a single phase */
  removePhase(id: string): void {
    this.assertExpressionIdMutable(this.phaseRepo.findById(id)?.expressionId);
    this.phaseRepo.deleteById(id);
  }

  // ================================================================
  // DYNAMIC: Phase AU Overrides
  // ================================================================

  /** Set AU overrides for a phase (replaces existing, transaction) */
  setPhaseAUOverrides(
    phaseId: string,
    auList: CreateExpressionPhaseAUInput[],
  ): ExpressionPhaseAU[] {
    this.assertPhaseIdMutable(phaseId);
    const doSet = this.db.transaction(() => {
      this.phaseAuRepo.deleteByPhaseId(phaseId);
      const results: ExpressionPhaseAU[] = [];
      for (const au of auList) {
        this.validateAUIntensity(au.intensity);
        results.push(this.phaseAuRepo.create({ ...au, phaseId }));
      }
      return results;
    });
    return doSet();
  }

  /** Get AU overrides for a phase */
  getPhaseAUOverrides(phaseId: string): ExpressionPhaseAU[] {
    return this.phaseAuRepo.findByPhaseId(phaseId);
  }

  /** Add a single phase AU override */
  addPhaseAU(input: CreateExpressionPhaseAUInput): ExpressionPhaseAU {
    this.assertPhaseIdMutable(input.phaseId);
    this.validateAUIntensity(input.intensity);
    return this.phaseAuRepo.create(input);
  }

  /** Update a single phase AU override */
  updatePhaseAU(id: string, input: UpdateExpressionPhaseAUInput): ExpressionPhaseAU {
    this.assertPhaseIdMutable(this.phaseAuRepo.findById(id)?.phaseId);
    if (input.intensity !== undefined) {
      this.validateAUIntensity(input.intensity);
    }
    return this.phaseAuRepo.update(id, input);
  }

  /** Remove a single phase AU override */
  removePhaseAU(id: string): void {
    this.assertPhaseIdMutable(this.phaseAuRepo.findById(id)?.phaseId);
    this.phaseAuRepo.deleteById(id);
  }

  /** Expression tags use the existing DatabaseEntry catalog, never a separate FACS store. */
  getLibraryTags(id: string): { tag: string; namespace: string }[] {
    const row = this.getById(id);
    return row?.entryId
      ? new DatabaseEntryService(this.db)
          .getTagsForEntry(row.entryId)
          .map(({ tag, namespace }) => ({ tag, namespace }))
      : [];
  }

  setLibraryTags(id: string, tags: readonly { tag: string; namespace: string }[]): void {
    this.assertExpressionIdMutable(id);
    const row = this.getById(id);
    if (!row)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        'Expression not found',
      );
    this.db.transaction(() => {
      const catalog = new DatabaseEntryService(this.db);
      const entryId =
        row.entryId ??
        catalog.createEntry({
          entryType: 'EXPRESSION',
          category: row.category ?? 'EXPRESSION',
          name: row.name,
        }).id;
      if (!row.entryId)
        this.db.prepare('UPDATE t_expression SET entry_id = ? WHERE id = ?').run(entryId, id);
      catalog.replaceTagsForEntry(entryId, tags);
    })();
  }

  // ================================================================
  // Asset References
  // ================================================================

  /** Add an asset reference */
  addAssetReference(input: CreateExpressionAssetReferenceInput): ExpressionAssetReference {
    this.assertExpressionIdMutable(input.expressionId);
    return this.assetRefRepo.create(input);
  }

  /** Get all asset references for an Expression */
  getAssetReferences(expressionId: string): ExpressionAssetReference[] {
    return this.assetRefRepo.findByExpressionId(expressionId);
  }

  /** Get asset references by role */
  getAssetReferencesByRole(expressionId: string, role: string): ExpressionAssetReference[] {
    return this.assetRefRepo.findByExpressionAndRole(expressionId, role);
  }

  /** Update an asset reference */
  updateAssetReference(
    id: string,
    input: UpdateExpressionAssetReferenceInput,
  ): ExpressionAssetReference {
    this.assertExpressionIdMutable(this.assetRefRepo.findById(id)?.expressionId);
    return this.assetRefRepo.update(id, input);
  }

  /** Remove an asset reference */
  removeAssetReference(id: string): void {
    this.assertExpressionIdMutable(this.assetRefRepo.findById(id)?.expressionId);
    this.assetRefRepo.deleteById(id);
  }

  // ================================================================
  // Validation
  // ================================================================

  /** Built-in guard for sub-table writes; unknown ids fall through to existing repo behavior. */
  private assertExpressionIdMutable(expressionId: string | undefined): void {
    if (!expressionId) return;
    const expression = this.exprRepo.findById(expressionId);
    if (expression) assertExpressionMutable(expression);
  }

  /** Built-in guard for phase AU writes (resolves phase → expression). */
  private assertPhaseIdMutable(phaseId: string | undefined): void {
    if (!phaseId) return;
    this.assertExpressionIdMutable(this.phaseRepo.findById(phaseId)?.expressionId);
  }

  /** Validate AU intensity: must be 0.0–1.0, not NaN/Infinity */
  private validateAUIntensity(intensity: number): void {
    if (typeof intensity !== 'number' || isNaN(intensity) || !isFinite(intensity)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_AU_INVALID_INTENSITY,
        `Invalid intensity: ${intensity}. Must be a finite number.`,
      );
    }
    if (intensity < MIN_INTENSITY || intensity > MAX_INTENSITY) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_AU_INVALID_INTENSITY,
        `Intensity ${intensity} out of range. Must be ${MIN_INTENSITY}–${MAX_INTENSITY}.`,
      );
    }
  }

  /** Validate phase configuration: correct types, no duplicates, valid order */
  private validatePhases(phases: CreateExpressionPhaseInput[]): void {
    const seenTypes = new Set<string>();

    for (const phase of phases) {
      // Validate phase type
      if (!ExpressionPhaseRepository.isValidPhaseType(phase.phaseType)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_TYPE,
          `Invalid phase type "${phase.phaseType}". Must be ONSET, PEAK, HOLD, or RECOVERY.`,
        );
      }

      // Check for duplicate phase types
      if (seenTypes.has(phase.phaseType)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_DUPLICATE_TYPE,
          `Duplicate phase type "${phase.phaseType}". Each phase type can appear only once.`,
        );
      }
      seenTypes.add(phase.phaseType);

      // Validate duration
      if (phase.duration !== undefined && phase.duration <= 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
          `Phase duration must be > 0, got ${phase.duration}.`,
        );
      }

      // Validate order index matches canonical order
      const canonicalOrder = ExpressionPhaseRepository.getPhaseOrder(phase.phaseType);
      if (phase.orderIndex !== canonicalOrder) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
          `Phase "${phase.phaseType}" must have orderIndex ${canonicalOrder}, got ${phase.orderIndex}. Fixed order: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3).`,
        );
      }
    }
  }

  // ================================================================
  // Query Helpers
  // ================================================================

  /** Find expressions by extensionSetId */
  findByExtensionSetId(extensionSetId: string): Expression[] {
    return this.exprRepo.findByExtensionSetId(extensionSetId);
  }

  /** Count expressions referencing an extensionSetId (for A10 referenceCount) */
  countByExtensionSetId(extensionSetId: string): number {
    return this.exprRepo.countByExtensionSetId(extensionSetId);
  }
}

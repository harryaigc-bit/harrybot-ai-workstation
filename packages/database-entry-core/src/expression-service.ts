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
  create(input: CreateExpressionInput, auComposition?: CreateExpressionAUInput[]): Expression {
    assertNoBuiltInEscalation(input.isBuiltIn);
    const mode = input.mode ?? 'STATIC';
    if (!VALID_MODES.includes(mode)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_MODE_INVALID,
        `Invalid expression mode "${mode}". Must be STATIC or DYNAMIC.`,
      );
    }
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
  getById(id: string): Expression | null {
    return this.exprRepo.findById(id);
  }
  list(): Expression[] {
    return this.exprRepo.findAll();
  }
  listByMode(mode: string): Expression[] {
    return this.exprRepo.findByMode(mode);
  }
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
    if (input.mode !== undefined && !VALID_MODES.includes(input.mode)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_MODE_INVALID,
        `Invalid expression mode "${input.mode}". Must be STATIC or DYNAMIC.`,
      );
    }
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
  delete(id: string): void {
    const existing = this.exprRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
      );
    }
    assertExpressionDeletable(existing);
    const refCount = this.charExprRefRepo.countByExpressionId(id);
    if (refCount > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_REFERENCED_BY_CHARACTER,
        `Cannot delete Expression "${existing.name}" (${id}): it is referenced by ${refCount} Character(s). Remove all Character references first.`,
      );
    }
    const doDelete = this.db.transaction(() => {
      this.assetRefRepo.deleteByExpressionId(id);
      this.phaseRepo.deleteByExpressionId(id);
      this.auRepo.deleteByExpressionId(id);
      this.exprRepo.softDelete(id);
    });
    doDelete();
  }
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
      this.auRepo.deleteByExpressionId(expressionId);
      const results: ExpressionAU[] = [];
      for (const au of auList) {
        this.validateAUIntensity(au.intensity);
        results.push(this.auRepo.create({ ...au, expressionId }));
      }
      return results;
    });
    return doSet();
  }
  getAUComposition(expressionId: string): ExpressionAU[] {
    return this.auRepo.findByExpressionId(expressionId);
  }
  addAU(input: CreateExpressionAUInput): ExpressionAU {
    this.assertExpressionIdMutable(input.expressionId);
    this.validateAUIntensity(input.intensity);
    return this.auRepo.create(input);
  }
  updateAU(id: string, input: UpdateExpressionAUInput): ExpressionAU {
    this.assertExpressionIdMutable(this.auRepo.findById(id)?.expressionId);
    if (input.intensity !== undefined) {
      this.validateAUIntensity(input.intensity);
    }
    return this.auRepo.update(id, input);
  }
  removeAU(id: string): void {
    this.assertExpressionIdMutable(this.auRepo.findById(id)?.expressionId);
    this.auRepo.deleteById(id);
  }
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
    this.validatePhases(phases);
    const doSet = this.db.transaction(() => {
      this.phaseRepo.deleteByExpressionId(expressionId);
      const results: ExpressionPhase[] = [];
      for (const phase of phases) {
        results.push(this.phaseRepo.create({ ...phase, expressionId }));
      }
      return results;
    });
    return doSet();
  }
  getPhases(expressionId: string): ExpressionPhase[] {
    return this.phaseRepo.findByExpressionId(expressionId);
  }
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
  removePhase(id: string): void {
    this.assertExpressionIdMutable(this.phaseRepo.findById(id)?.expressionId);
    this.phaseRepo.deleteById(id);
  }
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
  getPhaseAUOverrides(phaseId: string): ExpressionPhaseAU[] {
    return this.phaseAuRepo.findByPhaseId(phaseId);
  }
  addPhaseAU(input: CreateExpressionPhaseAUInput): ExpressionPhaseAU {
    this.assertPhaseIdMutable(input.phaseId);
    this.validateAUIntensity(input.intensity);
    return this.phaseAuRepo.create(input);
  }
  updatePhaseAU(id: string, input: UpdateExpressionPhaseAUInput): ExpressionPhaseAU {
    this.assertPhaseIdMutable(this.phaseAuRepo.findById(id)?.phaseId);
    if (input.intensity !== undefined) {
      this.validateAUIntensity(input.intensity);
    }
    return this.phaseAuRepo.update(id, input);
  }
  removePhaseAU(id: string): void {
    this.assertPhaseIdMutable(this.phaseAuRepo.findById(id)?.phaseId);
    this.phaseAuRepo.deleteById(id);
  }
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
  addAssetReference(input: CreateExpressionAssetReferenceInput): ExpressionAssetReference {
    this.assertExpressionIdMutable(input.expressionId);
    return this.assetRefRepo.create(input);
  }
  getAssetReferences(expressionId: string): ExpressionAssetReference[] {
    return this.assetRefRepo.findByExpressionId(expressionId);
  }
  getAssetReferencesByRole(expressionId: string, role: string): ExpressionAssetReference[] {
    return this.assetRefRepo.findByExpressionAndRole(expressionId, role);
  }
  updateAssetReference(
    id: string,
    input: UpdateExpressionAssetReferenceInput,
  ): ExpressionAssetReference {
    this.assertExpressionIdMutable(this.assetRefRepo.findById(id)?.expressionId);
    return this.assetRefRepo.update(id, input);
  }
  removeAssetReference(id: string): void {
    this.assertExpressionIdMutable(this.assetRefRepo.findById(id)?.expressionId);
    this.assetRefRepo.deleteById(id);
  }
  private assertExpressionIdMutable(expressionId: string | undefined): void {
    if (!expressionId) return;
    const expression = this.exprRepo.findById(expressionId);
    if (expression) assertExpressionMutable(expression);
  }
  private assertPhaseIdMutable(phaseId: string | undefined): void {
    if (!phaseId) return;
    this.assertExpressionIdMutable(this.phaseRepo.findById(phaseId)?.expressionId);
  }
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
  private validatePhases(phases: CreateExpressionPhaseInput[]): void {
    const seenTypes = new Set<string>();
    for (const phase of phases) {
      if (!ExpressionPhaseRepository.isValidPhaseType(phase.phaseType)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_TYPE,
          `Invalid phase type "${phase.phaseType}". Must be ONSET, PEAK, HOLD, or RECOVERY.`,
        );
      }
      if (seenTypes.has(phase.phaseType)) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_DUPLICATE_TYPE,
          `Duplicate phase type "${phase.phaseType}". Each phase type can appear only once.`,
        );
      }
      seenTypes.add(phase.phaseType);
      if (phase.duration !== undefined && phase.duration <= 0) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
          `Phase duration must be > 0, got ${phase.duration}.`,
        );
      }
      const canonicalOrder = ExpressionPhaseRepository.getPhaseOrder(phase.phaseType);
      if (phase.orderIndex !== canonicalOrder) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_PHASE_INVALID_ORDER,
          `Phase "${phase.phaseType}" must have orderIndex ${canonicalOrder}, got ${phase.orderIndex}. Fixed order: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3).`,
        );
      }
    }
  }
  findByExtensionSetId(extensionSetId: string): Expression[] {
    return this.exprRepo.findByExtensionSetId(extensionSetId);
  }
  countByExtensionSetId(extensionSetId: string): number {
    return this.exprRepo.countByExtensionSetId(extensionSetId);
  }
}

/**
 * Expression Authoring Service (FACS AUTHORING-A)
 *
 * Atomic load / save of a WHOLE expression (base fields, AU composition, DYNAMIC
 * phases and phase AU overrides) for the FACS Authoring Workspace.
 *
 * It adds no persistence logic of its own: every write goes through the existing
 * ExpressionService, inside one transaction, so all of its guards apply unchanged
 * (built-in Expressions are read-only, isBuiltIn can never be set, AU intensity /
 * phase type / phase order / STATIC-has-no-phases validation). Nested service
 * transactions become savepoints of the outer one, so a failure anywhere rolls the
 * whole save back.
 *
 * Domain values only: intensity 0.0–1.0, laterality is an Expression-instance value.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ExpressionLibraryFields } from '@hairuibo/shared-types';

import type {
  Expression,
  ExpressionAU,
  ExpressionMode,
  ExpressionPhase,
  ExpressionPhaseAU,
  ExpressionPhaseType,
} from '@hairuibo/shared-types';
import type {
  CreateExpressionAUInput,
  CreateExpressionInput,
  CreateExpressionPhaseAUInput,
  CreateExpressionPhaseInput,
  UpdateExpressionInput,
} from './types';
import { ExpressionService } from './expression-service';

const LATERALITIES = ['left', 'right', 'bilateral', 'unilateral'] as const;
const PHASE_ORDER: readonly ExpressionPhaseType[] = ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'];
const AU_PATTERN = /^AU[1-9][0-9]*$/;

export interface AuthoringAu {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly auNumber: string;
  readonly intensity: number;
  readonly laterality: string | null;
  readonly weight: number | null;
  readonly notes: string | null;
}

export interface AuthoringPhase {
  readonly phaseType: ExpressionPhaseType;
  readonly duration: number | null;
  readonly performanceNote: string | null;
  readonly aus: readonly AuthoringAu[];
}

export interface AuthoringPerformance {
  readonly gazeDirection: string | null;
  readonly gazeIntensity: number | null;
  readonly gazeNotes: string | null;
  readonly blinkMode: string | null;
  readonly blinkRate: number | null;
  readonly blinkNotes: string | null;
  readonly lipsState: string | null;
  readonly lipsIntensity: number | null;
  readonly lipsNotes: string | null;
  readonly jawState: string | null;
  readonly jawIntensity: number | null;
  readonly jawNotes: string | null;
}

export interface AuthoringContent extends ExpressionLibraryFields {
  readonly name: string;
  readonly description: string | null;
  readonly category: string | null;
  readonly mode: ExpressionMode;
  readonly emotionContext: string | null;
  readonly narrativeContext: string | null;
  readonly performanceDescription: string | null;
  readonly promptDescription: string | null;
  readonly metadata: string | null;
  readonly performance: AuthoringPerformance;
  readonly aus: readonly AuthoringAu[];
  readonly phases: readonly AuthoringPhase[];
}

export interface AuthoringRecord {
  readonly id: string;
  readonly isBuiltIn: boolean;
  readonly editable: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly content: AuthoringContent;
}

function invalid(field: string, message: string): never {
  throw new HairuiboError(DATABASE_ENTRY_ERROR_CODES.EXPRESSION_DRAFT_INVALID, message, { field });
}

/** Stable, storage-independent order: ascending AU number (AU1, AU4, AU15, ...). */
function sortAus(aus: AuthoringAu[]): AuthoringAu[] {
  return aus.sort(
    (left, right) => Number(left.auNumber.slice(2)) - Number(right.auNumber.slice(2)),
  );
}

function undef<T>(value: T | null): T | undefined {
  return value === null ? undefined : value;
}

export class ExpressionAuthoringService {
  private readonly db: Database.Database;
  private readonly expressions: ExpressionService;

  constructor(db: Database.Database) {
    this.db = db;
    this.expressions = new ExpressionService(db);
  }

  /** Load one expression (user or built-in row) as a whole draft record. */
  load(expressionId: string): AuthoringRecord {
    const row = this.expressions.getById(expressionId);
    if (!row) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }
    return this.toRecord(
      row,
      this.expressions.getAUComposition(expressionId),
      this.expressions.getPhases(expressionId),
    );
  }

  /**
   * Create (expressionId = null) or update a USER expression from a whole draft.
   * Updating a built-in row throws EXPRESSION_BUILTIN_READ_ONLY (existing guard).
   */
  save(expressionId: string | null, content: AuthoringContent): AuthoringRecord {
    this.assertValid(content);

    const doSave = this.db.transaction((): string => {
      let id: string;
      if (expressionId === null) {
        id = this.expressions.create(this.toCreateInput(content), this.toAus(content.aus, '')).id;
      } else {
        // Existence + built-in guard are enforced by the service itself.
        id = expressionId;
        this.expressions.update(id, this.toUpdateInput(content));
        this.expressions.setAUComposition(id, this.toAus(content.aus, id));
      }
      this.savePhases(id, content);
      if (content.tags !== undefined) this.expressions.setLibraryTags(id, content.tags);
      if (content.references !== undefined) {
        for (const ref of this.expressions.getAssetReferences(id))
          this.expressions.removeAssetReference(ref.id);
        for (const ref of content.references)
          this.expressions.addAssetReference({
            expressionId: id,
            assetId: ref.assetId,
            role: ref.role,
            ...(ref.notes !== null ? { notes: ref.notes } : {}),
          });
      }
      return id;
    });

    return this.load(doSave());
  }

  // ---- phases ----

  private savePhases(id: string, content: AuthoringContent): void {
    if (content.mode !== 'DYNAMIC') {
      // A STATIC expression has no phases; clear any left from an earlier DYNAMIC version.
      for (const phase of this.expressions.getPhases(id)) this.expressions.removePhase(phase.id);
      return;
    }
    const ordered = [...content.phases].sort(
      (left, right) => PHASE_ORDER.indexOf(left.phaseType) - PHASE_ORDER.indexOf(right.phaseType),
    );
    const inputs: CreateExpressionPhaseInput[] = ordered.map((phase) => ({
      expressionId: id,
      phaseType: phase.phaseType,
      orderIndex: PHASE_ORDER.indexOf(phase.phaseType),
      ...(phase.duration !== null ? { duration: phase.duration } : {}),
      ...(phase.performanceNote !== null ? { performanceNote: phase.performanceNote } : {}),
    }));
    const saved = this.expressions.setPhases(id, inputs);
    ordered.forEach((phase, index) => {
      const row = saved[index];
      if (row === undefined) return;
      const overrides: CreateExpressionPhaseAUInput[] = phase.aus.map((au) => ({
        phaseId: row.id,
        auNumber: au.auNumber,
        intensity: au.intensity,
        ...(au.leftValue !== undefined && au.rightValue !== undefined
          ? { leftValue: au.leftValue, rightValue: au.rightValue }
          : {}),
        ...(au.laterality !== null ? { lateralityOverride: au.laterality } : {}),
        ...(au.weight !== null ? { weight: au.weight } : {}),
        ...(au.notes !== null ? { notes: au.notes } : {}),
      }));
      this.expressions.setPhaseAUOverrides(row.id, overrides);
    });
  }

  // ---- mapping ----

  private toAus(aus: readonly AuthoringAu[], expressionId: string): CreateExpressionAUInput[] {
    return aus.map((au) => ({
      expressionId,
      auNumber: au.auNumber,
      intensity: au.intensity,
      ...(au.leftValue !== undefined && au.rightValue !== undefined
        ? { leftValue: au.leftValue, rightValue: au.rightValue }
        : {}),
      ...(au.laterality !== null ? { lateralityOverride: au.laterality } : {}),
      ...(au.weight !== null ? { weight: au.weight } : {}),
      ...(au.notes !== null ? { notes: au.notes } : {}),
    }));
  }

  /** isBuiltIn is deliberately never part of the authoring input. */
  private toCreateInput(content: AuthoringContent): CreateExpressionInput {
    const p = content.performance;
    return {
      ...(content.facialRegion !== undefined && content.facialRegion !== null
        ? { facialRegion: content.facialRegion }
        : {}),
      name: content.name.trim(),
      mode: content.mode,
      description: undef(content.description),
      category: undef(content.category),
      emotionContext: undef(content.emotionContext),
      narrativeContext: undef(content.narrativeContext),
      performanceDescription: undef(content.performanceDescription),
      promptDescription: undef(content.promptDescription),
      metadata: undef(content.metadata),
      gazeDirection: undef(p.gazeDirection),
      gazeIntensity: undef(p.gazeIntensity),
      gazeNotes: undef(p.gazeNotes),
      blinkMode: undef(p.blinkMode),
      blinkRate: undef(p.blinkRate),
      blinkNotes: undef(p.blinkNotes),
      lipsState: undef(p.lipsState),
      lipsIntensity: undef(p.lipsIntensity),
      lipsNotes: undef(p.lipsNotes),
      jawState: undef(p.jawState),
      jawIntensity: undef(p.jawIntensity),
      jawNotes: undef(p.jawNotes),
    };
  }

  /** Updates write every authoring field (null clears), so the record equals the draft. */
  private toUpdateInput(content: AuthoringContent): UpdateExpressionInput {
    const p = content.performance;
    return {
      ...(content.facialRegion !== undefined ? { facialRegion: content.facialRegion } : {}),
      name: content.name.trim(),
      mode: content.mode,
      description: content.description,
      category: content.category,
      emotionContext: content.emotionContext,
      narrativeContext: content.narrativeContext,
      performanceDescription: content.performanceDescription,
      promptDescription: content.promptDescription,
      metadata: content.metadata,
      gazeDirection: p.gazeDirection,
      gazeIntensity: p.gazeIntensity,
      gazeNotes: p.gazeNotes,
      blinkMode: p.blinkMode,
      blinkRate: p.blinkRate,
      blinkNotes: p.blinkNotes,
      lipsState: p.lipsState,
      lipsIntensity: p.lipsIntensity,
      lipsNotes: p.lipsNotes,
      jawState: p.jawState,
      jawIntensity: p.jawIntensity,
      jawNotes: p.jawNotes,
    };
  }

  private toRecord(
    row: Expression,
    aus: readonly ExpressionAU[],
    phases: readonly ExpressionPhase[],
  ): AuthoringRecord {
    const auDto = (au: ExpressionAU | ExpressionPhaseAU): AuthoringAu => ({
      auNumber: au.auNumber,
      intensity: au.intensity,
      ...(au.leftValue !== undefined && au.rightValue !== undefined
        ? { leftValue: au.leftValue, rightValue: au.rightValue }
        : {}),
      laterality: au.lateralityOverride,
      weight: au.weight,
      notes: au.notes,
    });
    const isBuiltIn = row.isBuiltIn === 1;
    return {
      id: row.id,
      isBuiltIn,
      editable: !isBuiltIn,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      content: {
        ...(row.facialRegion !== null ? { facialRegion: row.facialRegion } : {}),
        ...(row.entryId ? { tags: this.expressions.getLibraryTags(row.id) } : {}),
        references: this.expressions
          .getAssetReferences(row.id)
          .map((ref) => ({ assetId: ref.assetId, role: ref.role, notes: ref.notes })),
        name: row.name,
        description: row.description,
        category: row.category,
        mode: row.mode,
        emotionContext: row.emotionContext,
        narrativeContext: row.narrativeContext,
        performanceDescription: row.performanceDescription,
        promptDescription: row.promptDescription,
        metadata: row.metadata,
        performance: {
          gazeDirection: row.gazeDirection,
          gazeIntensity: row.gazeIntensity,
          gazeNotes: row.gazeNotes,
          blinkMode: row.blinkMode,
          blinkRate: row.blinkRate,
          blinkNotes: row.blinkNotes,
          lipsState: row.lipsState,
          lipsIntensity: row.lipsIntensity,
          lipsNotes: row.lipsNotes,
          jawState: row.jawState,
          jawIntensity: row.jawIntensity,
          jawNotes: row.jawNotes,
        },
        aus: sortAus(aus.map(auDto)),
        phases: [...phases]
          .sort((left, right) => left.orderIndex - right.orderIndex)
          .map((phase) => ({
            phaseType: phase.phaseType,
            duration: phase.duration,
            performanceNote: phase.performanceNote,
            aus: sortAus(this.expressions.getPhaseAUOverrides(phase.id).map(auDto)),
          })),
      },
    };
  }

  // ---- service-level invariants (Main also validates with the shared contract validator) ----

  private assertValid(content: AuthoringContent): void {
    if (content.name.trim().length === 0) invalid('name', 'Expression name is required');
    const checkAus = (aus: readonly AuthoringAu[], path: string): void => {
      const seen = new Set<string>();
      aus.forEach((au, index) => {
        const at = `${path}[${index}]`;
        if (
          (au.leftValue !== undefined || au.rightValue !== undefined) &&
          ![au.leftValue, au.rightValue].every(
            (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1,
          )
        )
          invalid(at, 'Both side values must be finite intensities in [0,1]');
        if (!AU_PATTERN.test(au.auNumber))
          invalid(`${at}.auNumber`, `Invalid AU code "${au.auNumber}"`);
        if (seen.has(au.auNumber)) invalid(`${at}.auNumber`, `Duplicate AU ${au.auNumber}`);
        seen.add(au.auNumber);
        if (au.laterality !== null && !LATERALITIES.some((value) => value === au.laterality))
          invalid(`${at}.laterality`, `Unsupported laterality "${au.laterality}"`);
      });
    };
    checkAus(content.aus, 'aus');
    const phases = new Set<string>();
    content.phases.forEach((phase, index) => {
      if (phases.has(phase.phaseType))
        invalid(`phases[${index}].phaseType`, `Duplicate phase ${phase.phaseType}`);
      phases.add(phase.phaseType);
      checkAus(phase.aus, `phases[${index}].aus`);
    });
  }
}

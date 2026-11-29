/**
 * Expression Resolver Service (M08-A11)
 *
 * Resolves the runtime view of an Expression by merging:
 * 1. Expression base data (gaze, blink, lips, jaw, context)
 * 2. AU Composition → resolved through FACSResolverService
 * 3. Phase overrides → inherited from Expression base when null
 *
 * Key invariants:
 * - Expression NEVER copies Canonical FACS or Extension Set data
 * - Resolution is computed at runtime, NEVER persisted
 * - Phase null fields inherit from Expression base
 * - Phase AU overrides replace base AU intensity
 */

import type Database from 'better-sqlite3';
import type {
  Expression,
  ExpressionAU,
  ExpressionPhaseAU,
  ResolvedExpressionPerformance,
  ResolvedAU,
  ResolvedPhase,
} from '@hairuibo/shared-types';
import { ExpressionRepository } from './expression-repository';
import { ExpressionAURepository } from './expression-au-repository';
import { ExpressionPhaseRepository } from './expression-phase-repository';
import { ExpressionPhaseAURepository } from './expression-phase-au-repository';
import { FACSResolverService } from './facs-resolver-service';
import { FACSUnitRepository } from './facs-unit-repository';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';

export class ExpressionResolverService {
  private readonly exprRepo: ExpressionRepository;
  private readonly auRepo: ExpressionAURepository;
  private readonly phaseRepo: ExpressionPhaseRepository;
  private readonly phaseAuRepo: ExpressionPhaseAURepository;
  private readonly facsResolver: FACSResolverService;
  private readonly facsUnitRepo: FACSUnitRepository;

  constructor(db: Database.Database) {
    this.exprRepo = new ExpressionRepository(db);
    this.auRepo = new ExpressionAURepository(db);
    this.phaseRepo = new ExpressionPhaseRepository(db);
    this.phaseAuRepo = new ExpressionPhaseAURepository(db);
    this.facsResolver = new FACSResolverService(db);
    this.facsUnitRepo = new FACSUnitRepository(db);
  }

  /**
   * Resolve the full runtime view of an Expression.
   *
   * For STATIC: returns base AU composition + context.
   * For DYNAMIC: returns base + all phases with overrides.
   */
  resolve(expressionId: string): ResolvedExpressionPerformance {
    const expression = this.exprRepo.findById(expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }

    // Resolve base AU composition through FACSResolverService
    const baseAUs = this.resolveBaseAUs(expression);

    // Resolve phases (DYNAMIC only)
    const phases = expression.mode === 'DYNAMIC' ? this.resolvePhases(expression) : [];

    return {
      expressionId: expression.id,
      mode: expression.mode,
      extensionSetId: expression.extensionSetId,
      auComposition: baseAUs,
      phases,
      gazeDirection: expression.gazeDirection,
      gazeIntensity: expression.gazeIntensity,
      gazeNotes: expression.gazeNotes,
      blinkMode: expression.blinkMode,
      blinkRate: expression.blinkRate,
      blinkNotes: expression.blinkNotes,
      lipsState: expression.lipsState,
      lipsIntensity: expression.lipsIntensity,
      lipsNotes: expression.lipsNotes,
      jawState: expression.jawState,
      jawIntensity: expression.jawIntensity,
      jawNotes: expression.jawNotes,
      emotionContext: expression.emotionContext,
      narrativeContext: expression.narrativeContext,
      performanceDescription: expression.performanceDescription,
      promptDescription: expression.promptDescription,
    };
  }

  /**
   * Resolve base AU composition.
   * If extensionSetId is set, resolve AU through FACSResolverService.
   * Otherwise, use canonical FACS names.
   */
  private resolveBaseAUs(expression: Expression): ResolvedAU[] {
    const auRows = this.auRepo.findByExpressionId(expression.id);
    const resolved: ResolvedAU[] = [];

    // If extensionSetId is set, get resolved FACS units for AU name lookup
    let resolvedFACSMap: Map<string, { name: string | null; muscleGroup: string | null }> | null =
      null;
    if (expression.extensionSetId) {
      try {
        const resolvedUnits = this.facsResolver.resolveAll(expression.extensionSetId);
        resolvedFACSMap = new Map(
          resolvedUnits.map((u) => [u.auNumber, { name: u.name, muscleGroup: u.muscleGroup }]),
        );
      } catch {
        // Extension Set may be archived but still resolvable
        resolvedFACSMap = null;
      }
    }

    for (const au of auRows) {
      let canonicalName: string | null = null;
      let canonicalMuscleGroup: string | null = null;

      if (resolvedFACSMap) {
        const resolvedUnit = resolvedFACSMap.get(au.auNumber);
        if (resolvedUnit) {
          canonicalName = resolvedUnit.name;
          canonicalMuscleGroup = resolvedUnit.muscleGroup;
        }
      } else if (!expression.extensionSetId) {
        const canonical = this.facsUnitRepo.findByAuNumber(au.auNumber);
        if (canonical && canonical.isBuiltIn === 1) {
          canonicalName = canonical.name;
          canonicalMuscleGroup = canonical.muscleGroup;
        }
      }

      resolved.push({
        auNumber: au.auNumber,
        intensity: au.intensity,
        ...(au.leftValue !== undefined && au.rightValue !== undefined
          ? { leftValue: au.leftValue, rightValue: au.rightValue }
          : {}),
        laterality: au.lateralityOverride,
        weight: au.weight,
        source: 'base',
        canonicalName,
        canonicalMuscleGroup,
      });
    }

    return resolved;
  }

  /**
   * Resolve DYNAMIC expression phases.
   * Null override fields inherit from Expression base.
   * Phase AU overrides replace base AU intensity.
   */
  private resolvePhases(expression: Expression): ResolvedPhase[] {
    const phaseRows = this.phaseRepo.findByExpressionId(expression.id);
    const baseAUs = this.auRepo.findByExpressionId(expression.id);

    return phaseRows.map((phase) => {
      // Get phase AU overrides
      const phaseAuRows = this.phaseAuRepo.findByPhaseId(phase.id);

      // Build phase AU composition: override base AUs with phase overrides
      const phaseAUs = this.resolvePhaseAUs(baseAUs, phaseAuRows);

      return {
        phaseType: phase.phaseType,
        orderIndex: phase.orderIndex,
        duration: phase.duration,
        auComposition: phaseAUs,
        // Inherit from Expression base when override is null
        gazeDirection: phase.gazeDirectionOverride ?? expression.gazeDirection,
        gazeIntensity: phase.gazeIntensityOverride ?? expression.gazeIntensity,
        blinkMode: phase.blinkModeOverride ?? expression.blinkMode,
        blinkRate: phase.blinkRateOverride ?? expression.blinkRate,
        lipsState: phase.lipsStateOverride ?? expression.lipsState,
        lipsIntensity: phase.lipsIntensityOverride ?? expression.lipsIntensity,
        jawState: phase.jawStateOverride ?? expression.jawState,
        jawIntensity: phase.jawIntensityOverride ?? expression.jawIntensity,
        performanceNote: phase.performanceNote,
      };
    });
  }

  /**
   * Resolve phase AU composition.
   * Base AUs are the starting point; phase overrides replace matching AUs.
   * AUs only in phase overrides are added as 'override' source.
   */
  private resolvePhaseAUs(
    baseAUs: ExpressionAU[],
    phaseAuOverrides: ExpressionPhaseAU[],
  ): ResolvedAU[] {
    const overrideMap = new Map<string, ExpressionPhaseAU>();
    for (const pau of phaseAuOverrides) {
      overrideMap.set(pau.auNumber, pau);
    }

    const resolved: ResolvedAU[] = [];

    // Process base AUs first
    for (const baseAu of baseAUs) {
      const override = overrideMap.get(baseAu.auNumber);
      if (override) {
        // Override takes precedence
        resolved.push({
          auNumber: baseAu.auNumber,
          intensity: override.intensity,
          ...(override.leftValue !== undefined && override.rightValue !== undefined
            ? { leftValue: override.leftValue, rightValue: override.rightValue }
            : {}),
          laterality: override.lateralityOverride ?? baseAu.lateralityOverride,
          weight: override.weight ?? baseAu.weight,
          source: 'override',
          canonicalName: null,
          canonicalMuscleGroup: null,
        });
        overrideMap.delete(baseAu.auNumber);
      } else {
        // Base AU unchanged
        resolved.push({
          auNumber: baseAu.auNumber,
          intensity: baseAu.intensity,
          ...(baseAu.leftValue !== undefined && baseAu.rightValue !== undefined
            ? { leftValue: baseAu.leftValue, rightValue: baseAu.rightValue }
            : {}),
          laterality: baseAu.lateralityOverride,
          weight: baseAu.weight,
          source: 'base',
          canonicalName: null,
          canonicalMuscleGroup: null,
        });
      }
    }

    // Add remaining phase-only AU overrides (not in base)
    for (const override of overrideMap.values()) {
      resolved.push({
        auNumber: override.auNumber,
        intensity: override.intensity,
        ...(override.leftValue !== undefined && override.rightValue !== undefined
          ? { leftValue: override.leftValue, rightValue: override.rightValue }
          : {}),
        laterality: override.lateralityOverride,
        weight: override.weight,
        source: 'override',
        canonicalName: null,
        canonicalMuscleGroup: null,
      });
    }

    return resolved;
  }
}

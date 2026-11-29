/**
 * FacialPerformanceResolver — input / output contracts (IMPLEMENT-D).
 *
 * The resolver turns an ALREADY-SELECTED Expression (+ its linked
 * performance knowledge + explicit caller overrides) into one read-only
 * ResolvedPerformance. It never selects expressions, never infers intent,
 * and never fills unspecified fields: an absent field stays absent.
 */

import type { ExpressionPhaseType, ResolvedExpressionPerformance } from '@hairuibo/shared-types';
import type {
  ExpressionRef,
  ExpressionScope,
  ExpressionSource,
} from './expression-knowledge.types';
import type { PerformanceResearchStatus } from './performance-knowledge-service';

// ---- Merge priority ----

/** Where a resolved value came from. */
export type ResolutionOrigin = 'EXPLICIT_OVERRIDE' | 'EXPRESSION' | 'PERFORMANCE_PROFILE';

/**
 * Deterministic field merge priority (highest first). There is no
 * "Hairuibo safe default" layer: the sealed pack defines none, so none is
 * invented. Research evidence (FACT / DATASET_SPECIFIC / DERIVED /
 * CONTEXT_DEPENDENT_CONFLICT) is never a merge layer.
 */
export const RESOLUTION_MERGE_PRIORITY: readonly ResolutionOrigin[] = [
  'EXPLICIT_OVERRIDE',
  'EXPRESSION',
  'PERFORMANCE_PROFILE',
];

// ---- Input ----

/** Explicit per-AU override. `auNumber` must already be canonical AU<n>. */
export interface AuOverride {
  readonly auNumber: string;
  /** Only an explicit `true` activates an optional AU; `false` deactivates. */
  readonly active?: boolean;
  /** Hairuibo/user runtime intensity, 0.0–1.0. */
  readonly intensity?: number;
  /** Instance laterality (stored as given; never written to canonical). */
  readonly laterality?: string;
  readonly weight?: number;
}

export interface PhaseTimingOverride {
  /** Same unit as the existing t_expression_phase.duration; never converted. */
  readonly duration: number;
}

/** Whole-slot replacement value: descriptive text or a flat record. */
export type CoordinationOverrideValue = string | Readonly<Record<string, string | number>>;

export interface FacialPerformanceOverrides {
  readonly aus?: readonly AuOverride[];
  readonly timing?: Readonly<Partial<Record<ExpressionPhaseType, PhaseTimingOverride>>>;
  readonly temporalProfile?: string;
  readonly intensityProfile?: string;
  readonly gaze?: CoordinationOverrideValue;
  readonly blink?: CoordinationOverrideValue;
  readonly headPose?: CoordinationOverrideValue;
  readonly jaw?: CoordinationOverrideValue;
  readonly lips?: CoordinationOverrideValue;
  readonly asymmetry?: CoordinationOverrideValue;
  readonly actingNotes?: readonly string[];
}

export interface FacialPerformanceResolveInput {
  /** Explicit identity — the resolver never chooses an expression. */
  readonly expression: ExpressionRef;
  /**
   * Performance profiles to consult (profile id = AU code). When omitted,
   * the profiles linked to the active AUs are used.
   */
  readonly performanceProfileIds?: readonly string[];
  readonly overrides?: FacialPerformanceOverrides;
}

// ---- Output ----

export type ResolvedValue = string | number | Readonly<Record<string, string | number>>;

/** One resolved descriptive field with its provenance. */
export interface ResolvedField {
  readonly value: ResolvedValue;
  readonly origin: ResolutionOrigin;
  /** Pack fieldOrigin as stored (sourceBacked / inferred / hairuiboProposed), else null. */
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
  readonly notFACSOfficial: true;
}

export type ResolvedAuRole = 'PRIMARY' | 'OPTIONAL' | 'SUPPRESSING';

export interface ResolvedAuEntry {
  /** Stored value, unchanged (e.g. "AU12", "AU6 reduced or absent", "AU6|AU7"). */
  readonly descriptor: string;
  /** AU<n> codes found in the descriptor (no normalization). */
  readonly auCodes: readonly string[];
  readonly role: ResolvedAuRole;
  readonly active: boolean;
  readonly origin: ResolutionOrigin;
  /** Hairuibo/user runtime intensity only; never vendor/dataset intensity. */
  readonly intensity: number | null;
  readonly intensitySource: 'USER_EXPRESSION' | 'EXPLICIT_OVERRIDE' | null;
  readonly laterality: string | null;
  readonly weight: number | null;
  readonly overriddenFields: readonly string[];
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
  readonly canonicalStatus: 'NOT_READY';
}

/** Phase AU as resolved by the existing ExpressionResolverService rules. */
export interface ResolvedPhaseAu {
  readonly auNumber: string;
  readonly intensity: number;
  readonly laterality: string | null;
  readonly weight: number | null;
  /** 'base' = expression AU; 'override' = stored phase AU override. */
  readonly source: 'base' | 'override';
}

export interface ResolvedPhaseTiming {
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly durationOrigin: ResolutionOrigin | null;
  readonly origin: ResolutionOrigin;
  readonly auComposition: readonly ResolvedPhaseAu[];
  /** Only non-null values (phase override or inherited from the expression). */
  readonly coordination: Readonly<Record<string, string | number>>;
  readonly performanceNote: string | null;
  readonly timeModelOrigin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
}

/** Only phases that actually exist (or were explicitly overridden) are present. */
export interface ResolvedTiming {
  readonly onset?: ResolvedPhaseTiming;
  readonly peak?: ResolvedPhaseTiming;
  readonly hold?: ResolvedPhaseTiming;
  readonly recovery?: ResolvedPhaseTiming;
  readonly temporalProfile?: ResolvedField;
}

export interface ResolvedActingNote {
  readonly text: string;
  readonly origin: ResolutionOrigin;
  /** e.g. performance.masking, performanceDescription, AU6:proposal, override */
  readonly sourceField: string;
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
}

/** Performance evidence is metadata/context; only HAIRUIBO_PROPOSED can be applied. */
export interface ResolvedPerformanceEvidence {
  readonly profileId: string;
  readonly field: string;
  readonly finding: unknown;
  readonly evidenceClass: string;
  readonly researchStatus: PerformanceResearchStatus;
  readonly universal: boolean | null;
  readonly provenanceRefs: readonly string[];
  readonly applied: boolean;
  readonly appliedTo: string | null;
}

/** Hairuibo temporal-model rule offered as a candidate; never auto-applied here. */
export interface HairuiboRuleCandidate {
  readonly id: string;
  readonly rule: string | null;
  readonly origin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
  readonly basedOnSources: readonly string[];
  readonly applied: false;
}

export type ResolutionWarningCode =
  'CANONICAL_NOT_READY' | 'OPTIONAL_AU_NOT_ACTIVATED' | 'PERFORMANCE_CONFLICT_NOT_APPLIED';

export interface ResolutionWarning {
  readonly code: ResolutionWarningCode;
  readonly message: string;
  readonly details: readonly string[];
}

export interface ResolvedExpressionIdentity {
  readonly ref: ExpressionRef;
  readonly id: string;
  readonly scope: ExpressionScope;
  readonly source: ExpressionSource;
  /** Built-in 6/6/8 tier; null for user expressions. */
  readonly classification: string | null;
  readonly name: Readonly<Record<string, string>>;
  readonly builtIn: boolean;
  readonly semantic: Readonly<Record<string, unknown>> | null;
  readonly context: Readonly<Record<string, unknown>> | null;
  readonly notFACSOfficial: true;
}

export interface ResolutionProvenanceSummary {
  readonly expressionOrigin: string;
  readonly expressionSourceIds: readonly string[];
  readonly contentVersion: string | null;
  readonly performanceProfileIds: readonly string[];
  /** Field path → winning layer. */
  readonly fieldOrigins: Readonly<Record<string, ResolutionOrigin>>;
  readonly overrideFields: readonly string[];
  readonly hairuiboProposedFields: readonly string[];
  readonly researchBackedFields: readonly string[];
}

export interface ResolvedPerformance {
  readonly expression: ResolvedExpressionIdentity;
  /** Active AUs (primary, explicitly activated, or explicitly added). */
  readonly auComposition: readonly ResolvedAuEntry[];
  /** Optional AUs that were NOT activated (never auto-activated). */
  readonly optionalAUs: readonly ResolvedAuEntry[];
  readonly suppressingAUs: readonly ResolvedAuEntry[];
  /** Primary AUs explicitly deactivated by an override. */
  readonly deactivatedAUs: readonly ResolvedAuEntry[];
  readonly intensityProfile?: ResolvedField;
  readonly timing: ResolvedTiming;
  readonly gaze?: ResolvedField;
  readonly blink?: ResolvedField;
  readonly headPose?: ResolvedField;
  readonly jaw?: ResolvedField;
  readonly lips?: ResolvedField;
  readonly asymmetry?: ResolvedField;
  readonly actingNotes: readonly ResolvedActingNote[];
  readonly performanceEvidence: readonly ResolvedPerformanceEvidence[];
  readonly hairuiboRuleCandidates: readonly HairuiboRuleCandidate[];
  readonly confidence: string | null;
  readonly canonicalStatus: 'NOT_READY';
  readonly notFACSOfficial: true;
  readonly provenanceSummary: ResolutionProvenanceSummary;
  readonly warnings: readonly ResolutionWarning[];
}

/**
 * Read-only port satisfied by the existing database-entry-core
 * ExpressionResolverService (phase inheritance + phase AU overrides are
 * reused from there, not re-implemented).
 */
export interface UserExpressionResolutionSource {
  resolve(expressionId: string): ResolvedExpressionPerformance;
}

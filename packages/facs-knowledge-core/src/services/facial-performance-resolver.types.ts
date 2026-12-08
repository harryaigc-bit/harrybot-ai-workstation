import type { ExpressionPhaseType, ResolvedExpressionPerformance } from '@hairuibo/shared-types';
import type {
  ExpressionRef,
  ExpressionScope,
  ExpressionSource,
} from './expression-knowledge.types';
import type { PerformanceResearchStatus } from './performance-knowledge-service';
export type ResolutionOrigin = 'EXPLICIT_OVERRIDE' | 'EXPRESSION' | 'PERFORMANCE_PROFILE';
export const RESOLUTION_MERGE_PRIORITY: readonly ResolutionOrigin[] = [
  'EXPLICIT_OVERRIDE',
  'EXPRESSION',
  'PERFORMANCE_PROFILE',
];
export interface AuOverride {
  readonly auNumber: string;
  readonly active?: boolean;
  readonly intensity?: number;
  readonly laterality?: string;
  readonly weight?: number;
}
export interface PhaseTimingOverride {
  readonly duration: number;
}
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
  readonly expression: ExpressionRef;
  readonly performanceProfileIds?: readonly string[];
  readonly overrides?: FacialPerformanceOverrides;
}
export type ResolvedValue = string | number | Readonly<Record<string, string | number>>;
export interface ResolvedField {
  readonly value: ResolvedValue;
  readonly origin: ResolutionOrigin;
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
  readonly notFACSOfficial: true;
}
export type ResolvedAuRole = 'PRIMARY' | 'OPTIONAL' | 'SUPPRESSING';
export interface ResolvedAuEntry {
  readonly descriptor: string;
  readonly auCodes: readonly string[];
  readonly role: ResolvedAuRole;
  readonly active: boolean;
  readonly origin: ResolutionOrigin;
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
export interface ResolvedPhaseAu {
  readonly auNumber: string;
  readonly intensity: number;
  readonly laterality: string | null;
  readonly weight: number | null;
  readonly source: 'base' | 'override';
}
export interface ResolvedPhaseTiming {
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly durationOrigin: ResolutionOrigin | null;
  readonly origin: ResolutionOrigin;
  readonly auComposition: readonly ResolvedPhaseAu[];
  readonly coordination: Readonly<Record<string, string | number>>;
  readonly performanceNote: string | null;
  readonly timeModelOrigin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
}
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
  readonly sourceField: string;
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
}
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
  readonly fieldOrigins: Readonly<Record<string, ResolutionOrigin>>;
  readonly overrideFields: readonly string[];
  readonly hairuiboProposedFields: readonly string[];
  readonly researchBackedFields: readonly string[];
}
export interface ResolvedPerformance {
  readonly expression: ResolvedExpressionIdentity;
  readonly auComposition: readonly ResolvedAuEntry[];
  readonly optionalAUs: readonly ResolvedAuEntry[];
  readonly suppressingAUs: readonly ResolvedAuEntry[];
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
export interface UserExpressionResolutionSource {
  resolve(expressionId: string): ResolvedExpressionPerformance;
}

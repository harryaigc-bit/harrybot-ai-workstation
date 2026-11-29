/**
 * FACS Knowledge Repository — domain types (IMPLEMENT-B).
 *
 * Every returned object is deep-frozen (same immutability strategy as the
 * IMPLEMENT-A loader), so these types are readonly all the way down.
 */

/** Logical collections exposed by the repository. */
export type KnowledgeDomain =
  | 'facs-safe-knowledge'
  | 'anatomy'
  | 'observation'
  | 'performance'
  | 'expression'
  | 'runtime-reference'
  | 'f02-reference'
  | 'provenance';

/** Identity of the loaded generation a repository snapshot is bound to. */
export interface KnowledgeGeneration {
  readonly sourcePackId: string;
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  /** SHA-256 of the sealed source pack (whole-pack identity). */
  readonly sourcePackSha256: string;
}

/** One included field of the production safe knowledge. */
export interface SafeKnowledgeField {
  readonly knowledgeId: string;
  readonly code: string;
  readonly field: string;
  readonly layer: string;
  readonly value: unknown;
  readonly status: string;
  readonly origin: string;
  readonly notFACSOfficial: boolean;
  readonly confidence: string | null;
  readonly flags: readonly string[];
  readonly attributionRequired: boolean;
  readonly productDestinations: readonly string[];
  readonly provenanceRefs: readonly string[];
  readonly licenseRefs: readonly string[];
}

export interface AnatomyProfile {
  readonly auCode: string;
  readonly muscles: readonly string[];
  readonly primaryRegion: string | null;
  readonly secondaryRegions: readonly string[];
  readonly observableSummary: string | null;
  readonly lateralityCapability: string | null;
  /** Always null: canonical laterality is not defined at AU level. */
  readonly canonicalLaterality: null;
  readonly evidenceStatus: Readonly<Record<string, unknown>>;
  readonly provenanceRefs: readonly string[];
}

/** Observation model definition (no observation instances are stored). */
export interface ObservationModelDefinition {
  readonly origin: string | null;
  readonly notFACSOfficial: boolean;
  readonly separation: string | null;
  readonly supportedFields: readonly string[];
  readonly fields: Readonly<Record<string, unknown>>;
  readonly observationInstance: Readonly<Record<string, unknown>>;
  readonly intensityRules: Readonly<Record<string, unknown>>;
}

export interface PerformanceEvidence {
  readonly field: string;
  readonly finding: unknown;
  readonly evidenceClass: string;
  readonly provenanceRefs: readonly string[];
  readonly universal: boolean | null;
}

/** Built-in performance knowledge for one AU (profile id = AU code). */
export interface PerformanceProfile {
  readonly profileId: string;
  readonly facts: readonly PerformanceEvidence[];
  readonly datasetSpecific: readonly PerformanceEvidence[];
  readonly contextDependentEvidence: readonly PerformanceEvidence[];
}

/** Built-in expression seed from the production safe pack (read-only). */
export interface BuiltInExpression {
  readonly expressionId: string;
  readonly name: Readonly<Record<string, string>>;
  readonly tier: string;
  readonly notFACSOfficial: boolean;
  readonly confidence: string | null;
  readonly semantic: Readonly<Record<string, unknown>>;
  readonly facial: Readonly<Record<string, unknown>>;
  readonly performance: Readonly<Record<string, unknown>>;
  readonly coordination: Readonly<Record<string, unknown>>;
  readonly context: Readonly<Record<string, unknown>>;
  readonly provenanceRefs: readonly string[];
}

export interface BuiltInExpressionSummary {
  readonly expressionId: string;
  readonly name: Readonly<Record<string, string>>;
  readonly tier: string;
}

/** Capability description only — never an executable adapter. */
export interface RuntimeProviderCapability {
  /** Deterministic repository id derived from provider/component/model. */
  readonly providerId: string;
  readonly provider: string;
  readonly component: string;
  readonly model: string | null;
  readonly supportedAUs: unknown;
  readonly presence: unknown;
  readonly intensity: unknown;
  readonly laterality: unknown;
  readonly headPose: unknown;
  readonly gaze: unknown;
  readonly licenseClass: unknown;
  readonly productionEligible: unknown;
  readonly notes: unknown;
  readonly provenanceRefs: readonly string[];
}

export interface F02ReferenceEntry {
  readonly auCode: string;
  readonly ictTargets: readonly string[];
  readonly pyFeatTargets: readonly string[];
  readonly arkitTargets: readonly string[];
  readonly mediapipeRegion: unknown;
  readonly conflicts: readonly string[];
  readonly confidence: string | null;
  readonly license: string | null;
  /** Always false in this generation of knowledge. */
  readonly productionReady: false;
  readonly calibrationNeeded: boolean;
  readonly sourceIds: readonly string[];
}

export interface F02MappingConflict {
  readonly mappingConflictId: string;
  /** As stored, e.g. "AU26/AU27". */
  readonly auCode: string;
  /** Codes parsed from auCode for lookup; stored value unchanged. */
  readonly codes: readonly string[];
  readonly sourceA: string;
  readonly sourceB: string;
  readonly targetA: string;
  readonly targetB: string;
  /** Always false: the repository never adjudicates. */
  readonly adjudicated: false;
  readonly state: 'UNRESOLVED';
}

export interface F02AuReference {
  readonly auCode: string;
  readonly entries: readonly F02ReferenceEntry[];
  readonly conflicts: readonly F02MappingConflict[];
}

export interface ProvenanceSummary {
  readonly knowledgeId: string;
  readonly sourceIds: readonly string[];
  readonly origin: string;
  readonly graduationStatus: string;
  readonly notFACSOfficial: boolean;
  readonly confidence: string | null;
}

export interface ProvenanceFull extends ProvenanceSummary {
  readonly attributionRequired: boolean;
  readonly licenseRefs: readonly string[];
  readonly sources: readonly Readonly<Record<string, unknown>>[];
  readonly licenses: readonly Readonly<Record<string, unknown>>[];
}

export type ProvenanceLevel = 'summary' | 'full';

export type SearchMatchField = 'auCode' | 'expressionName' | 'semantic' | 'muscle' | 'region';

export interface KnowledgeSearchResult {
  readonly id: string;
  readonly domain: KnowledgeDomain;
  readonly label: string;
  readonly matchField: SearchMatchField;
  /** 3 = exact, 2 = prefix, 1 = substring. */
  readonly score: number;
  readonly summary: string;
}

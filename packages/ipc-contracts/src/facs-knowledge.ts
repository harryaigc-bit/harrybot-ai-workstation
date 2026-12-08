import type { FACS_KNOWLEDGE_CHANNELS } from './channels';
export type FacsKnowledgeChannel =
  (typeof FACS_KNOWLEDGE_CHANNELS)[keyof typeof FACS_KNOWLEDGE_CHANNELS];
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type JsonRecordDto = { readonly [key: string]: JsonValue };
export type FacsKnowledgeRuntimeState =
  'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'DEGRADED' | 'ERROR';
export type FacsKnowledgeErrorCategory =
  'INVALID_INPUT' | 'NOT_FOUND' | 'UNAVAILABLE' | 'FORBIDDEN' | 'INTERNAL';
export interface FacsKnowledgeErrorDto {
  readonly code: string;
  readonly message: string;
  readonly category: FacsKnowledgeErrorCategory;
  readonly recoverable: boolean;
  readonly details?: { readonly [key: string]: string | number | boolean };
}
export type FacsKnowledgeResponse<TData> =
  | { readonly ok: true; readonly data: TData }
  | { readonly ok: false; readonly error: FacsKnowledgeErrorDto };
export interface FacsKnowledgeSearchRequest {
  readonly query: string;
  readonly limit?: number;
}
export interface FacsKnowledgeAuRequest {
  readonly auCode: string;
}
export interface FacsKnowledgeExpressionIdRequest {
  readonly id: string;
}
export interface FacsKnowledgeListBuiltInExpressionsRequest {
  readonly tier?: string;
}
export interface FacsKnowledgePerformanceProfileRequest {
  readonly profileId: string;
}
export interface FacsKnowledgeRuntimeCapabilityRequest {
  readonly providerId?: string;
}
export interface FacsKnowledgeProvenanceRequest {
  readonly knowledgeId: string;
}
export type FacsExpressionScope = 'SYSTEM' | 'USER' | 'PROJECT';
export interface FacsExpressionRefDto {
  readonly scope: FacsExpressionScope;
  readonly id: string;
}
export type FacsLaterality = 'left' | 'right' | 'bilateral' | 'unilateral';
export type FacsPhaseType = 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY';
export interface FacsAuOverrideDto {
  readonly auNumber: string;
  readonly active?: boolean;
  readonly intensity?: number;
  readonly laterality?: FacsLaterality;
  readonly weight?: number;
}
export type FacsCoordinationOverrideDto = string | { readonly [key: string]: string | number };
export interface FacsPerformanceOverridesDto {
  readonly aus?: readonly FacsAuOverrideDto[];
  readonly timing?: { readonly [phase in FacsPhaseType]?: { readonly duration: number } };
  readonly temporalProfile?: string;
  readonly intensityProfile?: string;
  readonly gaze?: FacsCoordinationOverrideDto;
  readonly blink?: FacsCoordinationOverrideDto;
  readonly headPose?: FacsCoordinationOverrideDto;
  readonly jaw?: FacsCoordinationOverrideDto;
  readonly lips?: FacsCoordinationOverrideDto;
  readonly asymmetry?: FacsCoordinationOverrideDto;
  readonly actingNotes?: readonly string[];
}
export interface FacsKnowledgeResolveRequest {
  readonly expression: FacsExpressionRefDto;
  readonly performanceProfileIds?: readonly string[];
  readonly overrides?: FacsPerformanceOverridesDto;
}
export interface FacsKnowledgeStatusDto {
  readonly state: FacsKnowledgeRuntimeState;
  readonly sourcePackId: string | null;
  readonly contentVersion: string | null;
  readonly formatVersion: number | null;
  readonly schemaVersion: number | null;
  readonly degradedModules: readonly { readonly moduleId: string; readonly reason: string }[];
  readonly availableDomains: readonly string[];
  readonly expressionScopes: readonly ('SYSTEM' | 'USER')[];
  readonly canonicalStatus: 'NOT_READY';
  readonly errorCode: string | null;
}
export interface FacsKnowledgeSearchResultDto {
  readonly id: string;
  readonly domain: string;
  readonly label: string;
  readonly matchField: string;
  readonly score: number;
  readonly summary: string;
}
export interface FacsSafeKnowledgeFieldDto {
  readonly knowledgeId: string;
  readonly code: string;
  readonly field: string;
  readonly layer: string;
  readonly value: JsonValue;
  readonly status: string;
  readonly origin: string;
  readonly notFACSOfficial: boolean;
  readonly confidence: string | null;
  readonly flags: readonly string[];
  readonly attributionRequired: boolean;
}
export interface FacsAnatomyDto {
  readonly auCode: string;
  readonly muscles: readonly string[];
  readonly primaryRegion: string | null;
  readonly secondaryRegions: readonly string[];
  readonly observableSummary: string | null;
  readonly lateralityCapability: string | null;
  readonly canonicalLaterality: null;
  readonly canonicalStatus: 'NOT_READY';
}
export interface FacsExpressionSummaryDto {
  readonly ref: FacsExpressionRefDto;
  readonly name: { readonly [language: string]: string };
  readonly tier: string | null;
  readonly builtIn: boolean;
}
export interface FacsBuiltInExpressionDto {
  readonly ref: FacsExpressionRefDto;
  readonly id: string;
  readonly name: { readonly [language: string]: string };
  readonly tier: string | null;
  readonly semantic: JsonRecordDto | null;
  readonly facial: JsonRecordDto | null;
  readonly performance: JsonRecordDto | null;
  readonly coordination: JsonRecordDto | null;
  readonly context: JsonRecordDto | null;
  readonly auReferences: readonly {
    readonly auNumber: string;
    readonly canonicalStatus: 'NOT_READY';
  }[];
  readonly notFACSOfficial: true;
  readonly confidence: string | null;
  readonly builtIn: true;
  readonly editable: false;
  readonly provenance: {
    readonly origin: string;
    readonly sourceIds: readonly string[];
    readonly contentVersion: string | null;
  };
}
export interface FacsPerformanceEvidenceDto {
  readonly profileId: string;
  readonly bucket: string;
  readonly field: string;
  readonly finding: JsonValue;
  readonly evidenceClass: string;
  readonly researchStatus: string;
  readonly universal: boolean | null;
  readonly provenanceRefs: readonly string[];
}
export interface FacsPerformanceProfileDto {
  readonly profileId: string;
  readonly evidence: readonly FacsPerformanceEvidenceDto[];
  readonly countsByStatus: { readonly [status: string]: number };
}
export interface FacsRuntimeCapabilityDto {
  readonly providerId: string;
  readonly provider: string;
  readonly component: string;
  readonly model: string | null;
  readonly presence: JsonValue;
  readonly intensity: JsonValue;
  readonly laterality: JsonValue;
  readonly headPose: JsonValue;
  readonly gaze: JsonValue;
  readonly productionEligible: JsonValue;
}
export interface FacsProvenanceSummaryDto {
  readonly knowledgeId: string;
  readonly sourceIds: readonly string[];
  readonly origin: string;
  readonly graduationStatus: string;
  readonly notFACSOfficial: boolean;
  readonly confidence: string | null;
}
export type FacsResolutionOrigin = 'EXPLICIT_OVERRIDE' | 'EXPRESSION' | 'PERFORMANCE_PROFILE';
export interface FacsResolvedFieldDto {
  readonly value: string | number | { readonly [key: string]: string | number };
  readonly origin: FacsResolutionOrigin;
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
  readonly notFACSOfficial: true;
}
export interface FacsResolvedAuEntryDto {
  readonly descriptor: string;
  readonly auCodes: readonly string[];
  readonly role: 'PRIMARY' | 'OPTIONAL' | 'SUPPRESSING';
  readonly active: boolean;
  readonly origin: FacsResolutionOrigin;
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
export interface FacsResolvedPhaseAuDto {
  readonly auNumber: string;
  readonly intensity: number;
  readonly laterality: string | null;
  readonly weight: number | null;
  readonly source: 'base' | 'override';
}
export interface FacsResolvedPhaseTimingDto {
  readonly phaseType: FacsPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly durationOrigin: FacsResolutionOrigin | null;
  readonly origin: FacsResolutionOrigin;
  readonly auComposition: readonly FacsResolvedPhaseAuDto[];
  readonly coordination: { readonly [key: string]: string | number };
  readonly performanceNote: string | null;
  readonly timeModelOrigin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
}
export interface FacsResolvedTimingDto {
  readonly onset?: FacsResolvedPhaseTimingDto;
  readonly peak?: FacsResolvedPhaseTimingDto;
  readonly hold?: FacsResolvedPhaseTimingDto;
  readonly recovery?: FacsResolvedPhaseTimingDto;
  readonly temporalProfile?: FacsResolvedFieldDto;
}
export interface FacsResolvedActingNoteDto {
  readonly text: string;
  readonly origin: FacsResolutionOrigin;
  readonly sourceField: string;
  readonly fieldOrigin: string | null;
  readonly evidenceState: string | null;
  readonly provenanceRefs: readonly string[];
}
export interface FacsResolvedPerformanceEvidenceDto {
  readonly profileId: string;
  readonly field: string;
  readonly finding: JsonValue;
  readonly evidenceClass: string;
  readonly researchStatus: string;
  readonly universal: boolean | null;
  readonly provenanceRefs: readonly string[];
  readonly applied: boolean;
  readonly appliedTo: string | null;
}
export interface FacsHairuiboRuleCandidateDto {
  readonly id: string;
  readonly rule: string | null;
  readonly origin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
  readonly basedOnSources: readonly string[];
  readonly applied: false;
}
export interface FacsResolutionWarningDto {
  readonly code:
    'CANONICAL_NOT_READY' | 'OPTIONAL_AU_NOT_ACTIVATED' | 'PERFORMANCE_CONFLICT_NOT_APPLIED';
  readonly message: string;
  readonly details: readonly string[];
}
export interface FacsResolvedPerformanceDto {
  readonly expression: {
    readonly ref: FacsExpressionRefDto;
    readonly id: string;
    readonly scope: FacsExpressionScope;
    readonly source: string;
    readonly classification: string | null;
    readonly name: { readonly [language: string]: string };
    readonly builtIn: boolean;
    readonly semantic: JsonRecordDto | null;
    readonly context: JsonRecordDto | null;
    readonly notFACSOfficial: true;
  };
  readonly auComposition: readonly FacsResolvedAuEntryDto[];
  readonly optionalAUs: readonly FacsResolvedAuEntryDto[];
  readonly suppressingAUs: readonly FacsResolvedAuEntryDto[];
  readonly deactivatedAUs: readonly FacsResolvedAuEntryDto[];
  readonly intensityProfile?: FacsResolvedFieldDto;
  readonly timing: FacsResolvedTimingDto;
  readonly gaze?: FacsResolvedFieldDto;
  readonly blink?: FacsResolvedFieldDto;
  readonly headPose?: FacsResolvedFieldDto;
  readonly jaw?: FacsResolvedFieldDto;
  readonly lips?: FacsResolvedFieldDto;
  readonly asymmetry?: FacsResolvedFieldDto;
  readonly actingNotes: readonly FacsResolvedActingNoteDto[];
  readonly performanceEvidence: readonly FacsResolvedPerformanceEvidenceDto[];
  readonly hairuiboRuleCandidates: readonly FacsHairuiboRuleCandidateDto[];
  readonly confidence: string | null;
  readonly canonicalStatus: 'NOT_READY';
  readonly notFACSOfficial: true;
  readonly provenanceSummary: {
    readonly expressionOrigin: string;
    readonly expressionSourceIds: readonly string[];
    readonly contentVersion: string | null;
    readonly performanceProfileIds: readonly string[];
    readonly fieldOrigins: { readonly [path: string]: FacsResolutionOrigin };
    readonly overrideFields: readonly string[];
    readonly hairuiboProposedFields: readonly string[];
    readonly researchBackedFields: readonly string[];
  };
  readonly warnings: readonly FacsResolutionWarningDto[];
}
export interface FacsKnowledgeRequestMap {
  readonly 'hairuibo:facsknowledge:get-status': undefined;
  readonly 'hairuibo:facsknowledge:search': FacsKnowledgeSearchRequest;
  readonly 'hairuibo:facsknowledge:get-facial-knowledge': FacsKnowledgeAuRequest;
  readonly 'hairuibo:facsknowledge:get-anatomy': FacsKnowledgeAuRequest;
  readonly 'hairuibo:facsknowledge:get-builtin-expression': FacsKnowledgeExpressionIdRequest;
  readonly 'hairuibo:facsknowledge:list-builtin-expressions': FacsKnowledgeListBuiltInExpressionsRequest;
  readonly 'hairuibo:facsknowledge:get-performance-profile': FacsKnowledgePerformanceProfileRequest;
  readonly 'hairuibo:facsknowledge:resolve-performance': FacsKnowledgeResolveRequest;
  readonly 'hairuibo:facsknowledge:get-runtime-capability': FacsKnowledgeRuntimeCapabilityRequest;
  readonly 'hairuibo:facsknowledge:get-provenance-summary': FacsKnowledgeProvenanceRequest;
}
export interface FacsKnowledgeResponseMap {
  readonly 'hairuibo:facsknowledge:get-status': FacsKnowledgeResponse<FacsKnowledgeStatusDto>;
  readonly 'hairuibo:facsknowledge:search': FacsKnowledgeResponse<
    readonly FacsKnowledgeSearchResultDto[]
  >;
  readonly 'hairuibo:facsknowledge:get-facial-knowledge': FacsKnowledgeResponse<
    readonly FacsSafeKnowledgeFieldDto[]
  >;
  readonly 'hairuibo:facsknowledge:get-anatomy': FacsKnowledgeResponse<FacsAnatomyDto>;
  readonly 'hairuibo:facsknowledge:get-builtin-expression': FacsKnowledgeResponse<FacsBuiltInExpressionDto>;
  readonly 'hairuibo:facsknowledge:list-builtin-expressions': FacsKnowledgeResponse<
    readonly FacsExpressionSummaryDto[]
  >;
  readonly 'hairuibo:facsknowledge:get-performance-profile': FacsKnowledgeResponse<FacsPerformanceProfileDto>;
  readonly 'hairuibo:facsknowledge:resolve-performance': FacsKnowledgeResponse<FacsResolvedPerformanceDto>;
  readonly 'hairuibo:facsknowledge:get-runtime-capability': FacsKnowledgeResponse<
    readonly FacsRuntimeCapabilityDto[]
  >;
  readonly 'hairuibo:facsknowledge:get-provenance-summary': FacsKnowledgeResponse<FacsProvenanceSummaryDto>;
}

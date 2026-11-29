/**
 * DTO mapping and error transport for the FACS Knowledge IPC boundary.
 *
 * Every DTO is built by explicit field picks (or a JSON round-trip for the
 * resolver output, whose structure is exactly the contract), so internal
 * objects — repositories, services, Maps/Sets, frozen snapshots, license
 * ledgers, F02 data — can never cross the boundary by accident.
 *
 * Errors become a stable DTO. Internal detail (absolute paths, stacks, SQLite
 * or userData locations, pack-internal paths) is scrubbed here; developers get
 * the full error through the Main log only.
 */

import { FACS_KNOWLEDGE_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import type {
  AnatomyProfile,
  ExpressionKnowledgeView,
  ExpressionSummary,
  KnowledgeSearchResult,
  PerformanceProfileView,
  ProvenanceSummary,
  ResolvedPerformance,
  RuntimeProviderCapability,
  SafeKnowledgeField,
} from '@hairuibo/facs-knowledge-core';
import type {
  FacsAnatomyDto,
  FacsBuiltInExpressionDto,
  FacsExpressionSummaryDto,
  FacsKnowledgeErrorCategory,
  FacsKnowledgeErrorDto,
  FacsKnowledgeSearchResultDto,
  FacsPerformanceProfileDto,
  FacsProvenanceSummaryDto,
  FacsResolvedPerformanceDto,
  FacsRuntimeCapabilityDto,
  FacsSafeKnowledgeFieldDto,
  JsonRecordDto,
  JsonValue,
} from '@hairuibo/ipc-contracts';

const E = FACS_KNOWLEDGE_ERROR_CODES;

/** JSON round-trip: drops anything that is not plain JSON and detaches from frozen internals. */
export function jsonClone<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

const toJson = (value: unknown): JsonValue => jsonClone<JsonValue>(value);
const toRecord = (value: unknown): JsonRecordDto | null =>
  value === null || value === undefined ? null : jsonClone<JsonRecordDto>(value);

// ---- DTO mappers ----

export function searchResultDto(result: KnowledgeSearchResult): FacsKnowledgeSearchResultDto {
  return {
    id: result.id,
    domain: result.domain,
    label: result.label,
    matchField: result.matchField,
    score: result.score,
    summary: result.summary,
  };
}

export function safeKnowledgeDto(field: SafeKnowledgeField): FacsSafeKnowledgeFieldDto {
  return {
    knowledgeId: field.knowledgeId,
    code: field.code,
    field: field.field,
    layer: field.layer,
    value: toJson(field.value),
    status: field.status,
    origin: field.origin,
    notFACSOfficial: field.notFACSOfficial,
    confidence: field.confidence,
    flags: [...field.flags],
    attributionRequired: field.attributionRequired,
  };
}

export function anatomyDto(profile: AnatomyProfile): FacsAnatomyDto {
  return {
    auCode: profile.auCode,
    muscles: [...profile.muscles],
    primaryRegion: profile.primaryRegion,
    secondaryRegions: [...profile.secondaryRegions],
    observableSummary: profile.observableSummary,
    lateralityCapability: profile.lateralityCapability,
    canonicalLaterality: null,
    canonicalStatus: 'NOT_READY',
  };
}

export function expressionSummaryDto(summary: ExpressionSummary): FacsExpressionSummaryDto {
  return {
    ref: { scope: summary.ref.scope, id: summary.ref.id },
    name: { ...summary.name },
    tier: summary.tier,
    builtIn: summary.builtIn,
  };
}

export function builtInExpressionDto(view: ExpressionKnowledgeView): FacsBuiltInExpressionDto {
  return {
    ref: { scope: view.ref.scope, id: view.ref.id },
    id: view.id,
    name: { ...view.name },
    tier: view.tier,
    semantic: toRecord(view.semantic),
    facial: toRecord(view.facial),
    performance: toRecord(view.performance),
    coordination: toRecord(view.coordination),
    context: toRecord(view.context),
    auReferences: view.auReferences.map((au) => ({
      auNumber: au.auNumber,
      canonicalStatus: 'NOT_READY' as const,
    })),
    notFACSOfficial: true,
    confidence: view.confidence,
    builtIn: true,
    editable: false,
    provenance: {
      origin: view.provenance.origin,
      sourceIds: [...view.provenance.sourceIds],
      contentVersion: view.provenance.contentVersion,
    },
  };
}

export function performanceProfileDto(profile: PerformanceProfileView): FacsPerformanceProfileDto {
  return {
    profileId: profile.profileId,
    evidence: profile.evidence.map((item) => ({
      profileId: item.profileId,
      bucket: item.bucket,
      field: item.field,
      finding: toJson(item.finding),
      evidenceClass: item.evidenceClass,
      researchStatus: item.researchStatus,
      universal: item.universal,
      provenanceRefs: [...item.provenanceRefs],
    })),
    countsByStatus: jsonClone<Record<string, number>>(profile.countsByStatus),
  };
}

/** Capability description only; license class, notes and source refs stay in Main. */
export function runtimeCapabilityDto(
  provider: RuntimeProviderCapability,
): FacsRuntimeCapabilityDto {
  return {
    providerId: provider.providerId,
    provider: provider.provider,
    component: provider.component,
    model: provider.model,
    presence: toJson(provider.presence),
    intensity: toJson(provider.intensity),
    laterality: toJson(provider.laterality),
    headPose: toJson(provider.headPose),
    gaze: toJson(provider.gaze),
    productionEligible: toJson(provider.productionEligible),
  };
}

export function provenanceSummaryDto(summary: ProvenanceSummary): FacsProvenanceSummaryDto {
  return {
    knowledgeId: summary.knowledgeId,
    sourceIds: [...summary.sourceIds],
    origin: summary.origin,
    graduationStatus: summary.graduationStatus,
    notFACSOfficial: summary.notFACSOfficial,
    confidence: summary.confidence,
  };
}

export function resolvedPerformanceDto(result: ResolvedPerformance): FacsResolvedPerformanceDto {
  return jsonClone<FacsResolvedPerformanceDto>(result);
}

// ---- Error transport ----

const PATH_PATTERNS: readonly RegExp[] = [
  /[A-Za-z]:[\\/][^\s"'`]*/g,
  /\\\\[^\s"'`]+/g,
  /(?:\.{1,2}[\\/])+[^\s"'`]*/g,
  /(?:[\w.-]+[\\/]){2,}[\w.-]*/g,
  /\bat\s+[^\n]*\([^\n]*\)/g,
];
const REDACTED = '[redacted]';
const SENSITIVE_KEYS = /path|file|dir|root|stack|location|source|bundle|sql/i;
const MAX_MESSAGE = 300;

export function scrubText(value: string): string {
  let out = value.split('\n')[0] ?? '';
  for (const pattern of PATH_PATTERNS) out = out.replace(pattern, REDACTED);
  return out.length > MAX_MESSAGE ? `${out.slice(0, MAX_MESSAGE)}…` : out;
}

const KNOWN: Readonly<
  Record<string, { category: FacsKnowledgeErrorCategory; recoverable: boolean }>
> = {
  [E.KNOWLEDGE_ITEM_NOT_FOUND]: { category: 'NOT_FOUND', recoverable: true },
  [E.KNOWLEDGE_INVALID_QUERY]: { category: 'INVALID_INPUT', recoverable: true },
  [E.KNOWLEDGE_DOMAIN_UNAVAILABLE]: { category: 'UNAVAILABLE', recoverable: false },
  [E.KNOWLEDGE_REPOSITORY_NOT_READY]: { category: 'UNAVAILABLE', recoverable: false },
  [E.KNOWLEDGE_BUILTIN_READONLY]: { category: 'FORBIDDEN', recoverable: false },
  [E.KNOWLEDGE_INTERNAL_ERROR]: { category: 'INTERNAL', recoverable: false },
};

function classify(code: string): { category: FacsKnowledgeErrorCategory; recoverable: boolean } {
  const known = KNOWN[code];
  if (known) return known;
  if (code.startsWith('HAIRUIBO_FACSKNOWLEDGE_E_'))
    return { category: 'UNAVAILABLE', recoverable: false }; // pack load / validation failures
  if (code.endsWith('_E_0400')) return { category: 'NOT_FOUND', recoverable: true }; // EXPRESSION_NOT_FOUND
  return { category: 'INTERNAL', recoverable: false };
}

function safeDetails(
  context: Record<string, unknown> | undefined,
): FacsKnowledgeErrorDto['details'] {
  if (!context) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEYS.test(key)) continue;
    if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string') {
      const scrubbed = scrubText(value).slice(0, 64);
      if (scrubbed !== REDACTED && !scrubbed.includes(REDACTED)) out[key] = scrubbed;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Stable, path-free, stack-free error DTO for any thrown value. */
export function toErrorDto(error: unknown): FacsKnowledgeErrorDto {
  if (
    error instanceof HairuiboError &&
    (error.code.startsWith('HAIRUIBO_FACSKNOWLEDGE_E_') ||
      error.code.startsWith('HAIRUIBO_DBENTRY_E_'))
  ) {
    const { category, recoverable } = classify(error.code);
    const details = safeDetails(error.context);
    return {
      code: error.code,
      message: scrubText(error.message),
      category,
      recoverable,
      ...(details ? { details } : {}),
    };
  }
  return {
    code: E.KNOWLEDGE_INTERNAL_ERROR,
    message: 'Unexpected internal error',
    category: 'INTERNAL',
    recoverable: false,
  };
}

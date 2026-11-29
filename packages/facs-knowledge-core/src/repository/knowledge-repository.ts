/**
 * FACSKnowledgeRepository (ARCH-v001 §05, IMPLEMENT-B).
 *
 * Read-only, in-memory, indexed snapshot of ONE committed loader generation.
 * Built only from a LoadedKnowledgePack (never reads disk, never re-validates,
 * never touches research/third-party sources). All returned objects are
 * deep-frozen. A reload produces a new pack → build a new repository and swap
 * the reference; an existing repository never mixes generations.
 *
 * Not a canonical authority: no canonical AU list is exposed here.
 * Not a resolver: no merging, timing, context or adjudication.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import type { KnowledgePackLoader } from '../knowledge-pack-loader';
import type { LoadedKnowledgePack } from '../loader.types';
import { assertAuCodeQuery, assertIdQuery } from './au-code';
import {
  frozen,
  projectAnatomy,
  projectExpressions,
  projectF02,
  projectObservation,
  projectPerformance,
  projectProvenance,
  projectRuntime,
  projectSafeKnowledge,
} from './domain-projections';
import type { ProvenanceTables } from './domain-projections';
import type {
  AnatomyProfile,
  BuiltInExpression,
  BuiltInExpressionSummary,
  F02AuReference,
  F02MappingConflict,
  F02ReferenceEntry,
  KnowledgeDomain,
  KnowledgeGeneration,
  KnowledgeSearchResult,
  ObservationModelDefinition,
  PerformanceProfile,
  ProvenanceFull,
  ProvenanceLevel,
  ProvenanceSummary,
  RuntimeProviderCapability,
  SafeKnowledgeField,
} from './knowledge-repository.types';
import { buildSearchTerms, searchTerms } from './knowledge-search-index';
import type { JsonRecord } from './json-read.utils';

const E = FACS_KNOWLEDGE_ERROR_CODES;

function notFound(what: string, key: string): never {
  throw new HairuiboError(E.KNOWLEDGE_ITEM_NOT_FOUND, `${what} not found`, {
    key: key.slice(0, 64),
  });
}

function unavailable(domain: KnowledgeDomain): never {
  throw new HairuiboError(
    E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    'Knowledge domain unavailable in this generation',
    { domain },
  );
}

function required<TValue>(value: TValue | null, domain: KnowledgeDomain): TValue {
  return value ?? unavailable(domain);
}

/** Group into frozen arrays (Map entries are not covered by Object.freeze). */
function groupBy<TItem>(
  items: readonly TItem[],
  key: (item: TItem) => string,
): Map<string, readonly TItem[]> {
  const map = new Map<string, TItem[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  for (const list of map.values()) Object.freeze(list);
  return map;
}

export class FACSKnowledgeRepository {
  readonly generation: KnowledgeGeneration;
  private readonly safeById: ReadonlyMap<string, SafeKnowledgeField> | null;
  private readonly safeByCode: ReadonlyMap<string, readonly SafeKnowledgeField[]> | null;
  private readonly anatomyByAU: ReadonlyMap<string, AnatomyProfile> | null;
  private readonly observation: ObservationModelDefinition | null;
  private readonly performanceById: ReadonlyMap<string, PerformanceProfile> | null;
  private readonly performanceModel: JsonRecord | null;
  private readonly expressionById: ReadonlyMap<string, BuiltInExpression> | null;
  private readonly expressionList: readonly BuiltInExpressionSummary[] | null;
  private readonly runtimeById: ReadonlyMap<string, RuntimeProviderCapability> | null;
  private readonly f02ByAU: ReadonlyMap<string, readonly F02ReferenceEntry[]> | null;
  private readonly f02Conflicts: readonly F02MappingConflict[] | null;
  private readonly provenance: ProvenanceTables | null;
  private readonly search: ReturnType<typeof buildSearchTerms>;

  constructor(pack: LoadedKnowledgePack) {
    const manifest = pack.manifest;
    this.generation = frozen({
      sourcePackId: manifest.sourcePack.id,
      formatVersion: manifest.formatVersion,
      schemaVersion: manifest.schemaVersion,
      contentVersion: manifest.contentVersion,
      sourcePackSha256: manifest.sourcePack.sourcePackSha256,
    });
    const safe = frozen(projectSafeKnowledge(pack));
    this.safeById = safe ? new Map(safe.map((field) => [field.knowledgeId, field])) : null;
    this.safeByCode = safe ? groupBy(safe, (field) => field.code) : null;
    const anatomy = frozen(projectAnatomy(pack));
    this.anatomyByAU = anatomy
      ? new Map(anatomy.map((profile) => [profile.auCode, profile]))
      : null;
    this.observation = frozen(projectObservation(pack));
    const performance = frozen(projectPerformance(pack));
    this.performanceById = performance
      ? new Map(performance.profiles.map((profile) => [profile.profileId, profile]))
      : null;
    this.performanceModel = performance ? performance.model : null;
    const expressions = frozen(projectExpressions(pack));
    this.expressionById = expressions
      ? new Map(expressions.map((seed) => [seed.expressionId, seed]))
      : null;
    this.expressionList = expressions
      ? frozen(
          expressions.map((seed) => ({
            expressionId: seed.expressionId,
            name: seed.name,
            tier: seed.tier,
          })),
        )
      : null;
    const runtime = frozen(projectRuntime(pack));
    this.runtimeById = runtime
      ? new Map(runtime.map((provider) => [provider.providerId, provider]))
      : null;
    const f02 = frozen(projectF02(pack));
    this.f02ByAU = f02 ? groupBy(f02.entries, (entry) => entry.auCode) : null;
    this.f02Conflicts = f02?.conflicts ?? null;
    this.provenance = projectProvenance(pack);
    this.search = buildSearchTerms(anatomy ?? [], expressions ?? []);
  }

  /** Domains actually loaded in this generation (optional ones may be absent). */
  getAvailableDomains(): readonly KnowledgeDomain[] {
    const all: [KnowledgeDomain, unknown][] = [
      ['facs-safe-knowledge', this.safeById],
      ['anatomy', this.anatomyByAU],
      ['observation', this.observation],
      ['performance', this.performanceById],
      ['expression', this.expressionById],
      ['runtime-reference', this.runtimeById],
      ['f02-reference', this.f02ByAU],
      ['provenance', this.provenance],
    ];
    return Object.freeze(all.filter(([, value]) => value !== null).map(([domain]) => domain));
  }

  isDomainAvailable(domain: KnowledgeDomain): boolean {
    return this.getAvailableDomains().includes(domain);
  }

  getKnowledgeById(knowledgeId: string): SafeKnowledgeField {
    assertIdQuery(knowledgeId, 'knowledge id');
    return (
      required(this.safeById, 'facs-safe-knowledge').get(knowledgeId) ??
      notFound('Knowledge field', knowledgeId)
    );
  }

  getFacialKnowledgeByAU(code: string): readonly SafeKnowledgeField[] {
    assertAuCodeQuery(code);
    return (
      required(this.safeByCode, 'facs-safe-knowledge').get(code) ??
      notFound('Facial knowledge', code)
    );
  }

  getAnatomyByAU(code: string): AnatomyProfile {
    assertAuCodeQuery(code);
    return required(this.anatomyByAU, 'anatomy').get(code) ?? notFound('Anatomy profile', code);
  }

  getObservationModel(): ObservationModelDefinition {
    return required(this.observation, 'observation');
  }

  getExpressionById(expressionId: string): BuiltInExpression {
    assertIdQuery(expressionId, 'expression id');
    return (
      required(this.expressionById, 'expression').get(expressionId) ??
      notFound('Built-in expression', expressionId)
    );
  }

  listBuiltInExpressions(): readonly BuiltInExpressionSummary[] {
    return required(this.expressionList, 'expression');
  }

  /** Profile id = AU code (as keyed in the pack). */
  getPerformanceProfileById(profileId: string): PerformanceProfile {
    assertIdQuery(profileId, 'performance profile id');
    return (
      required(this.performanceById, 'performance').get(profileId) ??
      notFound('Performance profile', profileId)
    );
  }

  /** Ids of all built-in performance profiles, in pack order (IMPLEMENT-C, additive). */
  listPerformanceProfileIds(): readonly string[] {
    return Object.freeze([...required(this.performanceById, 'performance').keys()]);
  }

  /** Built-in Hairuibo performance model (HAIRUIBO_PROPOSED; definition only). */
  getPerformanceModel(): JsonRecord {
    return required(this.performanceModel, 'performance');
  }

  getRuntimeProvider(providerId: string): RuntimeProviderCapability {
    assertIdQuery(providerId, 'runtime provider id');
    return (
      required(this.runtimeById, 'runtime-reference').get(providerId) ??
      notFound('Runtime provider', providerId)
    );
  }

  listRuntimeProviders(): readonly RuntimeProviderCapability[] {
    return Object.freeze([...required(this.runtimeById, 'runtime-reference').values()]);
  }

  /** Reference mapping + unresolved conflicts for one code. Never adjudicates. */
  getF02ReferenceByAU(code: string): F02AuReference {
    assertIdQuery(code, 'F02 code');
    const entries = required(this.f02ByAU, 'f02-reference').get(code) ?? [];
    const conflicts = required(this.f02Conflicts, 'f02-reference').filter((conflict) =>
      conflict.codes.includes(code),
    );
    if (entries.length === 0 && conflicts.length === 0) notFound('F02 reference', code);
    return frozen({ auCode: code, entries: [...entries], conflicts });
  }

  listF02Conflicts(): readonly F02MappingConflict[] {
    return required(this.f02Conflicts, 'f02-reference');
  }

  getProvenanceByKnowledgeId(
    knowledgeId: string,
    level: ProvenanceLevel = 'summary',
  ): ProvenanceSummary | ProvenanceFull {
    const field = this.getKnowledgeById(knowledgeId);
    const tables = required(this.provenance, 'provenance');
    const summary: ProvenanceSummary = {
      knowledgeId: field.knowledgeId,
      sourceIds: field.provenanceRefs,
      origin: field.origin,
      graduationStatus: field.status,
      notFACSOfficial: field.notFACSOfficial,
      confidence: field.confidence,
    };
    if (level === 'summary') return frozen(summary);
    const pick = (table: Map<string, JsonRecord>): JsonRecord[] =>
      field.provenanceRefs
        .map((id) => table.get(id))
        .filter((record): record is JsonRecord => record !== undefined);
    return frozen({
      ...summary,
      attributionRequired: field.attributionRequired,
      licenseRefs: field.licenseRefs,
      sources: pick(tables.sources),
      licenses: pick(tables.licenses),
    });
  }

  searchKnowledge(query: string, limit?: number): readonly KnowledgeSearchResult[] {
    return frozen(searchTerms(this.search, query, limit));
  }
}

/** Build a repository snapshot from one committed loader generation. */
export function createRepositoryFromLoadedPack(pack: LoadedKnowledgePack): FACSKnowledgeRepository {
  return new FACSKnowledgeRepository(pack);
}

/** Convenience: snapshot the loader's current committed generation. */
export function createRepositoryFromLoader(loader: KnowledgePackLoader): FACSKnowledgeRepository {
  const pack = loader.getLoadedPack();
  if (!pack) {
    throw new HairuiboError(
      E.KNOWLEDGE_REPOSITORY_NOT_READY,
      'No validated knowledge pack is committed',
    );
  }
  return new FACSKnowledgeRepository(pack);
}

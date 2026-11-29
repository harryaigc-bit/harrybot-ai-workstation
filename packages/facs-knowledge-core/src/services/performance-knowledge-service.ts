/**
 * PerformanceKnowledgeService (IMPLEMENT-C) — "how to perform" knowledge.
 *
 * Read-only access to built-in performance knowledge from the repository.
 * Source classes are preserved on every item (FACT / DERIVED /
 * DATASET_SPECIFIC / HAIRUIBO_PROPOSED / CONTEXT_DEPENDENT_CONFLICT); nothing
 * is flattened into "Hairuibo rules". It does not choose rules, generate a
 * performance, or read any other business data (IMPLEMENT-D territory).
 */

import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import { deepFreeze } from '../bundle.utils';
import type { FACSKnowledgeRepository } from '../repository/knowledge-repository';
import type { PerformanceEvidence } from '../repository/knowledge-repository.types';

/** The existing user Expression phase order (shared-types ExpressionPhaseType). */
export const EXPRESSION_PHASE_ORDER: readonly ExpressionPhaseType[] = [
  'ONSET',
  'PEAK',
  'HOLD',
  'RECOVERY',
];

export type PerformanceResearchStatus =
  | 'FACT'
  | 'DERIVED'
  | 'DATASET_SPECIFIC'
  | 'HAIRUIBO_PROPOSED'
  | 'CONTEXT_DEPENDENT_CONFLICT'
  | 'UNCLASSIFIED';

const STATUS_BY_CLASS: Readonly<Record<string, PerformanceResearchStatus>> = {
  FACT: 'FACT',
  DERIVED: 'DERIVED',
  DATASET_SPECIFIC: 'DATASET_SPECIFIC',
  HAIRUIBO_PROPOSED: 'HAIRUIBO_PROPOSED',
  CONTEXT_DEPENDENT: 'CONTEXT_DEPENDENT_CONFLICT',
};

export interface PerformanceEvidenceView {
  readonly profileId: string;
  readonly bucket: 'facts' | 'datasetSpecific' | 'contextDependentEvidence';
  readonly field: string;
  readonly finding: unknown;
  /** Class exactly as stored in the pack. */
  readonly evidenceClass: string;
  readonly researchStatus: PerformanceResearchStatus;
  readonly universal: boolean | null;
  readonly provenanceRefs: readonly string[];
}

export interface PerformanceProfileView {
  readonly profileId: string;
  readonly evidence: readonly PerformanceEvidenceView[];
  readonly countsByStatus: Readonly<Partial<Record<PerformanceResearchStatus, number>>>;
}

export interface TemporalModelView {
  readonly phases: readonly ExpressionPhaseType[];
  readonly origin: string;
  readonly notFACSOfficial: boolean;
  /** True when the pack phases equal the existing ExpressionPhaseType order. */
  readonly compatibleWithExpressionPhases: boolean;
  readonly rules: readonly unknown[];
  readonly typicalDuration: unknown;
  readonly evidenceClasses: unknown;
}

export interface PerformanceEvidenceQuery {
  readonly profileId?: string;
  readonly researchStatus?: PerformanceResearchStatus;
}

function view(
  profileId: string,
  bucket: PerformanceEvidenceView['bucket'],
  item: PerformanceEvidence,
): PerformanceEvidenceView {
  return {
    profileId,
    bucket,
    field: item.field,
    finding: item.finding,
    evidenceClass: item.evidenceClass,
    researchStatus: STATUS_BY_CLASS[item.evidenceClass] ?? 'UNCLASSIFIED',
    universal: item.universal,
    provenanceRefs: item.provenanceRefs,
  };
}

export class PerformanceKnowledgeService {
  constructor(private readonly repository: FACSKnowledgeRepository) {}

  getPerformanceProfile(profileId: string): PerformanceProfileView {
    const profile = this.repository.getPerformanceProfileById(profileId);
    const evidence = [
      ...profile.facts.map((item) => view(profileId, 'facts', item)),
      ...profile.datasetSpecific.map((item) => view(profileId, 'datasetSpecific', item)),
      ...profile.contextDependentEvidence.map((item) =>
        view(profileId, 'contextDependentEvidence', item),
      ),
    ];
    const countsByStatus: Partial<Record<PerformanceResearchStatus, number>> = {};
    for (const item of evidence)
      countsByStatus[item.researchStatus] = (countsByStatus[item.researchStatus] ?? 0) + 1;
    return deepFreeze({ profileId, evidence, countsByStatus });
  }

  listPerformanceProfiles(): readonly string[] {
    return this.repository.listPerformanceProfileIds();
  }

  getTemporalModel(): TemporalModelView {
    const model = this.repository.getPerformanceModel();
    const rawPhases = Array.isArray(model['phases']) ? (model['phases'] as unknown[]) : [];
    const compatible =
      rawPhases.length === EXPRESSION_PHASE_ORDER.length &&
      rawPhases.every((phase, index) => phase === EXPRESSION_PHASE_ORDER[index]);
    return deepFreeze({
      phases: compatible ? [...EXPRESSION_PHASE_ORDER] : [],
      origin: typeof model['origin'] === 'string' ? model['origin'] : 'UNKNOWN',
      notFACSOfficial: model['notFACSOfficial'] === true,
      compatibleWithExpressionPhases: compatible,
      rules: Array.isArray(model['rules']) ? [...(model['rules'] as unknown[])] : [],
      typicalDuration: model['typicalDuration'] ?? null,
      evidenceClasses: model['evidenceClasses'] ?? null,
    });
  }

  getPerformanceEvidence(query: PerformanceEvidenceQuery = {}): readonly PerformanceEvidenceView[] {
    const ids = query.profileId !== undefined ? [query.profileId] : this.listPerformanceProfiles();
    const items = ids
      .flatMap((id) => this.getPerformanceProfile(id).evidence)
      .filter(
        (item) =>
          query.researchStatus === undefined || item.researchStatus === query.researchStatus,
      );
    return deepFreeze(items);
  }
}

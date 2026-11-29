/**
 * Test-only helpers for IMPLEMENT-C services: an in-memory UserExpressionSource
 * (typed with shared-types) and a repository whose performance knowledge
 * covers every evidence class. Earlier test helpers are reused, not changed.
 */

import type {
  Expression,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseType,
} from '@hairuibo/shared-types';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createMemoryPackSource } from '../pack-file-source';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import type { FACSKnowledgeRepository } from '../repository/knowledge-repository';
import type { UserExpressionSource } from '../services/expression-knowledge.types';
import { asRecord, createFixtureBundle } from './fixture-bundle';

const NOW = '2026-09-30T00:00:00.000Z';

export function userRow(id: string, name: string, isBuiltIn = 0): Expression {
  return {
    id,
    name,
    description: null,
    category: null,
    facsCompositionJson: null,
    contentJson: null,
    isBuiltIn,
    sortOrder: 0,
    metadata: null,
    createdAt: NOW,
    updatedAt: NOW,
    entryId: null,
    mode: 'DYNAMIC',
    extensionSetId: null,
    facialRegion: 'lower',
    gazeDirection: 'AVERTED',
    gazeIntensity: 0.4,
    gazeNotes: null,
    blinkMode: 'INCREASED',
    blinkRate: null,
    blinkNotes: null,
    lipsState: 'SMILING',
    lipsIntensity: 0.5,
    lipsNotes: null,
    jawState: null,
    jawIntensity: null,
    jawNotes: null,
    emotionContext: 'hiding sadness',
    narrativeContext: null,
    performanceDescription: 'small forced smile',
    promptDescription: null,
  };
}

export function userAu(expressionId: string, auNumber: string, intensity: number): ExpressionAU {
  return {
    id: `${expressionId}-${auNumber}`,
    expressionId,
    auNumber,
    intensity,
    lateralityOverride: 'left',
    weight: null,
    notes: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function userPhase(
  expressionId: string,
  phaseType: ExpressionPhaseType,
  orderIndex: number,
): ExpressionPhase {
  return {
    id: `${expressionId}-${phaseType}`,
    expressionId,
    phaseType,
    orderIndex,
    duration: 0.3,
    gazeDirectionOverride: null,
    gazeIntensityOverride: null,
    blinkModeOverride: null,
    blinkRateOverride: null,
    lipsStateOverride: null,
    lipsIntensityOverride: null,
    jawStateOverride: null,
    jawIntensityOverride: null,
    performanceNote: `${phaseType} note`,
    metadata: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

/** In-memory stand-in with the same read surface as ExpressionService. */
export class MemoryUserExpressionSource implements UserExpressionSource {
  readonly rows = new Map<string, Expression>();
  readonly aus = new Map<string, ExpressionAU[]>();
  readonly phases = new Map<string, ExpressionPhase[]>();

  add(row: Expression, aus: ExpressionAU[] = [], phases: ExpressionPhase[] = []): this {
    this.rows.set(row.id, row);
    this.aus.set(row.id, aus);
    this.phases.set(row.id, phases);
    return this;
  }
  getById(id: string): Expression | null {
    return this.rows.get(id) ?? null;
  }
  list(): Expression[] {
    return [...this.rows.values()];
  }
  getAUComposition(expressionId: string): ExpressionAU[] {
    return this.aus.get(expressionId) ?? [];
  }
  getPhases(expressionId: string): ExpressionPhase[] {
    return this.phases.get(expressionId) ?? [];
  }
}

/** Repository whose performance profiles cover all evidence classes. */
export function performanceClassesRepository(): FACSKnowledgeRepository {
  const bundle = createFixtureBundle({
    mutate: (docs) => {
      docs['performance/performance-profiles.json'] = {
        packVersion: 'PACK-FIXTURE',
        profiles: {
          AU12: {
            facts: [
              { field: 'temporal.onset', finding: 'f', class: 'FACT', provenanceRefs: ['S36'] },
            ],
            datasetSpecific: [
              {
                field: 'temporal.duration',
                finding: 'd',
                class: 'DATASET_SPECIFIC',
                universal: false,
                provenanceRefs: ['S38'],
              },
            ],
            contextDependentEvidence: [
              {
                field: 'asymmetry',
                finding: 'c',
                class: 'CONTEXT_DEPENDENT',
                universal: false,
                provenanceRefs: ['S39'],
              },
            ],
          },
          AU6: {
            facts: [
              { field: 'derived', finding: 'x', class: 'DERIVED', provenanceRefs: ['S38'] },
              { field: 'proposal', finding: 'y', class: 'HAIRUIBO_PROPOSED', provenanceRefs: [] },
            ],
          },
        },
      };
      docs['performance/performance-model.json'] = {
        packVersion: 'PACK-FIXTURE',
        phases: ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'],
        origin: 'HAIRUIBO_PROPOSED',
        notFACSOfficial: true,
        rules: [
          {
            id: 'HO-02',
            origin: 'HAIRUIBO_PROPOSED',
            notFACSOfficial: true,
            basedOnSources: ['S36'],
          },
        ],
        typicalDuration: 'unknown / dataset-specific',
      };
    },
  });
  const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
  const result = loader.load(createMemoryPackSource(asRecord(bundle.files)));
  if (!result.ok) throw new Error(`fixture failed: ${result.error.code}`);
  return createRepositoryFromLoader(loader);
}

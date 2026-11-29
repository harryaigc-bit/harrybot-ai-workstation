import { describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E, HairuiboError } from '@hairuibo/error-codes';
import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import {
  EXPRESSION_PHASE_ORDER,
  PerformanceKnowledgeService,
} from '../services/performance-knowledge-service';
import { performanceClassesRepository } from '../test-helpers/services-fixture';

const service = new PerformanceKnowledgeService(performanceClassesRepository());

describe('PerformanceKnowledgeService', () => {
  it('lists and reads built-in profiles', () => {
    expect(service.listPerformanceProfiles()).toEqual(['AU12', 'AU6']);
    expect(service.getPerformanceProfile('AU12').countsByStatus).toEqual({
      FACT: 1,
      DATASET_SPECIFIC: 1,
      CONTEXT_DEPENDENT_CONFLICT: 1,
    });
  });

  it('keeps every source class (not flattened into Hairuibo rules)', () => {
    const statuses = service
      .getPerformanceEvidence()
      .map((item) => `${item.evidenceClass}->${item.researchStatus}`);
    expect(statuses).toEqual([
      'FACT->FACT',
      'DATASET_SPECIFIC->DATASET_SPECIFIC',
      'CONTEXT_DEPENDENT->CONTEXT_DEPENDENT_CONFLICT',
      'DERIVED->DERIVED',
      'HAIRUIBO_PROPOSED->HAIRUIBO_PROPOSED',
    ]);
    expect(service.getPerformanceEvidence({ researchStatus: 'DATASET_SPECIFIC' })[0]).toMatchObject(
      {
        universal: false,
        provenanceRefs: ['S38'],
      },
    );
  });

  it('temporal model is HAIRUIBO_PROPOSED, not FACS, and matches ExpressionPhaseType', () => {
    const model = service.getTemporalModel();
    expect(model).toMatchObject({
      origin: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
      compatibleWithExpressionPhases: true,
    });
    const phases: readonly ExpressionPhaseType[] = model.phases;
    expect(phases).toEqual(EXPRESSION_PHASE_ORDER);
    expect(model.rules).toHaveLength(1);
  });

  it('results are immutable and missing profiles raise ITEM_NOT_FOUND', () => {
    const profile = service.getPerformanceProfile('AU12');
    expect(() => (profile.evidence as unknown[]).push({})).toThrow(TypeError);
    expect(service.getPerformanceProfile('AU12').evidence).toHaveLength(3);
    let code: string | undefined;
    try {
      service.getPerformanceProfile('AU99');
    } catch (error) {
      code = error instanceof HairuiboError ? error.code : undefined;
    }
    expect(code).toBe(E.KNOWLEDGE_ITEM_NOT_FOUND);
  });
});

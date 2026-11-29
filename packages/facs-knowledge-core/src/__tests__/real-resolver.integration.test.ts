/**
 * Real bundle: sealed PACK-v001 → runtime bundle → Loader → Repository →
 * ExpressionKnowledgeService + PerformanceKnowledgeService →
 * FacialPerformanceResolver.
 * Runs against the shipped bundle (real-bundle-dir.ts) or HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR;
 * skipped only if there is none (no hard-coded path).
 */

import { describe, expect, it } from 'vitest';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import { PerformanceKnowledgeService } from '../services/performance-knowledge-service';
import { FacialPerformanceResolver } from '../services/facial-performance-resolver';
import { realBundleDir } from './real-bundle-dir';

const bundleDir = realBundleDir();

describe.skipIf(!bundleDir)('real PACK-v001 facial performance resolution', () => {
  const setup = (): {
    expressions: ExpressionKnowledgeService;
    resolver: FacialPerformanceResolver;
  } => {
    const loader = new KnowledgePackLoader();
    expect(loader.load(createDirectoryPackSource(bundleDir ?? '')).ok).toBe(true);
    const repository = createRepositoryFromLoader(loader);
    const expressions = new ExpressionKnowledgeService({ repository });
    return {
      expressions,
      resolver: new FacialPerformanceResolver({
        expressions,
        performance: new PerformanceKnowledgeService(repository),
      }),
    };
  };

  it('resolves one seed of each tier with classification, AUs, timing and provenance', () => {
    const { resolver } = setup();

    const b01 = resolver.resolve({ expression: { scope: 'SYSTEM', id: 'EXP-B01' } });
    expect(b01.expression.classification).toBe('EVIDENCE_BACKED_BUILTIN');
    expect(b01.auComposition.map((au) => au.descriptor)).toEqual(['AU1', 'AU2']);
    expect(b01.optionalAUs.map((au) => au.descriptor)).toEqual(['AU5', 'AU26']);
    expect(b01.optionalAUs.every((au) => !au.active)).toBe(true);
    expect(b01.timing.temporalProfile).toMatchObject({
      origin: 'EXPRESSION',
      fieldOrigin: 'sourceBacked',
      provenanceRefs: ['S37'],
    });
    expect(['onset', 'peak', 'hold', 'recovery'].some((key) => key in b01.timing)).toBe(false);
    expect(b01.provenanceSummary.performanceProfileIds).toEqual(['AU1', 'AU2']);
    // real pack evidence is FACT / DATASET_SPECIFIC / CONTEXT_DEPENDENT only → nothing applied
    expect(b01.performanceEvidence.length).toBeGreaterThan(0);
    expect(b01.performanceEvidence.every((item) => !item.applied)).toBe(true);
    expect(b01.hairuiboRuleCandidates.map((rule) => rule.id)).toEqual([
      'HO-01',
      'HO-02',
      'HO-03',
      'HO-04',
      'HO-05',
      'HO-06',
      'HO-07',
    ]);
    expect(new Set(b01.hairuiboRuleCandidates.map((rule) => rule.applied))).toEqual(
      new Set([false]),
    );

    const c01 = resolver.resolve({ expression: { scope: 'SYSTEM', id: 'EXP-C01' } });
    expect(c01.expression.classification).toBe('EVIDENCE_PLUS_HAIRUIBO_INFERENCE');
    expect(c01.auComposition.map((au) => au.descriptor)).toEqual(['AU12']);
    expect(c01.optionalAUs.map((au) => au.descriptor)).toEqual([
      'AU6 reduced or absent',
      'AU1+AU4 leakage (brief)',
    ]);
    expect(c01.suppressingAUs.map((au) => au.descriptor)).toEqual(['AU6 (suppressed/weak)']);
    expect(c01.gaze).toMatchObject({ value: 'gaze avoidance', fieldOrigin: 'hairuiboProposed' });
    expect(c01.provenanceSummary.hairuiboProposedFields).toContain('gaze');
    expect(c01.provenanceSummary.researchBackedFields).toContain('blink');

    const c06 = resolver.resolve({ expression: { scope: 'SYSTEM', id: 'EXP-C06' } });
    expect(c06.expression.classification).toBe('HAIRUIBO_CREATIVE_PRESET');
    expect(c06.auComposition.map((au) => au.descriptor)).toEqual(['AU25']);
    expect(c06.optionalAUs.map((au) => au.descriptor)).toEqual(['AU24']);
    expect(c06.jaw?.value).toBe('small jaw drop then close');
    expect('blink' in c06).toBe(false);

    for (const result of [b01, c01, c06]) {
      expect(result.notFACSOfficial).toBe(true);
      expect(result.expression.notFACSOfficial).toBe(true);
      expect(result.canonicalStatus).toBe('NOT_READY');
      expect(result.provenanceSummary.contentVersion).toBe('1.0.0');
      expect(Object.isFrozen(result)).toBe(true);
    }
  });

  it('every one of the 20 seeds resolves deterministically', () => {
    const { expressions, resolver } = setup();
    const seeds = expressions.listBuiltInExpressions();
    expect(seeds).toHaveLength(20);
    for (const seed of seeds) {
      const first = JSON.stringify(resolver.resolve({ expression: seed.ref }));
      expect(JSON.stringify(resolver.resolve({ expression: seed.ref }))).toBe(first);
    }
  });
});

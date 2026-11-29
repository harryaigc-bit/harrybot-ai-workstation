/**
 * Real bundle: sealed PACK-v001 → runtime bundle → Loader → Repository →
 * ExpressionKnowledgeService + PerformanceKnowledgeService.
 * Runs against the shipped bundle (real-bundle-dir.ts) or HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR;
 * skipped only if there is none (no hard-coded path).
 */

import { describe, expect, it } from 'vitest';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import {
  EXPRESSION_PHASE_ORDER,
  PerformanceKnowledgeService,
} from '../services/performance-knowledge-service';
import { realBundleDir } from './real-bundle-dir';

const bundleDir = realBundleDir();

describe.skipIf(!bundleDir)('real PACK-v001 expression & performance services', () => {
  it('exposes the 20 seeds (6/6/8) and the Hairuibo temporal model with provenance', () => {
    const loader = new KnowledgePackLoader();
    expect(loader.load(createDirectoryPackSource(bundleDir ?? '')).ok).toBe(true);
    const repository = createRepositoryFromLoader(loader);
    const expressions = new ExpressionKnowledgeService({ repository });
    const performance = new PerformanceKnowledgeService(repository);

    const seeds = expressions.listBuiltInExpressions();
    expect(seeds).toHaveLength(20);
    const tiers: Record<string, number> = {};
    for (const seed of seeds) tiers[seed.tier ?? 'null'] = (tiers[seed.tier ?? 'null'] ?? 0) + 1;
    expect(tiers).toEqual({
      EVIDENCE_BACKED_BUILTIN: 6,
      EVIDENCE_PLUS_HAIRUIBO_INFERENCE: 6,
      HAIRUIBO_CREATIVE_PRESET: 8,
    });
    for (const seed of seeds) {
      const view = expressions.getExpression(seed.ref);
      expect(view).toMatchObject({ builtIn: true, editable: false, notFACSOfficial: true });
      expect(view.provenance.contentVersion).toBe('1.0.0');
      for (const au of view.auReferences)
        expect(au).toMatchObject({ canonicalStatus: 'NOT_READY' });
    }

    const model = performance.getTemporalModel();
    expect(model).toMatchObject({
      origin: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
      compatibleWithExpressionPhases: true,
    });
    expect(model.phases).toEqual(EXPRESSION_PHASE_ORDER);

    const evidence = performance.getPerformanceEvidence();
    expect(evidence).toHaveLength(53);
    const byStatus: Record<string, number> = {};
    for (const item of evidence)
      byStatus[item.researchStatus] = (byStatus[item.researchStatus] ?? 0) + 1;
    expect(byStatus).toEqual({ FACT: 30, DATASET_SPECIFIC: 21, CONTEXT_DEPENDENT_CONFLICT: 2 });
    expect(evidence.every((item) => item.provenanceRefs.length > 0)).toBe(true);

    const links = expressions.getPerformanceLinks({ scope: 'SYSTEM', id: 'EXP-C15' });
    expect(links.auLinks.map((link) => link.auNumber)).toEqual([
      'AU10',
      'AU4',
      'AU43',
      'AU6',
      'AU7',
      'AU9',
    ]);
  });
});

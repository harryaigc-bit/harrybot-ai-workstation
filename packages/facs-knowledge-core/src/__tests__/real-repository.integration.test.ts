/**
 * Real bundle: sealed PACK-v001 → Runtime Integration Bundle → Loader → Repository.
 * Runs against the bundle the desktop app ships (real-bundle-dir.ts) or the one
 * HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR points to; skipped only if there is none (no
 * absolute path is hard-coded). Also records rough timings.
 */

import { describe, expect, it } from 'vitest';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { realBundleDir } from './real-bundle-dir';

const bundleDir = realBundleDir();

describe.skipIf(!bundleDir)('real PACK-v001 repository', () => {
  it('exposes the sealed knowledge through the repository', () => {
    const loader = new KnowledgePackLoader();
    expect(loader.load(createDirectoryPackSource(bundleDir ?? '')).ok).toBe(true);

    const t0 = performance.now();
    const repository = createRepositoryFromLoader(loader);
    const buildMs = performance.now() - t0;

    expect(repository.generation).toMatchObject({
      sourcePackId: 'PACK-v001',
      contentVersion: '1.0.0',
    });
    expect(repository.listBuiltInExpressions()).toHaveLength(20);

    const raw = loader.getLoadedPack()?.modules['f02-reference']?.[
      'f02-reference/f02-mapping-reference.json'
    ] as { entries: { auCode: string }[] } | undefined;
    const codes = [...new Set((raw?.entries ?? []).map((entry) => entry.auCode))];
    const total = codes.reduce(
      (sum, code) => sum + repository.getF02ReferenceByAU(code).entries.length,
      0,
    );
    expect(total).toBe(raw?.entries.length);
    expect(total).toBe(40);

    const conflicts = repository.listF02Conflicts();
    expect(conflicts).toHaveLength(9);
    for (const conflict of conflicts) {
      expect(conflict).toMatchObject({ adjudicated: false, state: 'UNRESOLVED' });
    }
    const rawConflicts = loader.getLoadedPack()?.modules['f02-reference']?.[
      'f02-reference/f02-conflicts.json'
    ] as { conflicts: { adjudicated: unknown }[] } | undefined;
    expect(rawConflicts?.conflicts.map((conflict) => conflict.adjudicated)).toEqual(
      Array(9).fill(false),
    );

    const providers = repository.listRuntimeProviders();
    expect(providers).toHaveLength(6);
    const openface = providers.find((provider) => provider.provider.startsWith('OpenFace'));
    expect(openface?.productionEligible).toBe(false);

    const t1 = performance.now();
    const au12 = repository.getAnatomyByAU('AU12');
    const knowledge = repository.getFacialKnowledgeByAU('AU12');
    const lookupMs = performance.now() - t1;
    expect(au12.muscles.length).toBeGreaterThan(0);
    const provenance = repository.getProvenanceByKnowledgeId(
      knowledge[0]?.knowledgeId ?? '',
      'full',
    );
    expect(provenance.sourceIds.length).toBeGreaterThan(0);
    expect('sources' in provenance && provenance.sources.length).toBeGreaterThan(0);

    const t2 = performance.now();
    const hits = repository.searchKnowledge('笑');
    const searchMs = performance.now() - t2;
    expect(hits.length).toBeGreaterThan(0);

    console.warn(
      `[IMPLEMENT-B timings] build=${buildMs.toFixed(2)}ms lookup=${lookupMs.toFixed(3)}ms search=${searchMs.toFixed(3)}ms`,
    );
    expect(buildMs).toBeLessThan(1000);
  });
});

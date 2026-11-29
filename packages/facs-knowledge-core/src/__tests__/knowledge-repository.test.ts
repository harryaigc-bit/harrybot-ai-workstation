import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E, HairuiboError } from '@hairuibo/error-codes';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import {
  createRepositoryFromLoadedPack,
  createRepositoryFromLoader,
} from '../repository/knowledge-repository';
import type { FACSKnowledgeRepository } from '../repository/knowledge-repository';
import { loadedFixtureLoader } from '../test-helpers/repository-fixture';

function repo(options = {}): FACSKnowledgeRepository {
  return createRepositoryFromLoader(loadedFixtureLoader(options));
}

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return error instanceof HairuiboError ? error.code : 'NOT_HAIRUIBO_ERROR';
  }
}

describe('FACSKnowledgeRepository — queries', () => {
  it('is created from a committed loader generation', () => {
    const repository = repo();
    expect(repository.generation).toMatchObject({
      sourcePackId: 'PACK-FIXTURE',
      contentVersion: '1.0.0',
      formatVersion: 1,
    });
    expect(repository.getAvailableDomains()).toHaveLength(8);
    expect(codeOf(() => createRepositoryFromLoader(new KnowledgePackLoader()))).toBe(
      E.KNOWLEDGE_REPOSITORY_NOT_READY,
    );
  });

  it('knowledge by id / not found / invalid query', () => {
    const repository = repo();
    expect(repository.getKnowledgeById('K0010')).toMatchObject({
      code: 'AU12',
      field: 'muscles',
      status: 'DERIVED_FACT_ONLY',
    });
    expect(codeOf(() => repository.getKnowledgeById('K9999'))).toBe(E.KNOWLEDGE_ITEM_NOT_FOUND);
    expect(codeOf(() => repository.getKnowledgeById(''))).toBe(E.KNOWLEDGE_INVALID_QUERY);
  });

  it('AU lookup follows the repo AU<n> convention (no silent normalization)', () => {
    const repository = repo();
    expect(repository.getFacialKnowledgeByAU('AU12').map((item) => item.knowledgeId)).toEqual([
      'K0010',
      'K0011',
    ]);
    for (const bad of ['AU01', 'au12', ' AU12', 'AU', '12']) {
      expect(codeOf(() => repository.getFacialKnowledgeByAU(bad))).toBe(E.KNOWLEDGE_INVALID_QUERY);
    }
    expect(codeOf(() => repository.getFacialKnowledgeByAU('AU99'))).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
  });

  it('anatomy / observation / performance lookups', () => {
    const repository = repo();
    expect(repository.getAnatomyByAU('AU12')).toMatchObject({
      muscles: ['Zygomaticus major'],
      primaryRegion: 'lower',
      canonicalLaterality: null,
    });
    expect(repository.getObservationModel().supportedFields).toEqual(['auCode', 'presence']);
    const profile = repository.getPerformanceProfileById('AU12');
    expect(profile.facts[0]?.evidenceClass).toBe('FACT');
    expect(profile.datasetSpecific[0]).toMatchObject({
      evidenceClass: 'DATASET_SPECIFIC',
      universal: false,
    });
    expect(repository.getPerformanceModel()['origin']).toBe('HAIRUIBO_PROPOSED');
    expect(codeOf(() => repository.getPerformanceProfileById('AU99'))).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
  });

  it('built-in expressions only (no user layer, no merging)', () => {
    const repository = repo();
    expect(repository.listBuiltInExpressions().map((item) => item.expressionId)).toEqual([
      'EXP-B03',
      'EXP-C01',
      'EXP-C12',
    ]);
    expect(repository.getExpressionById('EXP-C01')).toMatchObject({
      name: { zh: '强颜欢笑' },
      notFACSOfficial: true,
    });
    expect(codeOf(() => repository.getExpressionById('00000000-0000-0000-0000-000000000000'))).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
  });

  it('runtime providers: capability only, productionEligible preserved, nothing executable', () => {
    const repository = repo();
    const ids = repository.listRuntimeProviders().map((provider) => provider.providerId);
    expect(ids).toEqual([
      'openface-baltrusaitis:software:openface-2-x-au-models',
      'py-feat-cosanlab:core-code:none',
    ]);
    const openface = repository.getRuntimeProvider(ids[0] ?? '');
    expect(openface.productionEligible).toBe(false);
    expect(Object.values(openface).some((value) => typeof value === 'function')).toBe(false);
  });

  it('F02 reference: mapping + unresolved conflicts, never adjudicated', () => {
    const repository = repo();
    const au26 = repository.getF02ReferenceByAU('AU26');
    expect(au26.entries[0]).toMatchObject({ pyFeatTargets: ['jawOpen'], productionReady: false });
    expect(au26.conflicts.map((conflict) => conflict.mappingConflictId)).toEqual(['C-M01']);
    expect(repository.getF02ReferenceByAU('AD34').conflicts[0]?.state).toBe('UNRESOLVED');
    expect(repository.listF02Conflicts().map((conflict) => conflict.adjudicated)).toEqual([
      false,
      false,
    ]);
    expect(codeOf(() => repository.getF02ReferenceByAU('AU99'))).toBe(E.KNOWLEDGE_ITEM_NOT_FOUND);
  });

  it('provenance: summary and full projections keep traceability fields', () => {
    const repository = repo();
    expect(repository.getProvenanceByKnowledgeId('K0010')).toEqual({
      knowledgeId: 'K0010',
      sourceIds: ['S01', 'S03'],
      origin: 'DERIVED_FROM_PUBLIC_SOURCES',
      graduationStatus: 'DERIVED_FACT_ONLY',
      notFACSOfficial: true,
      confidence: 'MEDIUM',
    });
    const full = repository.getProvenanceByKnowledgeId('K0010', 'full');
    expect('sources' in full && full.sources.map((source) => source['sourceId'])).toEqual([
      'S01',
      'S03',
    ]);
    expect('licenses' in full && full.licenses.length).toBe(1);
  });
});

describe('FACSKnowledgeRepository — DEGRADED domains', () => {
  it('missing optional domain → DOMAIN_UNAVAILABLE, not an empty result', () => {
    const repository = repo({ omitModules: ['f02-reference', 'runtime-reference'] });
    expect(repository.isDomainAvailable('f02-reference')).toBe(false);
    expect(codeOf(() => repository.getF02ReferenceByAU('AU26'))).toBe(
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    );
    expect(codeOf(() => repository.listF02Conflicts())).toBe(E.KNOWLEDGE_DOMAIN_UNAVAILABLE);
    expect(codeOf(() => repository.listRuntimeProviders())).toBe(E.KNOWLEDGE_DOMAIN_UNAVAILABLE);
    expect(repository.getExpressionById('EXP-B03').expressionId).toBe('EXP-B03');
  });
});

describe('FACSKnowledgeRepository — immutability and snapshots', () => {
  it('callers cannot mutate returned objects or pollute later queries', () => {
    const repository = repo();
    const fields = repository.getFacialKnowledgeByAU('AU12');
    expect(() => (fields as unknown[]).push({})).toThrow(TypeError);
    const anatomy = repository.getAnatomyByAU('AU12');
    expect(() => (anatomy.muscles as string[]).push('x')).toThrow(TypeError);
    expect(() => Object.assign(anatomy, { primaryRegion: 'upper' })).toThrow(TypeError);
    const list = repository.listBuiltInExpressions();
    expect(() => (list as unknown[]).pop()).toThrow(TypeError);
    const results = repository.searchKnowledge('AU12');
    expect(() => (results as unknown[]).push({})).toThrow(TypeError);
    expect(repository.getFacialKnowledgeByAU('AU12')).toHaveLength(2);
    expect(repository.getAnatomyByAU('AU12').muscles).toEqual(['Zygomaticus major']);
    expect(repository.listBuiltInExpressions()).toHaveLength(3);
  });

  it('a snapshot stays on its generation across loader reloads', () => {
    const loader = loadedFixtureLoader({ contentVersion: '1.0.0' });
    const first = createRepositoryFromLoadedPack(loader.getLoadedPack() ?? (null as never));
    const next = loadedFixtureLoader({ contentVersion: '1.1.0', expressionLabelSuffix: '（新）' });
    const second = createRepositoryFromLoader(next);
    expect(first.generation.contentVersion).toBe('1.0.0');
    expect(first.getExpressionById('EXP-B03').name['zh']).toBe('真诚的笑');
    expect(second.generation.contentVersion).toBe('1.1.0');
    expect(second.getExpressionById('EXP-B03').name['zh']).toBe('真诚的笑（新）');
  });

  it('repository sources never import filesystem or path modules', () => {
    const dir = fileURLToPath(new URL('../repository/', import.meta.url));
    for (const file of readdirSync(dir)) {
      const text = readFileSync(`${dir}${file}`, 'utf-8');
      expect(/from 'node:(fs|path)'|from '(fs|path)'/.test(text)).toBe(false);
    }
  });
});

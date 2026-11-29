/**
 * FacialPerformanceResolver (IMPLEMENT-D) — SYSTEM / override / performance /
 * boundary tests on an in-memory sealed fixture pack.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createMemoryPackSource } from '../pack-file-source';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import type { FACSKnowledgeRepository } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import { PerformanceKnowledgeService } from '../services/performance-knowledge-service';
import { FacialPerformanceResolver } from '../services/facial-performance-resolver';
import type { FacialPerformanceResolveInput } from '../services/facial-performance-resolver.types';
import { asRecord, createFixtureBundle } from '../test-helpers/fixture-bundle';

const E = FACS_KNOWLEDGE_ERROR_CODES;

const item = (
  value: string,
  fieldOrigin: string,
  evidenceState: string,
  refs: string[] = [],
): Record<string, unknown> => ({
  value,
  fieldOrigin,
  evidenceState,
  provenanceRefs: refs,
});

const SEEDS = [
  {
    expressionId: 'EXP-B01',
    name: { en: 'Brow raise' },
    tier: 'EVIDENCE_BACKED_BUILTIN',
    notFACSOfficial: true,
    semantic: { literalMeaning: 'brows up', origin: 'HAIRUIBO_PROPOSED' },
    facial: {
      primaryAUs: [
        item('AU1', 'sourceBacked', 'VERIFIED_PUBLIC', ['S14']),
        item('AU2', 'sourceBacked', 'VERIFIED_PUBLIC', ['S14']),
      ],
      optionalAUs: [item('AU5', 'sourceBacked', 'CROSS_CHECKED', ['S14'])],
      suppressingAUs: [],
      asymmetry: null,
    },
    performance: {
      intensityProfile: null,
      temporalProfile: item('faster, larger, shorter', 'sourceBacked', 'CROSS_CHECKED', ['S37']),
    },
    coordination: { gaze: null, blink: null, headPose: null, jaw: null },
    context: { narrative: null },
    provenance: ['S14', 'S37'],
    confidence: 'MEDIUM',
  },
  {
    expressionId: 'EXP-C01',
    name: { en: 'Masking smile' },
    tier: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
    notFACSOfficial: true,
    semantic: { literalMeaning: 'smile over other feeling', origin: 'HAIRUIBO_PROPOSED' },
    facial: {
      primaryAUs: [item('AU12', 'sourceBacked', 'CROSS_CHECKED', ['S38'])],
      optionalAUs: [
        item('AU6 reduced or absent', 'inferred', 'DERIVED', ['S38']),
        item('AU1+AU4 leakage (brief)', 'hairuiboProposed', 'HAIRUIBO_PROPOSED'),
      ],
      suppressingAUs: [item('AU6 (suppressed/weak)', 'inferred', 'DERIVED', ['S38'])],
      asymmetry: item(
        'possible unilateral lip-corner bias',
        'hairuiboProposed',
        'HAIRUIBO_PROPOSED',
      ),
    },
    performance: {
      intensityProfile: item('moderate AU12, low AU6', 'hairuiboProposed', 'HAIRUIBO_PROPOSED'),
      temporalProfile: null,
      masking: item('inconsistent expressions more frequent', 'sourceBacked', 'CROSS_CHECKED', [
        'S40',
      ]),
    },
    coordination: {
      gaze: item('gaze avoidance', 'hairuiboProposed', 'HAIRUIBO_PROPOSED'),
      blink: item('elevated blink rate', 'sourceBacked', 'CROSS_CHECKED', ['S40']),
      headPose: null,
      jaw: null,
    },
    context: {
      internalConflict: item('felt != displayed', 'hairuiboProposed', 'HAIRUIBO_PROPOSED'),
    },
    provenance: ['S38', 'S40'],
    confidence: 'LOW-MEDIUM',
  },
  {
    expressionId: 'EXP-C06',
    name: { en: 'Starting to speak' },
    tier: 'HAIRUIBO_CREATIVE_PRESET',
    notFACSOfficial: true,
    semantic: { literalMeaning: 'lips part then close', origin: 'HAIRUIBO_PROPOSED' },
    facial: {
      primaryAUs: [item('AU25', 'hairuiboProposed', 'HAIRUIBO_PROPOSED')],
      optionalAUs: [item('AU24', 'hairuiboProposed', 'HAIRUIBO_PROPOSED')],
      suppressingAUs: [],
      asymmetry: null,
    },
    performance: { intensityProfile: null, temporalProfile: null },
    coordination: { gaze: null, blink: null, headPose: null, jaw: null },
    context: {},
    provenance: [],
    confidence: 'LOW-MEDIUM',
  },
];

const PROFILES = {
  AU12: {
    facts: [
      { field: 'temporal.onset', finding: 'fact onset', class: 'FACT', provenanceRefs: ['S36'] },
    ],
    datasetSpecific: [
      {
        field: 'intensity.scale',
        finding: 'DISFA 0-5',
        class: 'DATASET_SPECIFIC',
        universal: false,
        provenanceRefs: ['S30'],
      },
    ],
    contextDependentEvidence: [
      {
        field: 'asymmetry',
        finding: 'deliberate smiles more asymmetric (context-dependent)',
        class: 'CONTEXT_DEPENDENT',
        universal: false,
        provenanceRefs: ['S39'],
      },
    ],
  },
  AU25: {
    facts: [
      {
        field: 'temporal.hold',
        finding: 'short hold before closing',
        class: 'HAIRUIBO_PROPOSED',
        provenanceRefs: [],
      },
      {
        field: 'staging',
        finding: 'let the pause read',
        class: 'HAIRUIBO_PROPOSED',
        provenanceRefs: [],
      },
      { field: 'derived', finding: 'derived note', class: 'DERIVED', provenanceRefs: ['S38'] },
    ],
  },
};

const MODEL = {
  packVersion: 'PACK-FIXTURE',
  phases: ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'],
  origin: 'HAIRUIBO_PROPOSED',
  notFACSOfficial: true,
  rules: [
    {
      id: 'HO-03',
      rule: 'Onset duration scales with intensity (no fixed ms)',
      origin: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
      basedOnSources: ['S35'],
    },
  ],
  typicalDuration: 'unknown / dataset-specific',
};

function repository(): FACSKnowledgeRepository {
  const bundle = createFixtureBundle({
    mutate: (docs) => {
      docs['expression/expression-seeds.json'] = { packVersion: 'PACK-FIXTURE', seeds: SEEDS };
      docs['performance/performance-profiles.json'] = {
        packVersion: 'PACK-FIXTURE',
        profiles: PROFILES,
      };
      docs['performance/performance-model.json'] = MODEL;
    },
  });
  const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
  const result = loader.load(createMemoryPackSource(asRecord(bundle.files)));
  if (!result.ok) throw new Error(`fixture failed: ${result.error.code}`);
  return createRepositoryFromLoader(loader);
}

function setup(): { repo: FACSKnowledgeRepository; resolver: FacialPerformanceResolver } {
  const repo = repository();
  const resolver = new FacialPerformanceResolver({
    expressions: new ExpressionKnowledgeService({ repository: repo }),
    performance: new PerformanceKnowledgeService(repo),
  });
  return { repo, resolver };
}

const sys = (
  id: string,
  extra: Partial<FacialPerformanceResolveInput> = {},
): FacialPerformanceResolveInput => ({
  expression: { scope: 'SYSTEM' as const, id },
  ...extra,
});

function expectCode(fn: () => unknown, code: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(HairuiboError);
  expect((caught as HairuiboError).code).toBe(code);
}

describe('FacialPerformanceResolver — SYSTEM expressions', () => {
  it('preserves the 6/6/8 classification, source and notFACSOfficial', () => {
    const { resolver } = setup();
    const tiers = ['EXP-B01', 'EXP-C01', 'EXP-C06'].map(
      (id) => resolver.resolve(sys(id)).expression.classification,
    );
    expect(tiers).toEqual([
      'EVIDENCE_BACKED_BUILTIN',
      'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
      'HAIRUIBO_CREATIVE_PRESET',
    ]);
    const result = resolver.resolve(sys('EXP-C01'));
    expect(result.expression).toMatchObject({
      scope: 'SYSTEM',
      source: 'HAIRUIBO_BUILTIN_PACK',
      builtIn: true,
      notFACSOfficial: true,
    });
    expect(result.notFACSOfficial).toBe(true);
    expect(result.confidence).toBe('LOW-MEDIUM');
    expect(result.expression.semantic).toMatchObject({
      literalMeaning: 'smile over other feeling',
    });
  });

  it('keeps primary AUs active and never auto-activates optional AUs', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-C01'));
    expect(result.auComposition.map((au) => au.descriptor)).toEqual(['AU12']);
    expect(result.auComposition[0]).toMatchObject({
      role: 'PRIMARY',
      active: true,
      auCodes: ['AU12'],
      intensity: null,
      intensitySource: null,
      fieldOrigin: 'sourceBacked',
      provenanceRefs: ['S38'],
      canonicalStatus: 'NOT_READY',
    });
    // stored descriptors unchanged; multi-code descriptor keeps both codes
    expect(result.optionalAUs.map((au) => [au.descriptor, au.auCodes, au.active])).toEqual([
      ['AU6 reduced or absent', ['AU6'], false],
      ['AU1+AU4 leakage (brief)', ['AU1', 'AU4'], false],
    ]);
    expect(result.suppressingAUs.map((au) => au.descriptor)).toEqual(['AU6 (suppressed/weak)']);
    const warning = result.warnings.find((w) => w.code === 'OPTIONAL_AU_NOT_ACTIVATED');
    expect(warning?.details).toEqual(['AU6 reduced or absent', 'AU1+AU4 leakage (brief)']);
  });

  it('keeps semantic/coordination data with provenance and never invents missing fields', () => {
    const { resolver } = setup();
    const c01 = resolver.resolve(sys('EXP-C01'));
    expect(c01.gaze).toMatchObject({
      value: 'gaze avoidance',
      origin: 'EXPRESSION',
      fieldOrigin: 'hairuiboProposed',
    });
    expect(c01.blink).toMatchObject({ value: 'elevated blink rate', provenanceRefs: ['S40'] });
    expect(c01.asymmetry?.value).toBe('possible unilateral lip-corner bias');
    expect(c01.intensityProfile?.value).toBe('moderate AU12, low AU6');
    expect(c01.actingNotes.map((n) => [n.sourceField, n.text])).toEqual([
      ['performance.masking', 'inconsistent expressions more frequent'],
    ]);
    // undefined → absent: no "look forward", no "closed jaw", no "normal blink"
    expect('headPose' in c01).toBe(false);
    expect('jaw' in c01).toBe(false);
    const b01 = resolver.resolve(sys('EXP-B01'));
    for (const key of ['gaze', 'blink', 'headPose', 'jaw', 'asymmetry', 'intensityProfile'])
      expect(key in b01).toBe(false);
  });

  it('outputs timing only when defined — no invented phase durations', () => {
    const { resolver } = setup();
    const b01 = resolver.resolve(sys('EXP-B01'));
    expect(Object.keys(b01.timing)).toEqual(['temporalProfile']);
    expect(b01.timing.temporalProfile).toMatchObject({
      value: 'faster, larger, shorter',
      fieldOrigin: 'sourceBacked',
    });
    const c01 = resolver.resolve(sys('EXP-C01'));
    expect(c01.timing).toEqual({});
  });

  it('canonical status stays NOT_READY and is never verified', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-C01'));
    expect(result.canonicalStatus).toBe('NOT_READY');
    expect(JSON.stringify(result)).not.toMatch(/canonicalVerified/);
    for (const au of [...result.auComposition, ...result.optionalAUs])
      expect(au.canonicalStatus).toBe('NOT_READY');
    expect(result.warnings.map((w) => w.code)).toContain('CANONICAL_NOT_READY');
  });
});

describe('FacialPerformanceResolver — performance knowledge', () => {
  it('HAIRUIBO_PROPOSED profile fills an unspecified slot with provenance', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-C06'));
    expect(result.provenanceSummary.performanceProfileIds).toEqual(['AU25']);
    expect(result.timing.temporalProfile).toMatchObject({
      value: 'short hold before closing',
      origin: 'PERFORMANCE_PROFILE',
      fieldOrigin: 'hairuiboProposed',
      evidenceState: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
    });
    expect(result.actingNotes).toContainEqual(
      expect.objectContaining({ text: 'let the pause read', origin: 'PERFORMANCE_PROFILE' }),
    );
    expect(result.provenanceSummary.fieldOrigins['timing.temporalProfile']).toBe(
      'PERFORMANCE_PROFILE',
    );
    expect(result.provenanceSummary.hairuiboProposedFields).toContain('timing.temporalProfile');
    const derived = result.performanceEvidence.find((e) => e.researchStatus === 'DERIVED');
    expect(derived).toMatchObject({ applied: false, appliedTo: null });
  });

  it('research FACT / DATASET_SPECIFIC are evidence only; CONTEXT_DEPENDENT_CONFLICT never applied', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-C01'));
    expect(result.provenanceSummary.performanceProfileIds).toEqual(['AU12']);
    const byStatus = Object.fromEntries(
      result.performanceEvidence.map((e) => [e.researchStatus, e]),
    );
    expect(byStatus['FACT']).toMatchObject({ applied: false, finding: 'fact onset' });
    expect(byStatus['DATASET_SPECIFIC']).toMatchObject({ applied: false, universal: false });
    expect(byStatus['CONTEXT_DEPENDENT_CONFLICT']).toMatchObject({ applied: false });
    // FACT "temporal.onset" did not become the temporal profile
    expect(result.timing.temporalProfile).toBeUndefined();
    // conflict did not overwrite the expression's own asymmetry
    expect(result.asymmetry).toMatchObject({ origin: 'EXPRESSION' });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'PERFORMANCE_CONFLICT_NOT_APPLIED',
        details: ['AU12:asymmetry'],
      }),
    );
  });

  it('Hairuibo temporal-model rules are offered as candidates, never applied', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-B01'));
    expect(result.hairuiboRuleCandidates).toEqual([
      {
        id: 'HO-03',
        rule: 'Onset duration scales with intensity (no fixed ms)',
        origin: 'HAIRUIBO_PROPOSED',
        notFACSOfficial: true,
        basedOnSources: ['S35'],
        applied: false,
      },
    ]);
  });

  it('expression explicit data wins over a proposed profile; explicit profile list is honored', () => {
    const { resolver } = setup();
    const result = resolver.resolve(sys('EXP-B01', { performanceProfileIds: ['AU25'] }));
    expect(result.provenanceSummary.performanceProfileIds).toEqual(['AU25']);
    expect(result.timing.temporalProfile).toMatchObject({
      value: 'faster, larger, shorter',
      origin: 'EXPRESSION',
    });
    expect(result.performanceEvidence.find((e) => e.field === 'temporal.hold')?.applied).toBe(
      false,
    );
  });
});

describe('FacialPerformanceResolver — overrides', () => {
  it('explicit override wins; non-overridden fields are preserved', () => {
    const { resolver } = setup();
    const result = resolver.resolve(
      sys('EXP-C01', {
        overrides: {
          gaze: 'direct gaze',
          timing: { ONSET: { duration: 0.4 } },
          intensityProfile: 'strong',
          actingNotes: ['hold the smile a beat longer'],
        },
      }),
    );
    expect(result.gaze).toMatchObject({ value: 'direct gaze', origin: 'EXPLICIT_OVERRIDE' });
    expect(result.intensityProfile).toMatchObject({ value: 'strong', origin: 'EXPLICIT_OVERRIDE' });
    expect(result.blink).toMatchObject({ value: 'elevated blink rate', origin: 'EXPRESSION' });
    expect(result.timing.onset).toMatchObject({
      phaseType: 'ONSET',
      duration: 0.4,
      durationOrigin: 'EXPLICIT_OVERRIDE',
    });
    expect(Object.keys(result.timing)).toEqual(['onset']);
    expect(result.actingNotes.at(-1)).toMatchObject({
      text: 'hold the smile a beat longer',
      origin: 'EXPLICIT_OVERRIDE',
    });
    expect(result.provenanceSummary.overrideFields).toEqual([
      'actingNotes',
      'gaze',
      'intensityProfile',
      'timing.onset.duration',
    ]);
    expect(result.provenanceSummary.fieldOrigins['blink']).toBe('EXPRESSION');
    expect(result.provenanceSummary.researchBackedFields).toContain('blink');
  });

  it('duplicate AU across layers merges deterministically (no concat duplicates)', () => {
    const { resolver } = setup();
    const result = resolver.resolve(
      sys('EXP-C01', {
        overrides: {
          aus: [
            { auNumber: 'AU12', intensity: 0.7, laterality: 'left' },
            { auNumber: 'AU6', active: true, intensity: 0.2 },
            { auNumber: 'AU17', intensity: 0.3 },
          ],
        },
      }),
    );
    const primary = result.auComposition.filter((au) => au.auCodes.includes('AU12'));
    expect(primary).toHaveLength(1);
    expect(primary[0]).toMatchObject({
      descriptor: 'AU12',
      role: 'PRIMARY',
      intensity: 0.7,
      intensitySource: 'EXPLICIT_OVERRIDE',
      laterality: 'left',
      overriddenFields: ['intensity', 'laterality'],
      provenanceRefs: ['S38'],
    });
    // optional AU6 activated only because of the explicit active:true
    expect(result.auComposition.map((au) => au.descriptor)).toEqual([
      'AU12',
      'AU6 reduced or absent',
      'AU17',
    ]);
    expect(result.auComposition[2]).toMatchObject({ origin: 'EXPLICIT_OVERRIDE', active: true });
    expect(result.optionalAUs.map((au) => au.descriptor)).toEqual(['AU1+AU4 leakage (brief)']);
    // suppressing AU6 is untouched
    expect(result.suppressingAUs[0]).toMatchObject({ active: false, overriddenFields: [] });
  });

  it('optional AU is not activated by intensity alone; primary can be deactivated explicitly', () => {
    const { resolver } = setup();
    const result = resolver.resolve(
      sys('EXP-B01', {
        overrides: {
          aus: [
            { auNumber: 'AU5', intensity: 0.5 },
            { auNumber: 'AU2', active: false },
          ],
        },
      }),
    );
    expect(result.optionalAUs[0]).toMatchObject({
      descriptor: 'AU5',
      active: false,
      intensity: 0.5,
    });
    expect(result.deactivatedAUs.map((au) => au.descriptor)).toEqual(['AU2']);
    expect(result.auComposition.map((au) => au.descriptor)).toEqual(['AU1']);
  });

  it('override order does not change the result', () => {
    const { resolver } = setup();
    const a = resolver.resolve(
      sys('EXP-C01', { overrides: { aus: [{ auNumber: 'AU17' }, { auNumber: 'AU9' }] } }),
    );
    const b = resolver.resolve(
      sys('EXP-C01', { overrides: { aus: [{ auNumber: 'AU9' }, { auNumber: 'AU17' }] } }),
    );
    expect(a).toEqual(b);
  });
});

describe('FacialPerformanceResolver — errors and boundaries', () => {
  it('missing expression → KNOWLEDGE_ITEM_NOT_FOUND', () => {
    const { resolver } = setup();
    expectCode(() => resolver.resolve(sys('EXP-NOPE')), E.KNOWLEDGE_ITEM_NOT_FOUND);
  });

  it('PROJECT scope → KNOWLEDGE_DOMAIN_UNAVAILABLE; USER without source → unavailable', () => {
    const { resolver } = setup();
    expectCode(
      () => resolver.resolve({ expression: { scope: 'PROJECT', id: 'x' } }),
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    );
    expectCode(
      () => resolver.resolve({ expression: { scope: 'USER', id: 'x' } }),
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    );
  });

  it('invalid AU syntax is rejected, not normalized', () => {
    const { resolver } = setup();
    for (const auNumber of ['AU01', 'au12', ' AU12', 'AU0', '12'])
      expectCode(
        () => resolver.resolve(sys('EXP-C01', { overrides: { aus: [{ auNumber }] } })),
        E.KNOWLEDGE_INVALID_QUERY,
      );
    expectCode(
      () => resolver.resolve(sys('EXP-C01', { performanceProfileIds: ['AU06'] })),
      E.KNOWLEDGE_INVALID_QUERY,
    );
  });

  it('invalid override values are rejected', () => {
    const { resolver } = setup();
    const bad: FacialPerformanceResolveInput['overrides'][] = [
      { aus: [{ auNumber: 'AU12' }, { auNumber: 'AU12' }] },
      { aus: [{ auNumber: 'AU12', intensity: 1.5 }] },
      { timing: { ONSET: { duration: 0 } } },
      { timing: { APEX: { duration: 1 } } as never },
      { gaze: '' },
      { mood: 'sad' } as never,
    ];
    for (const overrides of bad)
      expectCode(() => resolver.resolve(sys('EXP-C01', { overrides })), E.KNOWLEDGE_INVALID_QUERY);
  });

  it('missing optional input fields are fine', () => {
    const { resolver } = setup();
    expect(() => resolver.resolve(sys('EXP-C06', { overrides: {} }))).not.toThrow();
  });

  it('never reads F02 mapping', () => {
    const { repo, resolver } = setup();
    const f02 = vi.spyOn(repo, 'getF02ReferenceByAU');
    const conflicts = vi.spyOn(repo, 'listF02Conflicts');
    resolver.resolve(sys('EXP-C01', { overrides: { aus: [{ auNumber: 'AU6', active: true }] } }));
    expect(f02).not.toHaveBeenCalled();
    expect(conflicts).not.toHaveBeenCalled();
  });

  it('resolver source has no filesystem, database, network, clock or randomness dependency', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../services/facial-performance-resolver.ts', import.meta.url)),
      'utf8',
    );
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]).sort();
    expect(imports).toEqual([
      '../bundle.utils',
      '../repository/au-code',
      './expression-knowledge-service',
      './expression-knowledge.types',
      './expression-projections',
      './facial-performance-resolver.types',
      './performance-knowledge-service',
      './performance-knowledge-service',
      '@hairuibo/error-codes',
      '@hairuibo/shared-types',
    ]);
    expect(source).not.toMatch(/Date\.|Math\.random|fetch\(|getF02|listF02|require\(/);
  });

  it('result is deep-frozen and caller mutation does not leak into the next resolve', () => {
    const { resolver } = setup();
    const first = resolver.resolve(sys('EXP-C01'));
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.auComposition[0])).toBe(true);
    expect(Object.isFrozen(first.provenanceSummary.fieldOrigins)).toBe(true);
    expect(() => {
      (first.auComposition as unknown as unknown[]).push({});
    }).toThrow();
    expect(() => {
      (first.expression.name as Record<string, string>)['en'] = 'x';
    }).toThrow();
    const second = resolver.resolve(sys('EXP-C01'));
    expect(second).toEqual(first);
    expect(second.expression.name['en']).toBe('Masking smile');
  });

  it('same input → identical output', () => {
    const { resolver } = setup();
    const input = sys('EXP-C01', {
      overrides: { aus: [{ auNumber: 'AU6', active: true }], gaze: { direction: 'down' } },
    });
    expect(JSON.stringify(resolver.resolve(input))).toBe(JSON.stringify(resolver.resolve(input)));
    expect(JSON.stringify(setup().resolver.resolve(input))).toBe(
      JSON.stringify(resolver.resolve(input)),
    );
  });

  it('without a performance service, the profile layer is simply absent', () => {
    const repo = repository();
    const resolver = new FacialPerformanceResolver({
      expressions: new ExpressionKnowledgeService({ repository: repo }),
    });
    const result = resolver.resolve(sys('EXP-C06'));
    expect(result.performanceEvidence).toEqual([]);
    expect(result.timing).toEqual({});
    expectCode(
      () => resolver.resolve(sys('EXP-C06', { performanceProfileIds: ['AU25'] })),
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    );
  });
});

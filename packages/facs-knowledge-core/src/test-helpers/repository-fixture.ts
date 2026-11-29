/**
 * Test-only: richer repository fixture built on the IMPLEMENT-A fixture
 * bundle (via its `mutate` hook; the IMPLEMENT-A helper is unchanged).
 */

import { KnowledgePackLoader } from '../knowledge-pack-loader';
import type { KnowledgeModuleId } from '../runtime-bundle.types';
import { createMemoryPackSource } from '../pack-file-source';
import { asRecord, createFixtureBundle } from './fixture-bundle';
import type { FixtureBundle } from './fixture-bundle';

type Doc = Record<string, unknown>;

const field = (
  knowledgeId: string,
  code: string,
  name: string,
  value: unknown,
  status = 'DERIVED_FACT_ONLY',
): Doc => ({
  knowledgeId,
  code,
  field: name,
  layer: '02',
  value,
  status,
  origin: 'DERIVED_FROM_PUBLIC_SOURCES',
  notFACSOfficial: true,
  productionCanonical: false,
  confidence: 'MEDIUM',
  flags: [],
  attributionRequired: false,
  productDestinations: ['FACS_KNOWLEDGE'],
  provenanceRefs: ['S01', 'S03'],
  licenseRefs: ['DERIVED_FACT_ONLY'],
});

const seed = (id: string, zh: string, en: string, emotional: string, tier: string): Doc => ({
  expressionId: id,
  name: { zh, en },
  tier,
  notFACSOfficial: true,
  confidence: 'MEDIUM',
  semantic: {
    literalMeaning: '',
    emotionalMeaning: emotional,
    socialMeaning: '',
    dramaticMeaning: '',
  },
  facial: { primaryAUs: [{ value: 'AU12', fieldOrigin: 'sourceBacked' }] },
  performance: {},
  coordination: {},
  context: {},
  provenance: ['S14'],
});

export interface RepositoryFixtureOptions {
  readonly contentVersion?: string;
  readonly omitModules?: readonly KnowledgeModuleId[];
  readonly expressionLabelSuffix?: string;
}

export function repositoryFixtureBundle(options: RepositoryFixtureOptions = {}): FixtureBundle {
  const suffix = options.expressionLabelSuffix ?? '';
  return createFixtureBundle({
    contentVersion: options.contentVersion ?? '1.0.0',
    omitModules: options.omitModules ?? [],
    mutate: (docs) => {
      const pv = { packVersion: 'PACK-FIXTURE' };
      docs['facs-knowledge/facs-safe-knowledge.json'] = {
        ...pv,
        fields: [
          field('K0010', 'AU12', 'muscles', ['Zygomaticus major']),
          field(
            'K0011',
            'AU12',
            'observableChanges',
            ['The lip corners pull up.'],
            'PRODUCTION_ELIGIBLE',
          ),
          field('K0020', 'AU1', 'muscles', ['Frontalis, pars medialis']),
        ],
      };
      docs['anatomy/anatomy-safe.json'] = {
        ...pv,
        profiles: [
          {
            auCode: 'AU1',
            muscles: ['Frontalis, pars medialis'],
            primaryRegion: 'upper',
            secondaryRegions: [],
            observableSummary: 'Inner brows lift.',
            canonicalLaterality: null,
            productionCanonical: false,
            provenanceRefs: ['S03'],
          },
          {
            auCode: 'AU12',
            muscles: ['Zygomaticus major'],
            primaryRegion: 'lower',
            secondaryRegions: [],
            observableSummary: 'Lip corners pull up.',
            canonicalLaterality: null,
            productionCanonical: false,
            provenanceRefs: ['S03'],
          },
        ],
      };
      docs['observation/observation-model.json'] = {
        ...pv,
        origin: 'HAIRUIBO_PROPOSED',
        notFACSOfficial: true,
        separation: 'definition vs instance',
        fields: {},
        ObservationInstance: {
          required: ['auCode', 'presence'],
          properties: { presence: 'boolean', auCode: 'string' },
        },
        intensityRules: { default: 'A-E' },
      };
      docs['performance/performance-profiles.json'] = {
        ...pv,
        profiles: {
          AU12: {
            facts: [
              {
                field: 'temporal.onset',
                finding: 'deliberate onsets faster',
                class: 'FACT',
                provenanceRefs: ['S36'],
              },
            ],
            datasetSpecific: [
              {
                field: 'temporal.duration',
                finding: '0.5-4 s',
                class: 'DATASET_SPECIFIC',
                universal: false,
                provenanceRefs: ['S38'],
              },
            ],
            contextDependentEvidence: [],
          },
          AU1: {
            facts: [
              { field: 'cooccurrence', finding: 'AU1+AU2', class: 'FACT', provenanceRefs: ['S14'] },
            ],
            datasetSpecific: [],
            contextDependentEvidence: [],
          },
        },
      };
      docs['expression/expression-seeds.json'] = {
        ...pv,
        seeds: [
          seed(
            'EXP-B03',
            `真诚的笑${suffix}`,
            'Enjoyment smile',
            'associated with enjoyment',
            'EVIDENCE_BACKED_BUILTIN',
          ),
          seed(
            'EXP-C01',
            '强颜欢笑',
            'Forced smile',
            'masked negative state',
            'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
          ),
          seed('EXP-C12', '尴尬', 'Embarrassment', 'embarrassment', 'EVIDENCE_BACKED_BUILTIN'),
        ],
      };
      docs['runtime-reference/runtime-reference.json'] = {
        ...pv,
        providers: [
          {
            provider: 'OpenFace (Baltrusaitis)',
            component: 'software',
            model: 'OpenFace 2.x AU models',
            supportedAUs: ['AU12'],
            licenseClass: 'research only',
            productionEligible: false,
            provenanceRefs: ['S46'],
          },
          {
            provider: 'Py-Feat (cosanlab)',
            component: 'core code',
            model: null,
            licenseClass: 'MIT',
            productionEligible: 'allow_with_attribution',
            provenanceRefs: ['S25'],
          },
        ],
      };
      docs['f02-reference/f02-mapping-reference.json'] = {
        ...pv,
        entries: [
          {
            auCode: 'AU26',
            ictTargets: [],
            pyFeatTargets: ['jawOpen'],
            arkitTargets: ['jawOpen'],
            conflicts: ['C-M01'],
            productionReady: false,
            calibrationNeeded: true,
            sourceIds: ['S45'],
          },
          {
            auCode: 'AU27',
            ictTargets: ['jawOpen'],
            pyFeatTargets: [],
            arkitTargets: [],
            conflicts: ['C-M01'],
            productionReady: false,
            calibrationNeeded: true,
            sourceIds: ['S29'],
          },
        ],
      };
      docs['f02-reference/f02-conflicts.json'] = {
        ...pv,
        conflicts: [
          {
            mappingConflictId: 'C-M01',
            auCode: 'AU26/AU27',
            sourceA: 'S29 ICT',
            sourceB: 'S45 Py-Feat',
            targetA: 'jawOpen = AU27',
            targetB: 'jawOpen = AU26',
            adjudicated: false,
          },
          {
            mappingConflictId: 'C-M04',
            auCode: 'AD33/AD34',
            sourceA: 'S29 ICT',
            sourceB: 'S45 Py-Feat',
            targetA: 'cheekPuff = AU33',
            targetB: 'cheekPuff = AD34',
            adjudicated: false,
          },
        ],
      };
      docs['provenance/source-registry.json'] = {
        ...pv,
        sources: [
          { sourceId: 'S01', title: 'FACS 2002 demo TOC' },
          { sourceId: 'S03', title: 'Investigator Guide demo' },
        ],
      };
      docs['provenance/license-registry.json'] = {
        ...pv,
        sources: [{ sourceId: 'S01', finalGraduationClass: 'DERIVED_FACT_ONLY' }],
      };
    },
  });
}

/** Load a fixture bundle into a fresh loader (asserting success). */
export function loadedFixtureLoader(options: RepositoryFixtureOptions = {}): KnowledgePackLoader {
  const bundle = repositoryFixtureBundle(options);
  const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
  const result = loader.load(createMemoryPackSource(asRecord(bundle.files)));
  if (!result.ok) throw new Error(`fixture failed to load: ${result.error.code}`);
  return loader;
}

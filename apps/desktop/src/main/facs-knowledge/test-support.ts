/**
 * Test-only helpers for the FACS Knowledge Main runtime / IPC tests.
 * Builds sealed fixture bundles in memory (reusing the facs-knowledge-core
 * fixture builder) and a real migrated sql.js Global database. No production
 * data; nothing here is imported by product code.
 */

import { ExpressionService, initializeGlobalDatabase } from '@hairuibo/database-entry-core';
import {
  createTestDatabase,
  initSqlJsOnce,
} from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import { KnowledgePackLoader, createMemoryPackSource } from '@hairuibo/facs-knowledge-core';
import type { PackFileSource } from '@hairuibo/facs-knowledge-core';
import {
  asRecord,
  createFixtureBundle,
} from '@hairuibo/facs-knowledge-core/src/test-helpers/fixture-bundle';
import type { FixtureOptions } from '@hairuibo/facs-knowledge-core/src/test-helpers/fixture-bundle';
import type { FacsKnowledgeRuntimeDeps } from './runtime';

type GlobalDb = Awaited<ReturnType<FacsKnowledgeRuntimeDeps['getGlobalDb']>>;

const item = (
  value: string,
  fieldOrigin: string,
  evidenceState: string,
  refs: string[] = [],
): Record<string, unknown> => ({ value, fieldOrigin, evidenceState, provenanceRefs: refs });

const SEEDS = [
  {
    expressionId: 'EXP-B01',
    name: { en: 'Brow raise' },
    tier: 'EVIDENCE_BACKED_BUILTIN',
    notFACSOfficial: true,
    semantic: { literalMeaning: 'brows up', origin: 'HAIRUIBO_PROPOSED' },
    facial: {
      primaryAUs: [item('AU1', 'sourceBacked', 'VERIFIED_PUBLIC', ['S14'])],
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
      optionalAUs: [item('AU6 reduced or absent', 'inferred', 'DERIVED', ['S38'])],
      suppressingAUs: [],
      asymmetry: null,
    },
    performance: { intensityProfile: null, temporalProfile: null },
    coordination: {
      gaze: item('gaze avoidance', 'hairuiboProposed', 'HAIRUIBO_PROPOSED'),
      blink: null,
      headPose: null,
      jaw: null,
    },
    context: {},
    provenance: ['S38'],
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
      optionalAUs: [],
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
    datasetSpecific: [],
    contextDependentEvidence: [
      {
        field: 'asymmetry',
        finding: 'context dependent',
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
    ],
  },
};

const MODEL = {
  packVersion: 'PACK-FIXTURE',
  phases: ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'],
  origin: 'HAIRUIBO_PROPOSED',
  notFACSOfficial: true,
  rules: [],
  typicalDuration: 'unknown / dataset-specific',
};

export interface FixturePack {
  readonly source: PackFileSource;
  readonly createLoader: () => KnowledgePackLoader;
}

export function createFixturePack(options: Partial<FixtureOptions> = {}): FixturePack {
  const bundle = createFixtureBundle({
    ...options,
    mutate: (docs) => {
      docs['expression/expression-seeds.json'] = { packVersion: 'PACK-FIXTURE', seeds: SEEDS };
      docs['performance/performance-profiles.json'] = {
        packVersion: 'PACK-FIXTURE',
        profiles: PROFILES,
      };
      docs['performance/performance-model.json'] = MODEL;
      options.mutate?.(docs);
    },
  });
  return {
    source: createMemoryPackSource(asRecord(bundle.files)),
    createLoader: () => new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted }),
  };
}

export interface UserDb {
  readonly db: GlobalDb;
  readonly store: ExpressionService;
  close(): void;
}

/** Real migrated GLOBAL database on the sql.js test adapter. */
export async function createUserDb(): Promise<UserDb> {
  await initSqlJsOnce();
  const raw: BetterSqlite3Database = createTestDatabase();
  const db = raw as unknown as GlobalDb;
  initializeGlobalDatabase(db);
  return { db, store: new ExpressionService(db), close: (): void => raw.close() };
}

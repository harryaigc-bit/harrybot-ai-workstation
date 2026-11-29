/**
 * Test-only fixtures for the UI integration contract tests. Shapes mirror the real DTOs; the
 * values are small test data, not production seeds.
 */

import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import type {
  ExpressionDraftContentDto,
  ExpressionDraftRecordDto,
  FacsAnatomyDto,
  FacsBuiltInExpressionDto,
  FacsKnowledgeSearchResultDto,
} from '@hairuibo/ipc-contracts';
import type { Expression } from '@hairuibo/shared-types';
import type { AuthoringApi } from '../authoring/authoring-api';
import { addAu, createEmptyDraft, EMPTY_PERFORMANCE } from '../authoring/draft-model';
import type { ExpressionDraft } from '../authoring/draft-model';

export const AU_SEARCH_RESULTS: readonly FacsKnowledgeSearchResultDto[] = [
  {
    id: 'AU12',
    domain: 'anatomy',
    label: 'AU12',
    matchField: 'auCode',
    score: 2,
    summary: 'Lip corners pull up.',
  },
  {
    id: 'AU1',
    domain: 'anatomy',
    label: 'AU1',
    matchField: 'auCode',
    score: 2,
    summary: 'Inner brows lift.',
  },
  {
    id: 'AU4',
    domain: 'anatomy',
    label: 'AU4',
    matchField: 'auCode',
    score: 2,
    summary: 'Brows drawn together.',
  },
  {
    id: 'AU12',
    domain: 'anatomy',
    label: 'AU12',
    matchField: 'muscle',
    score: 1,
    summary: 'Lip corners pull up.',
  },
  {
    id: 'EXP-C01',
    domain: 'expression',
    label: 'Forced smile',
    matchField: 'expressionName',
    score: 1,
    summary: 'x',
  },
];

export const ANATOMY: Readonly<Record<string, FacsAnatomyDto>> = {
  AU1: {
    auCode: 'AU1',
    muscles: ['frontalis (medial)'],
    primaryRegion: 'brow',
    secondaryRegions: [],
    observableSummary: 'Inner brows lift.',
    lateralityCapability: 'either side',
    canonicalLaterality: null,
    canonicalStatus: 'NOT_READY',
  },
  AU4: {
    auCode: 'AU4',
    muscles: ['corrugator'],
    primaryRegion: 'brow',
    secondaryRegions: [],
    observableSummary: 'Brows drawn together.',
    lateralityCapability: null,
    canonicalLaterality: null,
    canonicalStatus: 'NOT_READY',
  },
  AU12: {
    auCode: 'AU12',
    muscles: ['zygomaticus major'],
    primaryRegion: 'mouth',
    secondaryRegions: ['cheek'],
    observableSummary: 'Lip corners pull up.',
    lateralityCapability: 'either side',
    canonicalLaterality: null,
    canonicalStatus: 'NOT_READY',
  },
};

export const SEED = {
  ref: { scope: 'SYSTEM', id: 'EXP-C01' },
  id: 'EXP-C01',
  name: { zh: '强颜欢笑', en: 'Forced smile' },
  tier: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
  semantic: { literalMeaning: 'a smile over another feeling', emotionalMeaning: 'masked' },
  facial: {
    primaryAUs: [{ value: 'AU12' }, { value: 'AU6|AU7' }, { value: 'AU4' }],
    optionalAUs: [{ value: 'AU1' }],
  },
  performance: null,
  coordination: null,
  context: null,
  auReferences: [],
  notFACSOfficial: true,
  confidence: null,
  builtIn: true,
  editable: false,
  provenance: { origin: 'HAIRUIBO_BUILTIN_PACK', sourceIds: [], contentVersion: '1.0.0' },
} as unknown as FacsBuiltInExpressionDto;

export function expressionRow(overrides: Partial<Expression> = {}): Expression {
  return {
    id: 'row-1',
    name: 'Row expression',
    description: 'a row',
    category: 'custom',
    facsCompositionJson: null,
    contentJson: null,
    isBuiltIn: 0,
    sortOrder: 0,
    metadata: null,
    createdAt: 't',
    updatedAt: 't',
    entryId: null,
    mode: 'STATIC',
    extensionSetId: null,
    facialRegion: null,
    gazeDirection: null,
    gazeIntensity: null,
    gazeNotes: null,
    blinkMode: null,
    blinkRate: null,
    blinkNotes: null,
    lipsState: null,
    lipsIntensity: null,
    lipsNotes: null,
    jawState: null,
    jawIntensity: null,
    jawNotes: null,
    emotionContext: null,
    narrativeContext: null,
    performanceDescription: null,
    promptDescription: null,
    ...overrides,
  };
}

export function draftContent(
  overrides: Partial<ExpressionDraftContentDto> = {},
): ExpressionDraftContentDto {
  return {
    name: 'Stored',
    description: 'desc',
    category: 'custom',
    mode: 'DYNAMIC',
    emotionContext: null,
    narrativeContext: null,
    performanceDescription: 'notes',
    promptDescription: null,
    metadata: null,
    performance: { ...EMPTY_PERFORMANCE, gazeDirection: 'FORWARD', jawState: 'RELAXED' },
    aus: [
      { auNumber: 'AU1', intensity: 0.4, laterality: 'left', weight: null, notes: null },
      { auNumber: 'AU12', intensity: 0.8, laterality: 'bilateral', weight: null, notes: null },
    ],
    phases: [
      {
        phaseType: 'ONSET',
        duration: 0.2,
        performanceNote: 'rise',
        aus: [
          { auNumber: 'AU12', intensity: 0.3, laterality: 'bilateral', weight: null, notes: null },
        ],
      },
      { phaseType: 'PEAK', duration: 0.5, performanceNote: null, aus: [] },
    ],
    ...overrides,
  };
}

export function draftRecord(
  id: string,
  content: ExpressionDraftContentDto,
  isBuiltIn = false,
): ExpressionDraftRecordDto {
  return { id, isBuiltIn, editable: !isBuiltIn, createdAt: 't', updatedAt: 't', content };
}

const NOT_FOUND = {
  ok: false,
  error: { code: 'NF', message: 'not found', category: 'NOT_FOUND', recoverable: true },
} as never;

export interface FakeAuthoringApi {
  readonly api: AuthoringApi;
  readonly store: Map<string, ExpressionDraftRecordDto>;
  readonly saves: { id: string | null; content: ExpressionDraftContentDto }[];
}

/** An in-memory AuthoringApi that validates like Main does and stores what is saved. */
export function fakeAuthoringApi(options: { knowledgeDown?: boolean } = {}): FakeAuthoringApi {
  const store = new Map<string, ExpressionDraftRecordDto>();
  const saves: { id: string | null; content: ExpressionDraftContentDto }[] = [];
  let counter = 0;
  const api: AuthoringApi = {
    knowledgeStatus: () => Promise.reject(new Error('unused')),
    search: () =>
      Promise.resolve(
        options.knowledgeDown === true
          ? ({
              ok: false,
              error: { code: 'X', message: 'down', category: 'UNAVAILABLE', recoverable: false },
            } as never)
          : { ok: true, data: AU_SEARCH_RESULTS },
      ),
    getAnatomy: (code) => {
      const found = ANATOMY[code];
      return Promise.resolve(found ? { ok: true, data: found } : NOT_FOUND);
    },
    getBuiltIn: (id) => Promise.resolve(id === SEED.id ? { ok: true, data: SEED } : NOT_FOUND),
    listBuiltIns: () => Promise.resolve({ ok: true, data: [] }),
    load: (id) => {
      const found = store.get(id);
      return Promise.resolve(found ? { ok: true, data: found } : NOT_FOUND);
    },
    save: (id, content) => {
      saves.push({ id, content });
      const checked = validateExpressionDraftContent(content);
      if (!checked.ok)
        return Promise.resolve({
          ok: false,
          error: {
            code: 'BAD',
            message: 'invalid',
            category: 'INVALID_INPUT',
            issues: checked.issues,
          },
        } as never);
      const savedId = id ?? `id-${++counter}`;
      const record = draftRecord(savedId, checked.value);
      store.set(savedId, record);
      return Promise.resolve({ ok: true, data: record } as never);
    },
  };
  return { api, store, saves };
}

/** A NEW draft with the given AUs added through the real draft operations. */
export function createDraftWithAus(codes: readonly string[]): ExpressionDraft {
  let draft = createEmptyDraft();
  for (const code of codes) {
    const result = addAu(draft, code);
    if (!result.ok) throw new Error(`fixture AU rejected: ${code}`);
    draft = result.draft;
  }
  return draft;
}

import { describe, expect, it } from 'vitest';
import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import type { ExpressionDraftRecordDto, FacsBuiltInExpressionDto } from '@hairuibo/ipc-contracts';
import {
  DEFAULT_AU_INTENSITY,
  FIELD_PERSISTENCE,
  addAu,
  addPhase,
  addPhaseAu,
  countMutedAus,
  createEmptyDraft,
  draftFromBuiltIn,
  draftFromRecord,
  draftsEqual,
  fromPercent,
  removeAu,
  removePhase,
  removePhaseAu,
  setMode,
  setPerformance,
  toPercent,
  toSaveContent,
  updateAu,
  updatePhase,
  updatePhaseAu,
} from './draft-model';
import type { ExpressionDraft } from './draft-model';

function must(result: ReturnType<typeof addAu>): ExpressionDraft {
  if (!result.ok) throw new Error(`unexpected ${result.error}`);
  return result.draft;
}

describe('empty draft and AU list', () => {
  it('creates an empty static draft', () => {
    const draft = createEmptyDraft();
    expect(draft).toMatchObject({ name: '', mode: 'STATIC', aus: [], phases: [] });
    expect(draft.metadata).toBeNull();
  });

  it('adds an AU at the default editable intensity', () => {
    const draft = must(addAu(createEmptyDraft(), 'AU12'));
    expect(draft.aus).toEqual([
      {
        auNumber: 'AU12',
        intensity: DEFAULT_AU_INTENSITY,
        laterality: null,
        enabled: true,
        weight: null,
        notes: null,
      },
    ]);
  });

  it('starts a wink on one side so the default draft can be rendered', () => {
    expect(must(addAu(createEmptyDraft(), 'AU46')).aus[0]!.laterality).toBe('left');
  });

  it('rejects a duplicate AU and malformed codes (no normalization)', () => {
    const one = must(addAu(createEmptyDraft(), 'AU12'));
    expect(addAu(one, 'AU12')).toEqual({ ok: false, error: 'AU_DUPLICATE' });
    for (const code of ['AU01', 'au12', ' AU12', 'AU0', '12', '']) {
      expect(addAu(one, code)).toEqual({ ok: false, error: 'AU_CODE_INVALID' });
    }
    expect(one.aus).toHaveLength(1);
  });

  it('removes an AU', () => {
    const draft = must(addAu(must(addAu(createEmptyDraft(), 'AU1')), 'AU4'));
    expect(removeAu(draft, 'AU1').aus.map((au) => au.auNumber)).toEqual(['AU4']);
  });

  it('supports a multi-AU draft kept in numeric order', () => {
    let draft = createEmptyDraft();
    for (const code of ['AU15', 'AU1', 'AU4']) draft = must(addAu(draft, code));
    expect(draft.aus.map((au) => au.auNumber)).toEqual(['AU1', 'AU4', 'AU15']);
  });

  it('edits intensity (domain value) and laterality without touching other AUs', () => {
    let draft = must(addAu(must(addAu(createEmptyDraft(), 'AU1')), 'AU4'));
    draft = updateAu(draft, 'AU4', { intensity: 0.8, laterality: 'left' });
    expect(draft.aus.find((au) => au.auNumber === 'AU4')).toMatchObject({
      intensity: 0.8,
      laterality: 'left',
    });
    expect(draft.aus.find((au) => au.auNumber === 'AU1')).toMatchObject({
      intensity: 0.5,
      laterality: null,
    });
  });
});

describe('UI display value vs domain value', () => {
  it('converts whole percent to a clamped 0–1 domain value and back', () => {
    expect(fromPercent(0)).toBe(0);
    expect(fromPercent(37)).toBe(0.37);
    expect(fromPercent(100)).toBe(1);
    expect(fromPercent(250)).toBe(1);
    expect(fromPercent(-5)).toBe(0);
    expect(fromPercent(Number.NaN)).toBe(0);
    expect(toPercent(0.37)).toBe(37);
    expect(toPercent(1)).toBe(100);
  });

  it('the save payload carries the domain value, not the percent', () => {
    const draft = updateAu(must(addAu(createEmptyDraft(), 'AU12')), 'AU12', {
      intensity: fromPercent(65),
    });
    const content = toSaveContent({ ...draft, name: 'x' });
    expect(content.aus[0]?.intensity).toBe(0.65);
  });
});

describe('phases', () => {
  const dynamic = (): ExpressionDraft => setMode(createEmptyDraft(), 'DYNAMIC');

  it('keeps ONSET → PEAK → HOLD → RECOVERY order regardless of insertion order', () => {
    let draft = dynamic();
    for (const phase of ['RECOVERY', 'ONSET', 'HOLD', 'PEAK'] as const)
      draft = must(addPhase(draft, phase));
    expect(draft.phases.map((p) => p.phaseType)).toEqual(['ONSET', 'PEAK', 'HOLD', 'RECOVERY']);
  });

  it('rejects a duplicate phase and removes a phase', () => {
    let draft = must(addPhase(dynamic(), 'PEAK'));
    expect(addPhase(draft, 'PEAK')).toEqual({ ok: false, error: 'PHASE_EXISTS' });
    draft = removePhase(draft, 'PEAK');
    expect(draft.phases).toEqual([]);
  });

  it('edits duration and note, and phase AU overrides start from the base AU', () => {
    let draft = updateAu(must(addAu(dynamic(), 'AU12')), 'AU12', {
      intensity: 0.7,
      laterality: 'right',
    });
    draft = must(addPhase(draft, 'PEAK'));
    draft = updatePhase(draft, 'PEAK', { duration: 0.4, performanceNote: 'hold' });
    draft = must(addPhaseAu(draft, 'PEAK', 'AU12'));
    expect(draft.phases[0]).toMatchObject({ duration: 0.4, performanceNote: 'hold' });
    expect(draft.phases[0]?.aus[0]).toMatchObject({
      auNumber: 'AU12',
      intensity: 0.7,
      laterality: 'right',
    });
    draft = updatePhaseAu(draft, 'PEAK', 'AU12', { intensity: 0.95 });
    expect(draft.phases[0]?.aus[0]?.intensity).toBe(0.95);
    expect(draft.aus[0]?.intensity).toBe(0.7); // base untouched
    expect(addPhaseAu(draft, 'PEAK', 'AU12')).toEqual({ ok: false, error: 'AU_DUPLICATE' });
    expect(addPhaseAu(draft, 'HOLD', 'AU12')).toEqual({ ok: false, error: 'PHASE_MISSING' });
    draft = removePhaseAu(draft, 'PEAK', 'AU12');
    expect(draft.phases[0]?.aus).toEqual([]);
  });
});

describe('save payload', () => {
  it('trims the name, nulls blank text, excludes muted AUs and keeps stored weight/notes', () => {
    let draft = createEmptyDraft();
    draft = must(addAu(must(addAu(draft, 'AU1')), 'AU4'));
    draft = updateAu(draft, 'AU4', { enabled: false });
    draft = { ...draft, name: '  Named  ', description: '   ', actingNotes: 'hold it' };
    const content = toSaveContent(draft);
    expect(content.name).toBe('Named');
    expect(content.description).toBeNull();
    expect(content.performanceDescription).toBe('hold it');
    expect(content.aus.map((a) => a.auNumber)).toEqual(['AU1']);
    expect(countMutedAus(draft)).toBe(1);
  });

  it('includes phases only for DYNAMIC expressions, in canonical order, with enabled phase AUs only', () => {
    let draft = setMode(createEmptyDraft(), 'DYNAMIC');
    draft = must(addAu(draft, 'AU12'));
    draft = must(addPhase(must(addPhase(draft, 'RECOVERY')), 'ONSET'));
    draft = must(addPhaseAu(draft, 'ONSET', 'AU12'));
    draft = updatePhaseAu(draft, 'ONSET', 'AU12', { enabled: false });
    const dynamicContent = toSaveContent({ ...draft, name: 'd' });
    expect(dynamicContent.phases.map((p) => p.phaseType)).toEqual(['ONSET', 'RECOVERY']);
    expect(dynamicContent.phases[0]?.aus).toEqual([]);
    expect(countMutedAus(draft)).toBe(1);
    expect(toSaveContent({ ...setMode(draft, 'STATIC'), name: 's' }).phases).toEqual([]);
  });

  it('a valid draft passes the shared contract validator; a nameless or duplicate-AU draft does not', () => {
    const ok = toSaveContent({ ...must(addAu(createEmptyDraft(), 'AU12')), name: 'Smile' });
    expect(validateExpressionDraftContent(ok).ok).toBe(true);
    expect(validateExpressionDraftContent(toSaveContent(createEmptyDraft())).ok).toBe(false);
    const duplicated = { ...ok, aus: [ok.aus[0], ok.aus[0]] };
    const result = validateExpressionDraftContent(duplicated);
    expect(result.ok).toBe(false);
  });

  it('never carries an isBuiltIn or identity field', () => {
    const keys = Object.keys(toSaveContent({ ...createEmptyDraft(), name: 'k' }));
    expect(keys).not.toContain('isBuiltIn');
    expect(keys).not.toContain('id');
  });
});

describe('records and change tracking', () => {
  const record: ExpressionDraftRecordDto = {
    id: 'e1',
    isBuiltIn: false,
    editable: true,
    createdAt: 't',
    updatedAt: 't',
    content: {
      name: 'Stored',
      description: 'd',
      category: null,
      mode: 'DYNAMIC',
      emotionContext: null,
      narrativeContext: null,
      performanceDescription: 'notes',
      promptDescription: null,
      metadata: '{"a":1}',
      performance: { ...createEmptyDraft().performance, gazeDirection: 'LEFT', gazeIntensity: 0.4 },
      aus: [{ auNumber: 'AU12', intensity: 0.6, laterality: 'left', weight: 0.9, notes: 'n' }],
      phases: [{ phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [] }],
    },
  };

  it('reproduces a stored record and saves back to an equal payload', () => {
    const draft = draftFromRecord(record);
    expect(draft).toMatchObject({ name: 'Stored', actingNotes: 'notes', metadata: '{"a":1}' });
    expect(draft.aus[0]).toMatchObject({
      enabled: true,
      weight: 0.9,
      notes: 'n',
      laterality: 'left',
    });
    expect(toSaveContent(draft)).toEqual(record.content);
  });

  it('draftsEqual reflects value equality (dirty detection)', () => {
    const a = draftFromRecord(record);
    expect(draftsEqual(a, draftFromRecord(record))).toBe(true);
    expect(draftsEqual(a, updateAu(a, 'AU12', { intensity: 0.61 }))).toBe(false);
    expect(draftsEqual(a, setPerformance(a, { gazeDirection: 'RIGHT' }))).toBe(false);
  });

  it('legacy stored values outside the domain lists are shown, not crashed on', () => {
    const odd = {
      ...record,
      content: {
        ...record.content,
        aus: [
          { auNumber: 'AU12', intensity: 0.5, laterality: 'center', weight: null, notes: null },
        ],
      },
    };
    expect(draftFromRecord(odd).aus[0]?.laterality).toBeNull();
  });
});

describe('create user copy from a built-in seed', () => {
  const view = {
    ref: { scope: 'SYSTEM', id: 'EXP-C01' },
    id: 'EXP-C01',
    name: { zh: '强颜欢笑', en: 'Forced smile' },
    tier: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
    semantic: { literalMeaning: 'a smile over another feeling', emotionalMeaning: 'masked' },
    facial: {
      primaryAUs: [
        { value: 'AU12' },
        { value: 'AU6|AU7' },
        { value: 'AU25 partial' },
        { value: 'AU4' },
      ],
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

  it('copies plain primary AUs only, skips descriptors, links the seed in metadata, stays unsaved', () => {
    const copy = draftFromBuiltIn(view);
    expect(copy.draft.aus.map((au) => au.auNumber)).toEqual(['AU4', 'AU12']);
    expect(copy.skippedDescriptors).toEqual(['AU6|AU7', 'AU25 partial']);
    expect(copy.draft.name).toBe('强颜欢笑 (copy)');
    expect(copy.draft.description).toBe('a smile over another feeling');
    expect(JSON.parse(copy.draft.metadata ?? '{}')).toMatchObject({
      derivedFromBuiltinId: 'EXP-C01',
      notFACSOfficial: true,
    });
    // optional AUs are never auto-copied
    expect(copy.draft.aus.some((au) => au.auNumber === 'AU1')).toBe(false);
  });
});

describe('persistence map', () => {
  it('classifies persisted, draft-only and future fields', () => {
    expect(FIELD_PERSISTENCE['aus.intensity']).toBe('persisted');
    expect(FIELD_PERSISTENCE['aus.enabled']).toBe('draft-only');
    expect(FIELD_PERSISTENCE['headPose']).toBe('future');
    expect(FIELD_PERSISTENCE['aus.leftValue']).toBe('persisted');
    expect(FIELD_PERSISTENCE['aus.rightValue']).toBe('persisted');
    expect(FIELD_PERSISTENCE['gaze']).toBe('persisted');
  });
});

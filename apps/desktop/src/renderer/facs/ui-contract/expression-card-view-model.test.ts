import { describe, expect, it } from 'vitest';
import {
  cardFromBuiltInDetail,
  cardFromBuiltInSummary,
  cardFromExpressionRow,
  cardFromRecord,
  planCardAction,
} from './expression-card-view-model';
import { resolveExpressionPermissions } from './permissions';
import { draftContent, draftRecord, expressionRow, SEED } from './test-fixtures';

const CAPS = { supportsBuiltInCopy: true, supportsUserDelete: true };

describe('permissions', () => {
  it('built-in: readonly, not editable, copyable (from a seed), not deletable', () => {
    expect(
      resolveExpressionPermissions({ isBuiltIn: true, source: 'knowledge-seed' }, CAPS),
    ).toEqual({ readonly: true, editable: false, copyable: true, deletable: false });
  });

  it('built-in row in the user store: viewable, but no copy flow exists for it', () => {
    expect(
      resolveExpressionPermissions({ isBuiltIn: true, source: 'expression-row' }, CAPS),
    ).toEqual({ readonly: true, editable: false, copyable: false, deletable: false });
  });

  it('built-in is never editable or deletable whatever the capabilities say', () => {
    const all = { supportsBuiltInCopy: true, supportsUserDelete: true };
    for (const source of ['knowledge-seed', 'expression-row'] as const) {
      const p = resolveExpressionPermissions({ isBuiltIn: true, source }, all);
      expect(p.editable).toBe(false);
      expect(p.deletable).toBe(false);
      expect(p.readonly).toBe(true);
    }
  });

  it('user: editable; delete follows the capability; copy is not offered until a flow exists', () => {
    expect(
      resolveExpressionPermissions({ isBuiltIn: false, source: 'expression-row' }, CAPS),
    ).toEqual({ readonly: false, editable: true, copyable: false, deletable: true });
    expect(
      resolveExpressionPermissions(
        { isBuiltIn: false, source: 'expression-row' },
        { supportsBuiltInCopy: true, supportsUserDelete: false },
      ).deletable,
    ).toBe(false);
  });
});

describe('card view model — real data only', () => {
  it('maps an Expression row; AU / phase detail is not invented', () => {
    const card = cardFromExpressionRow(
      expressionRow({
        id: 'u1',
        name: 'Mine',
        description: 'smile',
        category: 'joy',
        mode: 'DYNAMIC',
        gazeDirection: 'FORWARD',
        performanceDescription: 'hold the gaze',
      }),
      CAPS,
    );
    expect(card).toMatchObject({
      id: 'u1',
      scope: 'USER',
      source: 'expression-row',
      isBuiltIn: false,
      name: 'Mine',
      description: 'smile',
      category: 'joy',
      type: 'DYNAMIC',
      tags: null,
      auSummary: null,
      phaseSummary: null,
      readonly: false,
      editable: true,
      copyable: false,
      deletable: true,
      detailLevel: 'row',
    });
    expect(card.performanceSummary).toMatchObject({
      gaze: 'FORWARD',
      actingNotes: 'hold the gaze',
      blink: null,
      isEmpty: false,
    });
    expect(Object.keys(card)).not.toContain('thumbnail');
  });

  it('a row with no performance fields reports an empty performance summary', () => {
    const card = cardFromExpressionRow(expressionRow(), CAPS);
    expect(card.performanceSummary?.isEmpty).toBe(true);
  });

  it('a built-in row is SYSTEM and read-only', () => {
    const card = cardFromExpressionRow(expressionRow({ id: 'b1', isBuiltIn: 1 }), CAPS);
    expect(card).toMatchObject({
      scope: 'SYSTEM',
      isBuiltIn: true,
      readonly: true,
      editable: false,
      copyable: false,
      deletable: false,
    });
  });

  it('maps a full stored record: AU percent + laterality, phases in seconds', () => {
    const card = cardFromRecord(draftRecord('u2', draftContent()), CAPS);
    expect(card.detailLevel).toBe('full');
    expect(card.type).toBe('DYNAMIC');
    expect(card.auSummary).toEqual({
      count: 2,
      items: [
        { code: 'AU1', intensityPercent: 40, laterality: 'left' },
        { code: 'AU12', intensityPercent: 80, laterality: 'bilateral' },
      ],
    });
    expect(card.phaseSummary).toEqual({
      phases: [
        { phaseType: 'ONSET', durationSeconds: 0.2, auCount: 1 },
        { phaseType: 'PEAK', durationSeconds: 0.5, auCount: 0 },
      ],
      totalDurationSeconds: 0.7,
    });
    expect(card.performanceSummary).toMatchObject({
      gaze: 'FORWARD',
      jaw: 'RELAXED',
      actingNotes: 'notes',
    });
  });

  it('a STATIC record has no phase summary', () => {
    const card = cardFromRecord(
      draftRecord('u3', draftContent({ mode: 'STATIC', phases: [] })),
      CAPS,
    );
    expect(card.type).toBe('STATIC');
    expect(card.phaseSummary).toBeNull();
  });

  it('maps a Knowledge seed list entry (name only) and a seed detail (no invented intensities)', () => {
    const summary = cardFromBuiltInSummary(
      {
        ref: { scope: 'SYSTEM', id: 'EXP-C01' },
        name: { zh: '强颜欢笑' },
        tier: 't',
        builtIn: true,
      },
      CAPS,
    );
    expect(summary).toMatchObject({
      id: 'EXP-C01',
      scope: 'SYSTEM',
      source: 'knowledge-seed',
      name: '强颜欢笑',
      description: null,
      category: null,
      type: null,
      auSummary: null,
      copyable: true,
      detailLevel: 'summary',
    });
    const detail = cardFromBuiltInDetail(SEED, CAPS);
    expect(detail.description).toBe('a smile over another feeling');
    // Only plain AU codes; "AU6|AU7" is not a single AU and is skipped. No intensity is made up.
    expect(detail.auSummary).toEqual({
      count: 2,
      items: [
        { code: 'AU12', intensityPercent: null, laterality: null },
        { code: 'AU4', intensityPercent: null, laterality: null },
      ],
    });
    expect(detail.phaseSummary).toBeNull();
    expect(detail.tags).toBeNull();
  });
});

describe('card actions are decoupled from FACS navigation', () => {
  const seedCard = cardFromBuiltInSummary(
    { ref: { scope: 'SYSTEM', id: 'EXP-C01' }, name: { en: 'x' }, tier: null, builtIn: true },
    CAPS,
  );
  const userCard = cardFromExpressionRow(expressionRow({ id: 'u9' }), CAPS);

  it('built-in: edit and delete are denied; copy opens the seed for a NEW user draft', () => {
    expect(planCardAction(seedCard, 'edit')).toEqual({ kind: 'denied', reason: 'READ_ONLY' });
    expect(planCardAction(seedCard, 'delete')).toEqual({ kind: 'denied', reason: 'NOT_DELETABLE' });
    expect(planCardAction(seedCard, 'create-copy')).toEqual({
      kind: 'authoring',
      target: { kind: 'builtin', id: 'EXP-C01' },
      intent: 'create-copy',
    });
  });

  it('user: edit opens the real stored expression; delete is planned; copy is not offered', () => {
    expect(planCardAction(userCard, 'edit')).toEqual({
      kind: 'authoring',
      target: { kind: 'user', id: 'u9' },
      intent: 'edit',
    });
    expect(planCardAction(userCard, 'delete')).toEqual({ kind: 'delete', expressionId: 'u9' });
    expect(planCardAction(userCard, 'create-copy')).toEqual({
      kind: 'denied',
      reason: 'NOT_COPYABLE',
    });
  });

  it('user delete is denied when the delete capability is absent', () => {
    const card = cardFromExpressionRow(expressionRow({ id: 'u9' }), {
      supportsBuiltInCopy: true,
      supportsUserDelete: false,
    });
    expect(planCardAction(card, 'delete')).toEqual({ kind: 'denied', reason: 'NOT_DELETABLE' });
  });
});

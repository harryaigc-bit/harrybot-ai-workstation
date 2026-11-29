import { describe, expect, it } from 'vitest';
import { EXPRESSION_PHASE_TYPES, validateExpressionDraftContent } from './expression-authoring';

const au = {
  auNumber: 'AU12',
  intensity: 0.8,
  laterality: 'bilateral',
  weight: null,
  notes: null,
  leftValue: 0.25,
  rightValue: 0.8,
};
const draft = {
  name: 'Contract',
  description: null,
  category: null,
  mode: 'DYNAMIC',
  emotionContext: null,
  narrativeContext: null,
  performanceDescription: null,
  promptDescription: null,
  metadata: null,
  facialRegion: 'MOUTH',
  performance: {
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
  },
  tags: [{ tag: 'test', namespace: 'default' }],
  references: [{ assetId: 'image-id', role: 'FACE_REFERENCE', notes: null }],
  aus: [au],
  phases: EXPRESSION_PHASE_TYPES.map((phaseType) => ({
    phaseType,
    duration: 0.125,
    performanceNote: null,
    aus: [au],
  })),
};
describe('M14 Expression IPC payload', () => {
  it('preserves exact sides, seconds, region, tags and reference ids and removes foreign destinations', () => {
    const result = validateExpressionDraftContent({
      ...draft,
      destination: 'ACTION',
      isBuiltIn: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(draft);
      expect(result.value).not.toHaveProperty('destination');
    }
  });
  it.each([undefined, NaN, -0.1, 1.1])(
    'rejects incomplete or invalid side value %s',
    (rightValue) => {
      expect(validateExpressionDraftContent({ ...draft, aus: [{ ...au, rightValue }] }).ok).toBe(
        false,
      );
    },
  );
  it.each([0, -0.1, NaN, Infinity])('rejects invalid phase duration %s', (duration) => {
    expect(
      validateExpressionDraftContent({ ...draft, phases: [{ ...draft.phases[0], duration }] }).ok,
    ).toBe(false);
  });
  it('rejects duplicate tags and filesystem media paths', () => {
    expect(
      validateExpressionDraftContent({ ...draft, tags: [...draft.tags, ...draft.tags] }).ok,
    ).toBe(false);
    expect(
      validateExpressionDraftContent({
        ...draft,
        references: [{ ...draft.references[0], assetId: 'D:/private/image.png' }],
      }).ok,
    ).toBe(false);
  });
});

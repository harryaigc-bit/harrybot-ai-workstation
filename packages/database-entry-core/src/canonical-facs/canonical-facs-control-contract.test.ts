import { describe, expect, it } from 'vitest';
import {
  CANONICAL_FACS_BASIS_SHAPE_KEY,
  CANONICAL_FACS_INTENSITY_CONTRACT,
  CANONICAL_FACS_MORPH_WEIGHT_CONTRACT,
  deriveCanonicalFACSControlId,
  deriveProjectControlId,
  getCanonicalFACSControlShapeKeyName,
  getCanonicalFACSControlMorphTargetName,
  getCorrectiveShapeKeyName,
} from './canonical-facs-control-contract';
import { validateCanonicalFACSControlCatalog } from './canonical-facs-control-validator';
import type { CanonicalFACSControlRecord } from './canonical-facs-control-contract';

const VERIFIED_SOURCE = {
  sourceId: 'fixture-facs-2002',
  reference: 'TEST FIXTURE ONLY — never production provenance',
  verificationStatus: 'VERIFIED',
  verifiedBy: 'test fixture',
  verifiedAt: '2026-10-01',
} as const;

function au12(side: 'LEFT' | 'RIGHT' | 'BILATERAL'): CanonicalFACSControlRecord {
  const suffix = { LEFT: 'L', RIGHT: 'R', BILATERAL: 'B' }[side];
  return {
    canonicalId: `AU12_${suffix}`,
    displayName: `AU12 Lip Corner Puller ${side}`,
    baseAu: 'AU12',
    side,
    region: 'MOUTH',
    description: 'Fixture description for a Canonical FACS control.',
    neutralIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.neutralIntensity,
    defaultIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.defaultIntensity,
    minIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.minIntensity,
    maxIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.maxIntensity,
    supportsContinuousInterpolation: true,
    supportsIndependentSides: true,
    isBilateral: side === 'BILATERAL',
    isCanonical: true,
    controlClass: 'FACS',
    source: VERIFIED_SOURCE,
  };
}

function jawAux(): CanonicalFACSControlRecord {
  return {
    canonicalId: 'AUX_JAW_OPEN_C',
    displayName: 'Jaw Open',
    baseAu: null,
    side: 'CENTER',
    region: 'JAW',
    description: 'Project-level jaw control fixture.',
    neutralIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.neutralIntensity,
    defaultIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.defaultIntensity,
    minIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.minIntensity,
    maxIntensity: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT.maxIntensity,
    supportsContinuousInterpolation: true,
    supportsIndependentSides: false,
    isBilateral: false,
    isCanonical: false,
    controlClass: 'AUX',
    source: {
      sourceId: 'hairuibo-expression-schema',
      reference: 'Project expression schema fixture.',
      verificationStatus: 'VERIFIED',
      verifiedBy: 'project audit',
      verifiedAt: '2026-10-01',
    },
  };
}

describe('Canonical FACS control contract', () => {
  it('accepts unilateral-only AU46 pairs and rejects a fabricated bilateral AU46', () => {
    const wink = (side: 'LEFT' | 'RIGHT' | 'BILATERAL'): CanonicalFACSControlRecord => ({
      ...au12(side),
      canonicalId: deriveCanonicalFACSControlId('AU46', side),
      baseAu: 'AU46',
      region: 'EYE',
    });
    expect(validateCanonicalFACSControlCatalog([wink('LEFT'), wink('RIGHT')]).valid).toBe(true);
    expect(
      validateCanonicalFACSControlCatalog([wink('LEFT'), wink('RIGHT'), wink('BILATERAL')]).valid,
    ).toBe(false);
    expect(validateCanonicalFACSControlCatalog([wink('LEFT')]).valid).toBe(false);
  });
  it('keeps official FACS intensity ordinal and separate from project morph weights', () => {
    expect(CANONICAL_FACS_INTENSITY_CONTRACT).toEqual({
      neutralScore: 'AU0',
      neutralMeaning: 'No detectable action; recorded as a separate baseline score.',
      levels: ['A', 'B', 'C', 'D', 'E'],
      scoringType: 'ORDINAL',
      continuousInterpolation: false,
      criteria: 'CONTROL_AND_COMBINATION_SPECIFIC',
    });
    expect(CANONICAL_FACS_MORPH_WEIGHT_CONTRACT).toEqual({
      neutralIntensity: 0,
      minIntensity: 0,
      maxIntensity: 1,
      defaultIntensity: 0.5,
      supportsContinuousInterpolation: true,
    });
  });

  it('rejects an empty catalog as unverified rather than treating it as a finished standard', () => {
    const report = validateCanonicalFACSControlCatalog([]);

    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toContain('CATALOG_EMPTY');
  });

  it('accepts a verified left/right/bilateral AU pair and separately classified AUX control', () => {
    const report = validateCanonicalFACSControlCatalog([
      au12('LEFT'),
      au12('RIGHT'),
      au12('BILATERAL'),
      jawAux(),
    ]);

    expect(report.valid).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it('rejects a missing left/right partner and a missing bilateral control', () => {
    const report = validateCanonicalFACSControlCatalog([au12('LEFT')]);

    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toContain('LEFT_RIGHT_PAIR_REQUIRED');
    expect(report.issues.map((issue) => issue.code)).toContain('BILATERAL_CONTROL_REQUIRED');
  });

  it('rejects duplicate IDs, inconsistent AU definitions, and noncanonical IDs', () => {
    const right = au12('RIGHT');
    const report = validateCanonicalFACSControlCatalog([
      au12('LEFT'),
      { ...right, canonicalId: 'AU12_L' },
      { ...au12('BILATERAL'), region: 'EYE' },
    ]);

    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'CANONICAL_ID_DUPLICATE',
        'CANONICAL_ID_SIDE_MISMATCH',
        'CONTROL_DEFINITION_INCONSISTENT',
      ]),
    );
  });

  it('rejects invalid side/region values, intensity ranges, missing descriptions and unverified FACS provenance', () => {
    const report = validateCanonicalFACSControlCatalog([
      {
        ...au12('LEFT'),
        side: 'BOTH',
        region: 'LOWER_FACE',
        defaultIntensity: 1.2,
        minIntensity: 1,
        maxIntensity: 0,
        description: '',
        source: {
          ...VERIFIED_SOURCE,
          verificationStatus: 'UNVERIFIED',
          verifiedBy: null,
          verifiedAt: null,
        },
      },
    ]);

    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'SIDE_INVALID',
        'REGION_INVALID',
        'INTENSITY_RANGE_INVALID',
        'DESCRIPTION_REQUIRED',
        'FACS_SOURCE_UNVERIFIED',
      ]),
    );
  });

  it('keeps generated shape-key and morph names identical to the stable canonical ID', () => {
    const record = au12('LEFT');

    expect(getCanonicalFACSControlShapeKeyName(record)).toBe('AU12_L');
    expect(getCanonicalFACSControlMorphTargetName(record)).toBe('AU12_L');
    expect(CANONICAL_FACS_BASIS_SHAPE_KEY).toBe('Basis');
    expect(deriveCanonicalFACSControlId('AU12', 'RIGHT')).toBe('AU12_R');
    expect(deriveProjectControlId('AUX', 'EYE_LOOK', 'LEFT')).toBe('AUX_EYE_LOOK_L');
    expect(deriveProjectControlId('AUX', 'JAW_OPEN', 'CENTER')).toBe('AUX_JAW_OPEN_C');
    expect(deriveProjectControlId('CUSTOM', 'SMILE', 'BILATERAL')).toBe('CUSTOM_SMILE_B');
  });

  it('derives corrective names from sorted stable trigger IDs and side, never display text', () => {
    expect(getCorrectiveShapeKeyName(['AU12_R', 'AU6_B'], 'LEFT')).toBe('CORR_AU12_R_AU6_B_L');
    expect(getCorrectiveShapeKeyName(['AU6_B', 'AU12_R'], 'LEFT')).toBe('CORR_AU12_R_AU6_B_L');
    expect(getCorrectiveShapeKeyName(['AU12_R', 'AU12_R', 'AU6_B'], 'LEFT')).toBe(
      'CORR_AU12_R_AU6_B_L',
    );
  });
});

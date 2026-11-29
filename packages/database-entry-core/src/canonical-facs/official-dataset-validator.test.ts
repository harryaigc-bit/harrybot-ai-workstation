import { describe, expect, it } from 'vitest';
import {
  CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
  CF01_CANONICAL_FACS_CONTROL_DATASET,
  FACS_2002_ACTION_UNITS,
  FACS_2002_ACTION_DESCRIPTORS,
  FACS_2002_HEAD_EYE_POSITIONS,
} from './production-dataset';
import {
  deriveOfficialFACSShapeKeyNames,
  validateOfficialFACSMorphImplementationContract,
  validateOfficialFACS2002Dataset,
} from './official-dataset-validator';

function requireControl<T extends { officialCode: string }>(
  records: readonly T[],
  officialCode: string,
): T {
  const record = records.find((item) => item.officialCode === officialCode);
  if (!record) throw new Error(`Missing official control: ${officialCode}`);
  return record;
}

describe('verified FACS 2002 source dataset', () => {
  it('validates the page-cited official inventory and counts', () => {
    expect(FACS_2002_ACTION_UNITS).toHaveLength(31);
    expect(FACS_2002_ACTION_DESCRIPTORS).toHaveLength(9);
    expect(FACS_2002_HEAD_EYE_POSITIONS).toHaveLength(14);
    expect(validateOfficialFACS2002Dataset(CF01_CANONICAL_FACS_CONTROL_DATASET)).toEqual({
      valid: true,
      issues: [],
    });
  });

  it('derives left/right/bilateral IDs only for supported AU entries', () => {
    expect(deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_ACTION_UNITS, 'AU12'))).toEqual(
      ['AU12_L', 'AU12_R', 'AU12_B'],
    );
    expect(deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_ACTION_UNITS, 'AU46'))).toEqual(
      [],
    );
    expect(
      deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_HEAD_EYE_POSITIONS, '51')),
    ).toEqual([]);
    expect(
      deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_ACTION_DESCRIPTORS, 'AD30')),
    ).toEqual(['AD30_L', 'AD30_R']);
  });

  it('maps AU43, AU45 and AU46 to only two shared physical eye closure morphs', () => {
    const contract = CF01_FACS_SHARED_CORE_MORPH_CONTRACT;
    const mappings = contract.canonicalMappings;

    expect(contract.physicalMorphs.map((morph) => morph.shapeKeyName)).toEqual([
      'EyeClose_L',
      'EyeClose_R',
    ]);
    expect(mappings).toHaveLength(8);
    expect(
      mappings.filter((mapping) => mapping.coreMorphId === 'CORE_EYE_CLOSE_LEFT'),
    ).toHaveLength(3);
    expect(
      mappings.filter((mapping) => mapping.coreMorphId === 'CORE_EYE_CLOSE_RIGHT'),
    ).toHaveLength(3);
    expect(
      mappings
        .filter((mapping) => mapping.side === 'BILATERAL')
        .map((mapping) => mapping.composedOfMorphIds),
    ).toEqual([
      ['CORE_EYE_CLOSE_LEFT', 'CORE_EYE_CLOSE_RIGHT'],
      ['CORE_EYE_CLOSE_LEFT', 'CORE_EYE_CLOSE_RIGHT'],
    ]);
    expect(
      mappings.some((mapping) => mapping.canonicalId === 'AU46' && mapping.side === 'BILATERAL'),
    ).toBe(false);
    expect(deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_ACTION_UNITS, 'AU43'))).toEqual(
      [],
    );
  });

  it('validates shared Morph references and retains existing per-AU naming outside eye closure', () => {
    expect(
      validateOfficialFACSMorphImplementationContract(
        CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
        FACS_2002_ACTION_UNITS,
      ),
    ).toEqual({ valid: true, issues: [] });
    expect(deriveOfficialFACSShapeKeyNames(requireControl(FACS_2002_ACTION_UNITS, 'AU12'))).toEqual(
      ['AU12_L', 'AU12_R', 'AU12_B'],
    );

    const broken = {
      ...CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
      canonicalMappings: CF01_FACS_SHARED_CORE_MORPH_CONTRACT.canonicalMappings.filter(
        (mapping) => !(mapping.canonicalId === 'AU46' && mapping.side === 'RIGHT'),
      ),
    };
    const result = validateOfficialFACSMorphImplementationContract(broken, FACS_2002_ACTION_UNITS);

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain('SHARED_MORPH_MAPPING_INCOMPLETE');
  });

  it('rejects duplicate official codes and invalid source pages', () => {
    const broken = {
      ...CF01_CANONICAL_FACS_CONTROL_DATASET,
      officialInventory: {
        ...CF01_CANONICAL_FACS_CONTROL_DATASET.officialInventory,
        actionUnits: CF01_CANONICAL_FACS_CONTROL_DATASET.officialInventory.actionUnits.map(
          (item, index) =>
            index === 1
              ? { ...item, officialCode: 'AU1' }
              : index === 2
                ? { ...item, sourcePage: { ...item.sourcePage, pdfPage: 999 } }
                : item,
        ),
      },
    } as unknown as {
      officialInventory: {
        actionUnits: { officialCode: string; sourcePage: { pdfPage: number } }[];
      };
    };

    const result = validateOfficialFACS2002Dataset(broken);
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain('OFFICIAL_CODE_CONFLICT');
    expect(result.issues.map((issue) => issue.code)).toContain('SOURCE_PAGE_INVALID');
  });

  it('rejects numeric or continuous reinterpretation of official A–E scores', () => {
    const broken = {
      ...CF01_CANONICAL_FACS_CONTROL_DATASET,
      intensityContract: {
        ...CF01_CANONICAL_FACS_CONTROL_DATASET.intensityContract,
        continuousInterpolation: true,
      },
    } as unknown as {
      intensityContract: { continuousInterpolation: boolean };
    };

    const result = validateOfficialFACS2002Dataset(broken);
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain(
      'OFFICIAL_INTENSITY_CONTRACT_INVALID',
    );
  });
});

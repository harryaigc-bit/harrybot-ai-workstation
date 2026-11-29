import { CANONICAL_FACS_CONTROL_REGIONS } from './canonical-facs-control-contract';

const CATEGORIES_BY_ARRAY = {
  actionUnits: 'ACTION_UNIT',
  actionDescriptors: 'ACTION_DESCRIPTOR',
  actionUnitCombinations: 'ACTION_UNIT_COMBINATION',
  headEyePositions: 'HEAD_EYE_POSITION',
  headEyeMovements: ['HEAD_EYE_MOVEMENT', 'HEAD_EYE_INTERACTION'],
  scoringSupportCodes: 'SCORING_SUPPORT',
} as const;

const SIDE_SUPPORT = [
  'UNILATERAL_OR_BILATERAL',
  'UNILATERAL_ONLY',
  'DIRECTIONAL_CODE',
  'NOT_SPECIFIED',
  'NOT_APPLICABLE',
] as const;

const INTENSITY_SUPPORT = [
  'A_TO_E_PER_CONTROL',
  'A_TO_E_OPTIONAL',
  'NO_INTENSITY_SCORE',
  'B_TO_E_POSITION_GRADES',
  'MOTION_RECORD_ONLY',
  'BASELINE_COMPARISON',
] as const;

const SHAPE_KEY_NAMING = [
  'SIDE_VARIANTS',
  'DIRECTION_VARIANTS',
  'BASE_ID',
  'SCORING_ONLY',
  'SHARED_CORE_MORPH',
] as const;

const EXPECTED_EYE_CLOSURE_MAPPINGS = [
  'AU43:LEFT',
  'AU43:RIGHT',
  'AU43:BILATERAL',
  'AU45:LEFT',
  'AU45:RIGHT',
  'AU45:BILATERAL',
  'AU46:LEFT',
  'AU46:RIGHT',
] as const;

const EXPECTED_EYE_BEHAVIOR = {
  AU43: {
    behaviorType: 'SUSTAINED_CLOSURE',
    durationSemantics: 'PARTIAL_OR_FULL_CLOSURE_OVER_0_5_SECONDS',
    speedSemantics: 'RELAXED_UPPER_LID_LOWERING',
    holdSemantics: 'SUSTAIN_CLOSURE_FOR_SCORABLE_INTERVAL',
    releaseSemantics: 'REOPEN_WHEN_SUSTAINED_ACTION_ENDS',
    sourcePage: 36,
  },
  AU45: {
    behaviorType: 'BLINK_EVENT',
    durationSemantics: 'RAPID_EVENT; BILATERAL_CLOSURE_AT_MOST_0_5_SECONDS',
    speedSemantics: 'RAPID_CLOSURE_AND_REOPENING',
    holdSemantics: 'NO_PAUSE_AT_CLOSED_POSITION',
    releaseSemantics: 'REOPEN_IMMEDIATELY_AFTER_CLOSURE',
    sourcePage: 39,
  },
  AU46: {
    behaviorType: 'WINK_EVENT',
    durationSemantics: 'UNILATERAL_CLOSURE_UNDER_2_SECONDS',
    speedSemantics: 'UPPER_LID_LOWERING_SLOWER_THAN_BLINK',
    holdSemantics: 'BRIEF_INTENTIONAL_PAUSE_WHILE_CLOSED',
    releaseSemantics: 'REOPEN_AFTER_BRIEF_PAUSE',
    sourcePage: 40,
  },
} as const;

export interface OfficialFACSValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface OfficialFACSValidationResult {
  readonly valid: boolean;
  readonly issues: readonly OfficialFACSValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validPage(value: unknown, pageCount: number): value is Record<string, number> {
  return (
    isRecord(value) &&
    Number.isInteger(value['pdfPage']) &&
    Number.isInteger(value['printedPage']) &&
    (value['pdfPage'] as number) > 0 &&
    (value['pdfPage'] as number) <= pageCount &&
    (value['printedPage'] as number) > 0
  );
}

function expectedCanonicalId(item: Record<string, unknown>): string | null {
  const code = item['officialCode'];
  if (typeof code !== 'string') return null;
  switch (item['category']) {
    case 'ACTION_UNIT':
    case 'ACTION_DESCRIPTOR':
      return code;
    case 'ACTION_UNIT_COMBINATION':
      return code.replaceAll('+', '_PLUS_');
    case 'HEAD_EYE_POSITION':
      return `${item['facialRegion'] === 'HEAD' ? 'HEAD' : 'EYE'}${code}`;
    case 'HEAD_EYE_MOVEMENT':
    case 'HEAD_EYE_INTERACTION':
      return `CODE_${code.replace(/[^A-Z0-9]/g, '_')}`;
    case 'SCORING_SUPPORT':
      return `SCORE_${code.replace(/[^A-Z0-9]/g, '_')}`;
    default:
      return null;
  }
}

export function deriveOfficialFACSShapeKeyNames(input: unknown): string[] {
  if (!isRecord(input)) return [];
  const item = input;
  const id = item['canonicalId'];
  if (typeof id !== 'string') return [];
  switch (item['shapeKeyNaming']) {
    case 'SIDE_VARIANTS':
      if (item['sideSupport'] === 'UNILATERAL_ONLY') return [`${id}_L`, `${id}_R`];
      if (item['sideSupport'] === 'UNILATERAL_OR_BILATERAL') {
        return [`${id}_L`, `${id}_R`, `${id}_B`];
      }
      return [];
    case 'DIRECTION_VARIANTS':
      return item['sideSupport'] === 'DIRECTIONAL_CODE' ? [`${id}_L`, `${id}_R`] : [];
    case 'BASE_ID':
      return [id];
    case 'SCORING_ONLY':
    case 'SHARED_CORE_MORPH':
    default:
      return [];
  }
}

/** Validate the many-to-shared eye Morph implementation contract independently of official facts. */
export function validateOfficialFACSMorphImplementationContract(
  input: unknown,
  officialActionUnits: readonly unknown[],
): OfficialFACSValidationResult {
  const issues: OfficialFACSValidationIssue[] = [];
  const add = (code: string, path: string, message: string): void => {
    issues.push({ code, path, message });
  };
  if (!isRecord(input)) {
    return {
      valid: false,
      issues: [
        {
          code: 'SHARED_MORPH_CONTRACT_MISSING',
          path: 'sharedCoreMorphContract',
          message: 'Shared physical Morph contract must be an object.',
        },
      ],
    };
  }
  if (
    input['contractId'] !== 'CF01_SHARED_EYE_CLOSURE_MORPH_V1' ||
    input['mappingCardinality'] !== 'MANY_CANONICAL_MAPPINGS_TO_SHARED_PHYSICAL_MORPHS' ||
    input['behaviorStoredOnMorph'] !== false ||
    input['runtimeMappingImplemented'] !== false
  ) {
    add(
      'SHARED_MORPH_CONTRACT_INVALID',
      'sharedCoreMorphContract',
      'Shared morph contract identity and geometry/behavior separation must be stable.',
    );
  }

  const morphs = input['physicalMorphs'];
  const morphById = new Map<string, Record<string, unknown>>();
  const morphNames = new Set<string>();
  if (!Array.isArray(morphs) || morphs.length !== 2) {
    add(
      'SHARED_MORPH_PHYSICAL_SET_INVALID',
      'sharedCoreMorphContract.physicalMorphs',
      'Eye closure geometry must define exactly one LEFT and one RIGHT physical Morph.',
    );
  } else {
    morphs.forEach((value, index) => {
      const path = `sharedCoreMorphContract.physicalMorphs[${index}]`;
      if (!isRecord(value)) {
        add('SHARED_MORPH_PHYSICAL_INVALID', path, 'Physical Morph entry must be an object.');
        return;
      }
      const id = value['morphId'];
      const expected =
        id === 'CORE_EYE_CLOSE_LEFT'
          ? { side: 'LEFT', name: 'EyeClose_L' }
          : id === 'CORE_EYE_CLOSE_RIGHT'
            ? { side: 'RIGHT', name: 'EyeClose_R' }
            : null;
      if (
        !expected ||
        morphById.has(String(id)) ||
        value['side'] !== expected.side ||
        value['shapeKeyName'] !== expected.name ||
        value['morphTargetName'] !== expected.name ||
        value['region'] !== 'EYE' ||
        morphNames.has(String(value['morphTargetName']))
      ) {
        add(
          'SHARED_MORPH_PHYSICAL_INVALID',
          path,
          'Physical eye Morph ID, side, unique name, or region is invalid.',
        );
      } else {
        morphById.set(String(id), value);
        morphNames.add(String(value['morphTargetName']));
      }
    });
  }

  const officialByCode = new Map<string, Record<string, unknown>>();
  for (const value of officialActionUnits) {
    if (isRecord(value) && typeof value['officialCode'] === 'string') {
      officialByCode.set(value['officialCode'], value);
    }
  }
  const mappings = input['canonicalMappings'];
  const seenMappings = new Set<string>();
  const coreMorphUseCount = new Map<string, number>();
  if (!Array.isArray(mappings) || mappings.length !== EXPECTED_EYE_CLOSURE_MAPPINGS.length) {
    add(
      'SHARED_MORPH_MAPPING_INCOMPLETE',
      'sharedCoreMorphContract.canonicalMappings',
      'AU43/AU45 require LEFT, RIGHT and BILATERAL mappings; AU46 requires LEFT and RIGHT.',
    );
  }
  if (Array.isArray(mappings)) {
    mappings.forEach((value, index) => {
      const path = `sharedCoreMorphContract.canonicalMappings[${index}]`;
      if (!isRecord(value)) {
        add('SHARED_MORPH_MAPPING_INVALID', path, 'Canonical mapping must be an object.');
        return;
      }
      const code = String(value['officialCode'] ?? '');
      const side = String(value['side'] ?? '');
      const key = `${code}:${side}`;
      if (
        value['canonicalId'] !== code ||
        !['AU43', 'AU45', 'AU46'].includes(code) ||
        !EXPECTED_EYE_CLOSURE_MAPPINGS.includes(
          key as (typeof EXPECTED_EYE_CLOSURE_MAPPINGS)[number],
        ) ||
        seenMappings.has(key)
      ) {
        add(
          'SHARED_MORPH_MAPPING_INVALID',
          path,
          'Canonical ID, official code or side is invalid.',
        );
      }
      seenMappings.add(key);

      const official = officialByCode.get(code);
      const expectedBehavior =
        code === 'AU43'
          ? EXPECTED_EYE_BEHAVIOR.AU43
          : code === 'AU45'
            ? EXPECTED_EYE_BEHAVIOR.AU45
            : code === 'AU46'
              ? EXPECTED_EYE_BEHAVIOR.AU46
              : undefined;
      const page = value['sourcePage'];
      if (
        !official ||
        official['category'] !== 'ACTION_UNIT' ||
        official['canonicalId'] !== value['canonicalId'] ||
        (side === 'BILATERAL' && official['sideSupport'] !== 'UNILATERAL_OR_BILATERAL') ||
        ((side === 'LEFT' || side === 'RIGHT') &&
          official['sideSupport'] !== 'UNILATERAL_OR_BILATERAL' &&
          official['sideSupport'] !== 'UNILATERAL_ONLY')
      ) {
        add(
          'SHARED_MORPH_SIDE_UNSUPPORTED',
          path,
          'Mapping must preserve the official AU identity and documented side support.',
        );
      }
      if (
        !expectedBehavior ||
        value['behaviorType'] !== expectedBehavior.behaviorType ||
        value['durationSemantics'] !== expectedBehavior.durationSemantics ||
        value['speedSemantics'] !== expectedBehavior.speedSemantics ||
        value['holdSemantics'] !== expectedBehavior.holdSemantics ||
        value['releaseSemantics'] !== expectedBehavior.releaseSemantics ||
        !validPage(page, 527) ||
        Number(page['printedPage']) !== expectedBehavior.sourcePage ||
        Number(page['pdfPage']) !== expectedBehavior.sourcePage + 12
      ) {
        add(
          'SHARED_MORPH_BEHAVIOR_INVALID',
          path,
          'Behavior profile or official Manual page does not match the verified contract.',
        );
      }

      const target = value['coreMorphId'];
      if (side === 'BILATERAL') {
        const components = value['composedOfMorphIds'];
        if (
          target !== 'CORE_EYE_CLOSE_BILATERAL' ||
          !Array.isArray(components) ||
          components.length !== 2 ||
          components[0] !== 'CORE_EYE_CLOSE_LEFT' ||
          components[1] !== 'CORE_EYE_CLOSE_RIGHT'
        ) {
          add(
            'SHARED_MORPH_BILATERAL_COMPOSITION_INVALID',
            `${path}.composedOfMorphIds`,
            'Bilateral mappings must compose the left and right core Morphs in stable order.',
          );
        }
        if (Array.isArray(components)) {
          for (const component of components) {
            coreMorphUseCount.set(
              String(component),
              (coreMorphUseCount.get(String(component)) ?? 0) + 1,
            );
          }
        }
      } else {
        const expectedId = side === 'LEFT' ? 'CORE_EYE_CLOSE_LEFT' : 'CORE_EYE_CLOSE_RIGHT';
        if (target !== expectedId || value['composedOfMorphIds'] !== undefined) {
          add(
            'SHARED_MORPH_SIDE_TARGET_INVALID',
            `${path}.coreMorphId`,
            'Unilateral mappings must reference the physical Morph for the same side only.',
          );
        }
        coreMorphUseCount.set(String(target), (coreMorphUseCount.get(String(target)) ?? 0) + 1);
      }
    });
  }
  for (const key of EXPECTED_EYE_CLOSURE_MAPPINGS) {
    if (!seenMappings.has(key)) {
      add(
        'SHARED_MORPH_MAPPING_INCOMPLETE',
        'sharedCoreMorphContract.canonicalMappings',
        `Required Canonical side mapping ${key} is missing.`,
      );
    }
  }
  if (
    coreMorphUseCount.get('CORE_EYE_CLOSE_LEFT') !== 5 ||
    coreMorphUseCount.get('CORE_EYE_CLOSE_RIGHT') !== 5
  ) {
    add(
      'SHARED_MORPH_CARDINALITY_INVALID',
      'sharedCoreMorphContract.canonicalMappings',
      'Each side Morph must be shared by AU43, AU45 and AU46 and used by bilateral AU43/AU45 composition.',
    );
  }

  return { valid: issues.length === 0, issues };
}

/** Validate page-cited official FACS 2002 facts and their derived names. */
export function validateOfficialFACS2002Dataset(input: unknown): OfficialFACSValidationResult {
  const issues: OfficialFACSValidationIssue[] = [];
  const add = (code: string, path: string, message: string): void => {
    issues.push({ code, path, message });
  };
  if (!isRecord(input)) {
    return {
      valid: false,
      issues: [{ code: 'DATASET_INVALID', path: '', message: 'Dataset must be an object.' }],
    };
  }

  if (
    input['datasetId'] !== 'CF01' ||
    input['standard'] !== 'FACS' ||
    input['referenceEdition'] !== '2002'
  ) {
    add('DATASET_IDENTITY_INVALID', '', 'Dataset identity must be CF01 / FACS / 2002.');
  }
  if (input['status'] !== 'VERIFIED') {
    add('DATASET_NOT_VERIFIED', 'status', 'The official inventory must be marked VERIFIED.');
  }

  const sourceList = input['sourceDocuments'];
  const sources = new Map<string, Record<string, unknown>>();
  if (!Array.isArray(sourceList) || sourceList.length !== 2) {
    add(
      'SOURCE_DOCUMENTS_MISSING',
      'sourceDocuments',
      'Manual and Investigator’s Guide records are required.',
    );
  } else {
    sourceList.forEach((source, index) => {
      const path = `sourceDocuments[${index}]`;
      if (!isRecord(source)) {
        add('SOURCE_INVALID', path, 'Source must be an object.');
        return;
      }
      const sourceId = source['sourceId'];
      if (!nonEmpty(sourceId) || sources.has(sourceId)) {
        add('SOURCE_ID_INVALID', `${path}.sourceId`, 'Source IDs must be nonempty and unique.');
      } else {
        sources.set(sourceId, source);
      }
      if (
        source['verification'] !== 'VERIFIED_LOCAL_OFFICIAL_SOURCE' ||
        source['year'] !== 2002 ||
        !Number.isInteger(source['pageCount']) ||
        !nonEmpty(source['title']) ||
        !nonEmpty(source['coverLabel']) ||
        !nonEmpty(source['path']) ||
        !/^[a-f0-9]{64}$/.test(String(source['sha256'] ?? '')) ||
        !Array.isArray(source['authors']) ||
        source['authors'].length !== 3
      ) {
        add(
          'SOURCE_IDENTITY_INVALID',
          path,
          'Source identity, 2002 date, page count, authors, or SHA256 is invalid.',
        );
      }
      const expectedAuthors = ['Paul Ekman', 'Wallace V. Friesen', 'Joseph C. Hager'];
      if (
        Array.isArray(source['authors']) &&
        source['authors'].join('|') !== expectedAuthors.join('|')
      ) {
        add(
          'SOURCE_AUTHORS_INVALID',
          `${path}.authors`,
          'Authors must match the locally verified official documents.',
        );
      }
    });
  }
  if (!sources.has('FACS_2002_MANUAL') || !sources.has('FACS_2002_INVESTIGATORS_GUIDE')) {
    add(
      'OFFICIAL_SOURCE_REQUIRED',
      'sourceDocuments',
      'Both verified local official documents must be registered.',
    );
  }

  const inventory = input['officialInventory'];
  if (!isRecord(inventory)) {
    add('INVENTORY_MISSING', 'officialInventory', 'Official inventory is required.');
    return { valid: issues.length === 0, issues };
  }

  const canonicalIds = new Set<string>();
  const officialCodes = new Set<string>();
  const shapeNames = new Set<string>();
  const morphNames = new Set<string>();
  let totalItems = 0;

  for (const [arrayName, expectedCategory] of Object.entries(CATEGORIES_BY_ARRAY)) {
    const entries = inventory[arrayName];
    if (!Array.isArray(entries) || entries.length === 0) {
      add(
        'INVENTORY_SECTION_EMPTY',
        `officialInventory.${arrayName}`,
        'Required inventory section must be nonempty.',
      );
      continue;
    }
    entries.forEach((value: unknown, index: number) => {
      totalItems += 1;
      const path = `officialInventory.${arrayName}[${index}]`;
      if (!isRecord(value)) {
        add('ITEM_INVALID', path, 'Inventory entry must be an object.');
        return;
      }

      const id = value['canonicalId'];
      const code = value['officialCode'];
      const category = value['category'];
      const sourceId = value['sourceDocument'];
      if (!nonEmpty(id) || canonicalIds.has(id)) {
        add(
          'CANONICAL_ID_INVALID',
          `${path}.canonicalId`,
          'canonicalId must be nonempty and unique.',
        );
      } else {
        canonicalIds.add(id);
      }
      if (nonEmpty(id) && id !== expectedCanonicalId(value)) {
        add(
          'CANONICAL_ID_DERIVATION_INVALID',
          `${path}.canonicalId`,
          'canonicalId must derive from the frozen officialCode and category.',
        );
      }
      if (!nonEmpty(code) || officialCodes.has(code)) {
        add(
          'OFFICIAL_CODE_CONFLICT',
          `${path}.officialCode`,
          'officialCode must be nonempty and unique.',
        );
      } else {
        officialCodes.add(code);
      }
      if (!nonEmpty(value['officialName']) || !nonEmpty(value['summary'])) {
        add('ITEM_DESCRIPTION_REQUIRED', path, 'Official name and concise summary are required.');
      }
      const categoryAllowed = Array.isArray(expectedCategory)
        ? expectedCategory.includes(category as never)
        : category === expectedCategory;
      if (!categoryAllowed || value['controlClass'] !== 'FACS') {
        add(
          'ITEM_CLASS_INVALID',
          `${path}.category`,
          'Official inventory entries must have the expected FACS category.',
        );
      }
      if (!SIDE_SUPPORT.includes(value['sideSupport'] as (typeof SIDE_SUPPORT)[number])) {
        add(
          'SIDE_SUPPORT_INVALID',
          `${path}.sideSupport`,
          'sideSupport is not a recognized official-evidence state.',
        );
      }
      if (
        !INTENSITY_SUPPORT.includes(value['intensitySupport'] as (typeof INTENSITY_SUPPORT)[number])
      ) {
        add(
          'INTENSITY_SUPPORT_INVALID',
          `${path}.intensitySupport`,
          'intensitySupport is not a recognized official-evidence state.',
        );
      }
      if (!CANONICAL_FACS_CONTROL_REGIONS.includes(value['facialRegion'] as never)) {
        add(
          'REGION_INVALID',
          `${path}.facialRegion`,
          'facialRegion must use the normalized project region vocabulary.',
        );
      }
      if (value['sourceDocument'] !== 'FACS_2002_MANUAL' || !sources.has(String(sourceId))) {
        add(
          'ITEM_SOURCE_INVALID',
          `${path}.sourceDocument`,
          'Inventory fact must cite a registered official source.',
        );
      }
      const source = sources.get(String(sourceId));
      const pageCount = Number(source?.['pageCount'] ?? 0);
      const sourcePage = value['sourcePage'];
      if (!validPage(sourcePage, pageCount)) {
        add(
          'SOURCE_PAGE_INVALID',
          `${path}.sourcePage`,
          'sourcePage must point to a valid physical and printed page.',
        );
      } else if (
        sourceId === 'FACS_2002_MANUAL' &&
        Number(sourcePage['pdfPage']) !== Number(sourcePage['printedPage']) + 12
      ) {
        add(
          'SOURCE_PAGE_MISMATCH',
          `${path}.sourcePage`,
          'Manual PDF/printed page offset must match this verified copy.',
        );
      }
      const intensityPage = value['intensitySourcePage'];
      if (intensityPage !== null && !validPage(intensityPage, pageCount)) {
        add(
          'INTENSITY_PAGE_INVALID',
          `${path}.intensitySourcePage`,
          'Intensity evidence page must be valid or null.',
        );
      } else if (
        intensityPage !== null &&
        sourceId === 'FACS_2002_MANUAL' &&
        Number(intensityPage['pdfPage']) !== Number(intensityPage['printedPage']) + 12
      ) {
        add(
          'INTENSITY_PAGE_MISMATCH',
          `${path}.intensitySourcePage`,
          'Manual PDF/printed intensity page offset is invalid.',
        );
      }
      if (
        value['category'] !== 'SCORING_SUPPORT' &&
        (value['intensitySupport'] === 'A_TO_E_PER_CONTROL' ||
          value['intensitySupport'] === 'A_TO_E_OPTIONAL' ||
          value['intensitySupport'] === 'NO_INTENSITY_SCORE' ||
          value['intensitySupport'] === 'B_TO_E_POSITION_GRADES') &&
        intensityPage === null
      ) {
        add(
          'INTENSITY_EVIDENCE_PAGE_REQUIRED',
          `${path}.intensitySourcePage`,
          'Intensity rule requires an evidence page.',
        );
      }
      if (
        !SHAPE_KEY_NAMING.includes(value['shapeKeyNaming'] as (typeof SHAPE_KEY_NAMING)[number])
      ) {
        add(
          'SHAPE_KEY_RULE_INVALID',
          `${path}.shapeKeyNaming`,
          'Shape-key naming policy is invalid.',
        );
      }
      if (
        (value['shapeKeyNaming'] === 'SIDE_VARIANTS' &&
          value['sideSupport'] !== 'UNILATERAL_OR_BILATERAL' &&
          value['sideSupport'] !== 'UNILATERAL_ONLY') ||
        (value['shapeKeyNaming'] === 'DIRECTION_VARIANTS' &&
          value['sideSupport'] !== 'DIRECTIONAL_CODE') ||
        (value['shapeKeyNaming'] === 'SCORING_ONLY' &&
          value['category'] !== 'HEAD_EYE_POSITION' &&
          value['category'] !== 'HEAD_EYE_MOVEMENT' &&
          value['category'] !== 'HEAD_EYE_INTERACTION' &&
          value['category'] !== 'SCORING_SUPPORT') ||
        (value['shapeKeyNaming'] === 'SHARED_CORE_MORPH' &&
          (value['category'] !== 'ACTION_UNIT' ||
            !['AU43', 'AU45', 'AU46'].includes(String(value['officialCode']))))
      ) {
        add(
          'SHAPE_KEY_SUPPORT_MISMATCH',
          `${path}.shapeKeyNaming`,
          'Shape-key expansion must agree with documented side/direction support and item category.',
        );
      }

      const names = deriveOfficialFACSShapeKeyNames(value);
      for (const name of names) {
        if (shapeNames.has(name))
          add(
            'SHAPE_KEY_NAME_CONFLICT',
            `${path}.shapeKeyNaming`,
            `Duplicate derived Shape Key name ${name}.`,
          );
        shapeNames.add(name);
        if (morphNames.has(name))
          add(
            'MORPH_TARGET_NAME_CONFLICT',
            `${path}.shapeKeyNaming`,
            `Duplicate derived Morph Target name ${name}.`,
          );
        morphNames.add(name);
      }
    });
  }

  const expectedCounts = {
    verifiedActionUnits: (inventory['actionUnits'] as unknown[] | undefined)?.length,
    verifiedActionDescriptors: (inventory['actionDescriptors'] as unknown[] | undefined)?.length,
    officialActionUnitCombinationsRecorded: (
      inventory['actionUnitCombinations'] as unknown[] | undefined
    )?.length,
    headEyePositions: (inventory['headEyePositions'] as unknown[] | undefined)?.length,
    headEyeMovementAndInteractionCodes: (inventory['headEyeMovements'] as unknown[] | undefined)
      ?.length,
    scoringSupportCodes: (inventory['scoringSupportCodes'] as unknown[] | undefined)?.length,
  };
  if (!isRecord(input['auditCounts'])) {
    add('AUDIT_COUNTS_MISSING', 'auditCounts', 'Audit counts are required.');
  } else {
    for (const [key, count] of Object.entries(expectedCounts)) {
      if (input['auditCounts'][key] !== count) {
        add(
          'AUDIT_COUNT_MISMATCH',
          `auditCounts.${key}`,
          'Count must match the machine-readable inventory.',
        );
      }
    }
    const auxCount =
      isRecord(input['projectClassification']) &&
      Array.isArray(input['projectClassification']['auxiliaryFamilies'])
        ? input['projectClassification']['auxiliaryFamilies'].length
        : null;
    if (input['auditCounts']['auxiliaryControlFamilies'] !== auxCount) {
      add(
        'AUDIT_COUNT_MISMATCH',
        'auditCounts.auxiliaryControlFamilies',
        'AUX count must match project classification.',
      );
    }
    if (input['auditCounts']['productionCustomControlDefinitions'] !== 0) {
      add(
        'AUDIT_COUNT_MISMATCH',
        'auditCounts.productionCustomControlDefinitions',
        'No static production CUSTOM definitions are registered.',
      );
    }
    if (input['auditCounts']['knowledgeOnlyAUBrowserEntries'] !== 32) {
      add(
        'AUDIT_COUNT_MISMATCH',
        'auditCounts.knowledgeOnlyAUBrowserEntries',
        'Nonofficial browser entries must remain excluded.',
      );
    }
  }
  if (totalItems === 0)
    add('INVENTORY_EMPTY', 'officialInventory', 'Inventory must contain official items.');

  const intensity = input['intensityContract'];
  if (
    !isRecord(intensity) ||
    intensity['neutralScore'] !== 'AU0' ||
    intensity['scoringType'] !== 'ORDINAL' ||
    intensity['continuousInterpolation'] !== false ||
    intensity['criteria'] !== 'CONTROL_AND_COMBINATION_SPECIFIC' ||
    !Array.isArray(intensity['levels']) ||
    intensity['levels'].join(',') !== 'A,B,C,D,E'
  ) {
    add(
      'OFFICIAL_INTENSITY_CONTRACT_INVALID',
      'intensityContract',
      'Official intensity must preserve AU0 baseline and ordinal A–E semantics.',
    );
  }
  const naming = input['namingContract'];
  if (
    !isRecord(naming) ||
    naming['basis'] !== 'Basis' ||
    naming['morphTargetName'] !== 'SAME_AS_SHAPE_KEY' ||
    naming['coreEyeClosureMorphPattern'] !== 'EyeClose_<L|R>' ||
    naming['scoringOnlyCodesHaveNoShapeKey'] !== true ||
    naming['runtimeMappingImplemented'] !== false
  ) {
    add(
      'NAMING_CONTRACT_INVALID',
      'namingContract',
      'Naming contract must be stable and must not implement runtime mapping.',
    );
  }
  const sharedMorphContract = validateOfficialFACSMorphImplementationContract(
    input['sharedCoreMorphContract'],
    Array.isArray(inventory['actionUnits']) ? inventory['actionUnits'] : [],
  );
  issues.push(...sharedMorphContract.issues);
  const classification = input['projectClassification'];
  if (!isRecord(classification)) {
    add(
      'PROJECT_CLASSIFICATION_MISSING',
      'projectClassification',
      'AUX and CUSTOM classifications are required.',
    );
  } else {
    const aux = classification['auxiliaryFamilies'];
    if (!Array.isArray(aux) || aux.length === 0) {
      add(
        'AUX_CLASSIFICATION_INVALID',
        'projectClassification.auxiliaryFamilies',
        'AUX families must be listed.',
      );
    } else {
      const auxIds = new Set<string>();
      aux.forEach((entry, index) => {
        const path = `projectClassification.auxiliaryFamilies[${index}]`;
        if (
          !isRecord(entry) ||
          !nonEmpty(entry['canonicalId']) ||
          !nonEmpty(entry['displayName']) ||
          !nonEmpty(entry['sourceFile']) ||
          !nonEmpty(entry['reason']) ||
          entry['controlClass'] !== 'AUX' ||
          !String(entry['canonicalId']).startsWith('AUX_') ||
          auxIds.has(String(entry['canonicalId']))
        ) {
          add(
            'AUX_ENTRY_INVALID',
            path,
            'Each AUX family needs a unique AUX ID, project source, and classification reason.',
          );
        } else {
          auxIds.add(String(entry['canonicalId']));
        }
      });
    }
    const custom = classification['customControls'];
    if (
      !isRecord(custom) ||
      custom['controlClass'] !== 'CUSTOM' ||
      custom['definitionsAvailableAtAudit'] !== false ||
      !nonEmpty(custom['source']) ||
      !nonEmpty(custom['reason'])
    ) {
      add(
        'CUSTOM_CLASSIFICATION_INVALID',
        'projectClassification.customControls',
        'CUSTOM controls must be separated from official FACS and have explicit provenance.',
      );
    }
    const browser = classification['knowledgeOnlyBrowserEntries'];
    if (
      !isRecord(browser) ||
      browser['count'] !== 32 ||
      browser['promotedToOfficialFACS'] !== false
    ) {
      add(
        'KNOWLEDGE_ONLY_PROMOTION_INVALID',
        'projectClassification.knowledgeOnlyBrowserEntries',
        'Secondary knowledge entries must remain outside the official dataset.',
      );
    }
  }
  if (input['databaseInstallPerformed'] !== false) {
    add(
      'READ_ONLY_INSTALL_VIOLATION',
      '',
      'Importing or validating a dataset must not itself install canonical rows.',
    );
  }

  return { valid: issues.length === 0, issues };
}

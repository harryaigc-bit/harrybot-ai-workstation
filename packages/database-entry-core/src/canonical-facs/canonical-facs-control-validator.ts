import {
  CANONICAL_FACS_CONTROL_CLASSES,
  CANONICAL_FACS_CONTROL_ID_PATTERN,
  CANONICAL_FACS_CONTROL_REGIONS,
  deriveCanonicalFACSControlId,
  type CanonicalFACSControlValidationIssue,
  type CanonicalFACSControlValidationResult,
} from './canonical-facs-control-contract';
import {
  isControlSide,
  isNonEmptyString,
  isRecord,
  includesValue,
  registerControlVariant,
  sideSuffix,
  validateIntensity,
  validateSidePairs,
  validateSource,
  type CanonicalFACSControlDefinitionState,
  type CanonicalFACSControlIssueSink,
} from './canonical-facs-control-validation-helpers';

const AU_NUMBER_PATTERN = /^AU[1-9][0-9]*$/;

/** Validate a machine-readable CF01 control catalog without mutating it. */
export function validateCanonicalFACSControlCatalog(
  input: unknown,
): CanonicalFACSControlValidationResult {
  const issues: CanonicalFACSControlValidationIssue[] = [];
  const issue: CanonicalFACSControlIssueSink = (code, path, message) => {
    issues.push({ code, path, message });
  };
  if (!Array.isArray(input)) {
    return {
      valid: false,
      issues: [{ code: 'CATALOG_INVALID', path: '', message: 'Catalog must be an array.' }],
    };
  }
  if (input.length === 0) {
    return {
      valid: false,
      issues: [
        {
          code: 'CATALOG_EMPTY',
          path: 'controls',
          message: 'Catalog must contain at least one verified control.',
        },
      ],
    };
  }

  const ids = new Set<string>();
  const variants = new Map<string, Map<string, number>>();
  const definitions = new Map<string, CanonicalFACSControlDefinitionState>();

  input.forEach((value: unknown, index: number) => {
    const path = `controls[${index}]`;
    if (!isRecord(value)) {
      issue('CONTROL_INVALID', path, 'Control must be an object.');
      return;
    }

    const id = value['canonicalId'];
    const kind = value['controlClass'];
    const side = value['side'];
    const baseAu = value['baseAu'];
    const region = value['region'];
    const source = value['source'];
    if (!isNonEmptyString(id) || !CANONICAL_FACS_CONTROL_ID_PATTERN.test(id)) {
      issue(
        'CANONICAL_ID_INVALID',
        `${path}.canonicalId`,
        'canonicalId is not a stable control ID.',
      );
    } else if (ids.has(id)) {
      issue('CANONICAL_ID_DUPLICATE', `${path}.canonicalId`, `Duplicate canonicalId ${id}.`);
    } else {
      ids.add(id);
    }
    if (!includesValue(CANONICAL_FACS_CONTROL_CLASSES, kind)) {
      issue(
        'CONTROL_CLASS_INVALID',
        `${path}.controlClass`,
        'controlClass must be FACS, AUX, or CUSTOM.',
      );
    }
    if (!isControlSide(side)) {
      issue('SIDE_INVALID', `${path}.side`, 'side must be CENTER, LEFT, RIGHT, or BILATERAL.');
    }
    if (!includesValue(CANONICAL_FACS_CONTROL_REGIONS, region)) {
      issue(
        'REGION_INVALID',
        `${path}.region`,
        'region is not in the canonical region vocabulary.',
      );
    }
    if (!isNonEmptyString(value['displayName'])) {
      issue('DISPLAY_NAME_REQUIRED', `${path}.displayName`, 'displayName must not be empty.');
    }
    if (!isNonEmptyString(value['description'])) {
      issue('DESCRIPTION_REQUIRED', `${path}.description`, 'description must not be empty.');
    }
    if (value['isBilateral'] !== (side === 'BILATERAL')) {
      issue(
        'BILATERAL_FLAG_MISMATCH',
        `${path}.isBilateral`,
        'isBilateral must match the BILATERAL side.',
      );
    }

    if (kind === 'FACS') {
      validateFACSControl(
        value,
        path,
        id,
        side,
        baseAu,
        region,
        source,
        variants,
        definitions,
        issue,
      );
    } else if (kind === 'AUX' || kind === 'CUSTOM') {
      validateProjectControl(
        value,
        path,
        id,
        kind,
        side,
        baseAu,
        region,
        variants,
        definitions,
        issue,
      );
    }

    validateIntensity(value, path, issue);
    if (typeof value['supportsIndependentSides'] !== 'boolean') {
      issue(
        'SIDE_CAPABILITY_INVALID',
        `${path}.supportsIndependentSides`,
        'supportsIndependentSides must be explicit.',
      );
    }
    if (typeof value['supportsContinuousInterpolation'] !== 'boolean') {
      issue(
        'INTERPOLATION_CONTRACT_INVALID',
        `${path}.supportsContinuousInterpolation`,
        'Interpolation support must be explicit.',
      );
    } else if (kind === 'FACS' && value['supportsContinuousInterpolation'] !== true) {
      issue(
        'INTERPOLATION_CONTRACT_INVALID',
        `${path}.supportsContinuousInterpolation`,
        'FACS morph controls must support continuous interpolation.',
      );
    }
    validateSource(source, path, kind === 'FACS', issue);
  });

  validateSidePairs(variants, definitions, issue);
  return { valid: issues.length === 0, issues };
}

function validateFACSControl(
  value: Record<string, unknown>,
  path: string,
  id: unknown,
  side: unknown,
  baseAu: unknown,
  region: unknown,
  source: unknown,
  variants: Map<string, Map<string, number>>,
  definitions: Map<string, CanonicalFACSControlDefinitionState>,
  issue: CanonicalFACSControlIssueSink,
): void {
  if (typeof baseAu !== 'string' || !AU_NUMBER_PATTERN.test(baseAu)) {
    issue('BASE_AU_INVALID', `${path}.baseAu`, 'FACS controls require a canonical AU<n> baseAu.');
  } else if (isControlSide(side)) {
    const expectedId = deriveCanonicalFACSControlId(baseAu, side);
    if (id !== expectedId) {
      issue(
        'CANONICAL_ID_SIDE_MISMATCH',
        `${path}.canonicalId`,
        `Expected ${expectedId} for ${baseAu}/${side}.`,
      );
    }
    registerControlVariant(
      baseAu,
      side,
      region,
      value['supportsIndependentSides'],
      variants,
      definitions,
      issue,
    );
  }
  if (value['isCanonical'] !== true) {
    issue('CANONICAL_CLASS_MISMATCH', `${path}.isCanonical`, 'FACS controls must be canonical.');
  }
  if (!isRecord(source) || source['verificationStatus'] !== 'VERIFIED') {
    issue(
      'FACS_SOURCE_UNVERIFIED',
      `${path}.source`,
      'Formal FACS records require verified provenance.',
    );
  }
}

function validateProjectControl(
  value: Record<string, unknown>,
  path: string,
  id: unknown,
  kind: 'AUX' | 'CUSTOM',
  side: unknown,
  baseAu: unknown,
  region: unknown,
  variants: Map<string, Map<string, number>>,
  definitions: Map<string, CanonicalFACSControlDefinitionState>,
  issue: CanonicalFACSControlIssueSink,
): void {
  if (baseAu !== null) {
    issue(
      'BASE_AU_NOT_ALLOWED',
      `${path}.baseAu`,
      'AUX and CUSTOM controls must set baseAu to null.',
    );
  }
  if (value['isCanonical'] !== false) {
    issue(
      'CANONICAL_CLASS_MISMATCH',
      `${path}.isCanonical`,
      'AUX and CUSTOM controls are not Canonical FACS.',
    );
  }
  const prefix = kind === 'AUX' ? 'AUX_' : 'CUSTOM_';
  if (typeof id === 'string' && !id.startsWith(prefix)) {
    issue(
      'CANONICAL_ID_CLASS_MISMATCH',
      `${path}.canonicalId`,
      `${kind} IDs must start with ${prefix}.`,
    );
  }
  if (isControlSide(side) && typeof id === 'string') {
    if (!id.endsWith(`_${sideSuffix(side)}`)) {
      issue('CANONICAL_ID_SIDE_MISMATCH', `${path}.canonicalId`, `ID suffix must match ${side}.`);
    }
    registerControlVariant(
      id.slice(0, id.lastIndexOf('_')),
      side,
      region,
      value['supportsIndependentSides'],
      variants,
      definitions,
      issue,
    );
  }
}

export const CANONICAL_FACS_CONTROL_SIDES = ['CENTER', 'LEFT', 'RIGHT', 'BILATERAL'] as const;
export type CanonicalFACSControlSide = (typeof CANONICAL_FACS_CONTROL_SIDES)[number];

export const CANONICAL_FACS_CONTROL_REGIONS = [
  'BROW',
  'EYE',
  'NOSE',
  'CHEEK',
  'MOUTH',
  'CHIN',
  'JAW',
  'NECK',
  'HEAD',
  'MULTI_REGION',
] as const;
export type CanonicalFACSControlRegion = (typeof CANONICAL_FACS_CONTROL_REGIONS)[number];

export const CANONICAL_FACS_CONTROL_CLASSES = ['FACS', 'AUX', 'CUSTOM'] as const;
export type CanonicalFACSControlClass = (typeof CANONICAL_FACS_CONTROL_CLASSES)[number];

export const CANONICAL_FACS_INTENSITY_CONTRACT = {
  neutralScore: 'AU0',
  neutralMeaning: 'No detectable action; recorded as a separate baseline score.',
  levels: ['A', 'B', 'C', 'D', 'E'] as const,
  scoringType: 'ORDINAL' as const,
  continuousInterpolation: false,
  criteria: 'CONTROL_AND_COMBINATION_SPECIFIC' as const,
} as const;

/** Project morph weights are separate from official FACS observer scores. */
export const CANONICAL_FACS_MORPH_WEIGHT_CONTRACT = {
  neutralIntensity: 0,
  minIntensity: 0,
  maxIntensity: 1,
  defaultIntensity: 0.5,
  supportsContinuousInterpolation: true,
} as const;

export const CANONICAL_FACS_BASIS_SHAPE_KEY = 'Basis';
export const CANONICAL_FACS_CORRECTIVE_PREFIX = 'CORR';
export const CANONICAL_FACS_CONTROL_ID_PATTERN =
  /^(?:(?:AU|AD)[1-9][0-9]*|AUX_[A-Z0-9]+(?:_[A-Z0-9]+)*|CUSTOM_[A-Z0-9]+(?:_[A-Z0-9]+)*)_(?:C|L|R|B)$/;
export const CANONICAL_FACS_SOURCE_VERIFICATION_STATUSES = ['UNVERIFIED', 'VERIFIED'] as const;
export type CanonicalFACSSourceVerificationStatus =
  (typeof CANONICAL_FACS_SOURCE_VERIFICATION_STATUSES)[number];

export interface CanonicalFACSControlSource {
  readonly sourceId: string;
  readonly reference: string;
  readonly verificationStatus: CanonicalFACSSourceVerificationStatus;
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
}

/**
 * One future side-specific morph control. Its numeric intensity fields are
 * project morph weights, not the official ordinal A–E observer score.
 */
export interface CanonicalFACSControlRecord {
  readonly canonicalId: string;
  readonly displayName: string;
  readonly baseAu: string | null;
  readonly side: CanonicalFACSControlSide;
  readonly region: CanonicalFACSControlRegion;
  readonly description: string;
  readonly neutralIntensity: number;
  readonly defaultIntensity: number;
  readonly minIntensity: number;
  readonly maxIntensity: number;
  readonly supportsContinuousInterpolation: boolean;
  readonly supportsIndependentSides: boolean;
  readonly isBilateral: boolean;
  readonly isCanonical: boolean;
  readonly controlClass: CanonicalFACSControlClass;
  readonly source: CanonicalFACSControlSource;
}

export interface CanonicalFACSControlValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface CanonicalFACSControlValidationResult {
  readonly valid: boolean;
  readonly issues: readonly CanonicalFACSControlValidationIssue[];
}

function sideSuffix(side: CanonicalFACSControlSide): string {
  switch (side) {
    case 'CENTER':
      return 'C';
    case 'LEFT':
      return 'L';
    case 'RIGHT':
      return 'R';
    case 'BILATERAL':
      return 'B';
  }
}

export function deriveCanonicalFACSControlId(
  baseAu: string,
  side: CanonicalFACSControlSide,
): string {
  return `${baseAu}_${sideSuffix(side)}`;
}

/** The token is a frozen project ID, never a display-name slug. */
export function deriveProjectControlId(
  controlClass: 'AUX' | 'CUSTOM',
  stableControlToken: string,
  side: CanonicalFACSControlSide,
): string {
  return `${controlClass}_${stableControlToken}_${sideSuffix(side)}`;
}

/** Shape Key and morph names are the stable IDs; display labels are never identifiers. */
export function getCanonicalFACSControlShapeKeyName(
  record: Pick<CanonicalFACSControlRecord, 'canonicalId'>,
): string {
  return record.canonicalId;
}

export function getCanonicalFACSControlMorphTargetName(
  record: Pick<CanonicalFACSControlRecord, 'canonicalId'>,
): string {
  return record.canonicalId;
}

/** Corrective names are order-independent and contain only stable trigger IDs. */
export function getCorrectiveShapeKeyName(
  triggerCanonicalIds: readonly [string, ...string[]],
  side: CanonicalFACSControlSide,
): string {
  const sortedIds = [...new Set(triggerCanonicalIds)].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `${CANONICAL_FACS_CORRECTIVE_PREFIX}_${sortedIds.join('_')}_${sideSuffix(side)}`;
}

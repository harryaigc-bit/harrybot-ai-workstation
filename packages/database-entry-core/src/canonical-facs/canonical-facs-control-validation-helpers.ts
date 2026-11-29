import { FACS_2002_ACTION_UNITS } from './production-dataset';
import {
  CANONICAL_FACS_CONTROL_SIDES,
  CANONICAL_FACS_MORPH_WEIGHT_CONTRACT,
  CANONICAL_FACS_SOURCE_VERIFICATION_STATUSES,
  type CanonicalFACSControlSide,
} from './canonical-facs-control-contract';

export type CanonicalFACSControlIssueSink = (code: string, path: string, message: string) => void;

export interface CanonicalFACSControlDefinitionState {
  readonly region: unknown;
  readonly independent: unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function includesValue<TValue extends string>(
  values: readonly TValue[],
  value: unknown,
): value is TValue {
  return values.some((candidate) => candidate === value);
}

export function isControlSide(value: unknown): value is CanonicalFACSControlSide {
  return includesValue(CANONICAL_FACS_CONTROL_SIDES, value);
}

export function sideSuffix(side: CanonicalFACSControlSide): string {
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

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function registerControlVariant(
  groupId: string,
  side: CanonicalFACSControlSide,
  region: unknown,
  independent: unknown,
  variants: Map<string, Map<string, number>>,
  definitions: Map<string, CanonicalFACSControlDefinitionState>,
  issue: CanonicalFACSControlIssueSink,
): void {
  const sideCounts = variants.get(groupId) ?? new Map<string, number>();
  sideCounts.set(side, (sideCounts.get(side) ?? 0) + 1);
  variants.set(groupId, sideCounts);

  const definition = definitions.get(groupId);
  if (definition === undefined) {
    definitions.set(groupId, { region, independent });
  } else if (definition.region !== region || definition.independent !== independent) {
    issue(
      'CONTROL_DEFINITION_INCONSISTENT',
      `controls.${groupId}`,
      `${groupId} variants must share region and side capability.`,
    );
  }
}

export function validateIntensity(
  value: Record<string, unknown>,
  path: string,
  issue: CanonicalFACSControlIssueSink,
): void {
  const standard = CANONICAL_FACS_MORPH_WEIGHT_CONTRACT;
  const min = value['minIntensity'];
  const max = value['maxIntensity'];
  const initial = value['defaultIntensity'];
  const neutral = value['neutralIntensity'];
  if (
    !isFiniteNumber(min) ||
    !isFiniteNumber(max) ||
    !isFiniteNumber(initial) ||
    !isFiniteNumber(neutral) ||
    min !== standard.minIntensity ||
    max !== standard.maxIntensity ||
    initial !== standard.defaultIntensity ||
    neutral !== standard.neutralIntensity
  ) {
    issue(
      'INTENSITY_RANGE_INVALID',
      path,
      'Project morph weights must follow the 0–1 weight contract and defaults.',
    );
  }
}

export function validateSource(
  source: unknown,
  path: string,
  isFACS: boolean,
  issue: CanonicalFACSControlIssueSink,
): void {
  if (
    !isRecord(source) ||
    !isNonEmptyString(source['sourceId']) ||
    !isNonEmptyString(source['reference'])
  ) {
    issue('SOURCE_REQUIRED', `${path}.source`, 'Every control requires a source ID and reference.');
    return;
  }
  const status = source['verificationStatus'];
  if (!includesValue(CANONICAL_FACS_SOURCE_VERIFICATION_STATUSES, status)) {
    issue(
      'SOURCE_STATUS_INVALID',
      `${path}.source.verificationStatus`,
      'Source verification status is invalid.',
    );
  } else if (status === 'VERIFIED') {
    if (!isNonEmptyString(source['verifiedBy'])) {
      issue(
        'SOURCE_VERIFIER_REQUIRED',
        `${path}.source.verifiedBy`,
        'VERIFIED sources require verifiedBy.',
      );
    }
    if (!isIsoDate(source['verifiedAt'])) {
      issue(
        'SOURCE_DATE_INVALID',
        `${path}.source.verifiedAt`,
        'verifiedAt must be a valid YYYY-MM-DD date.',
      );
    }
  } else if (source['verifiedBy'] !== null || source['verifiedAt'] !== null) {
    issue(
      'UNVERIFIED_SOURCE_METADATA_INVALID',
      `${path}.source`,
      'UNVERIFIED sources must not claim a verifier or date.',
    );
  }
  if (isFACS && status !== 'VERIFIED') {
    issue(
      'FACS_SOURCE_UNVERIFIED',
      `${path}.source`,
      'Formal FACS records require verified provenance.',
    );
  }
}

export function validateSidePairs(
  variants: ReadonlyMap<string, ReadonlyMap<string, number>>,
  definitions: ReadonlyMap<string, CanonicalFACSControlDefinitionState>,
  issue: CanonicalFACSControlIssueSink,
): void {
  for (const [groupId, sideCounts] of variants) {
    const hasLeft = (sideCounts.get('LEFT') ?? 0) > 0;
    const hasRight = (sideCounts.get('RIGHT') ?? 0) > 0;
    const hasBilateral = (sideCounts.get('BILATERAL') ?? 0) > 0;
    const unilateralOnly =
      FACS_2002_ACTION_UNITS.find((au) => au.canonicalId === groupId)?.sideSupport ===
      'UNILATERAL_ONLY';
    if (unilateralOnly && (hasBilateral || (sideCounts.get('CENTER') ?? 0) > 0)) {
      issue('SIDE_UNSUPPORTED', `controls.${groupId}`, `${groupId} supports LEFT and RIGHT only.`);
    }
    if (hasLeft !== hasRight) {
      issue(
        'LEFT_RIGHT_PAIR_REQUIRED',
        `controls.${groupId}`,
        `${groupId} must define both LEFT and RIGHT or neither.`,
      );
    }
    if (hasLeft && !hasBilateral && !unilateralOnly) {
      issue(
        'BILATERAL_CONTROL_REQUIRED',
        `controls.${groupId}`,
        `${groupId} side controls require an explicit BILATERAL control.`,
      );
    }
    if (
      definitions.get(groupId)?.independent === true &&
      (!hasLeft || !hasRight || (!hasBilateral && !unilateralOnly))
    ) {
      issue(
        'SIDE_CAPABILITY_INCOMPLETE',
        `controls.${groupId}`,
        `${groupId} must define all sides supported by its canonical capability.`,
      );
    }
    for (const [side, count] of sideCounts) {
      if (count > 1) {
        issue(
          'CONTROL_SIDE_DUPLICATE',
          `controls.${groupId}.${side}`,
          `${groupId}/${side} is defined more than once.`,
        );
      }
    }
  }
}

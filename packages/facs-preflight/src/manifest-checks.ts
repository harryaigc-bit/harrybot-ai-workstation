/**
 * Morph Manifest schema checks.
 *
 * Validates JSON structure and field shape only. AU semantics
 * (canonicalAU's meaning) belong to the Canonical FACS data layer and are
 * never validated here — canonicalAU is only checked for presence.
 */

import {
  DEFAULT_MORPH_SIDES,
  DEFAULT_MORPH_STATUSES,
  type CheckResult,
  type ManifestCheckOptions,
  type ManifestCheckReport,
  type MorphManifestDocument,
  type MorphManifestEntry,
} from './types';

/** description is optional; every other declared field must be present on each entry. */
const REQUIRED_FIELDS = [
  'morphName',
  'canonicalAU',
  'side',
  'supportedIntensityRange',
  'status',
  'assetVersion',
] as const;

function pass(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'PASS', message, details };
}

function fail(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'FAIL', message, details };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Normalize either a bare array or { assetVersion, morphs: [...] } into entries. */
function normalizeEntries(
  json: unknown,
): { assetVersion: string | null; rawEntries: readonly unknown[] } | null {
  if (Array.isArray(json)) {
    return { assetVersion: null, rawEntries: json };
  }
  if (isRecord(json) && Array.isArray(json['morphs'])) {
    const assetVersion = typeof json['assetVersion'] === 'string' ? json['assetVersion'] : null;
    return { assetVersion, rawEntries: json['morphs'] };
  }
  return null;
}

function toEntry(raw: unknown): MorphManifestEntry | null {
  if (!isRecord(raw)) {
    return null;
  }
  return {
    morphName: typeof raw['morphName'] === 'string' ? raw['morphName'] : '',
    canonicalAU: raw['canonicalAU'],
    side: raw['side'],
    description: raw['description'],
    supportedIntensityRange: raw['supportedIntensityRange'],
    status: raw['status'],
    assetVersion: raw['assetVersion'],
  };
}

function isValidIntensityRange(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 2) {
    return false;
  }
  const items = value as unknown[];
  const min = items[0];
  const max = items[1];
  return (
    typeof min === 'number' &&
    typeof max === 'number' &&
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    min >= 0 &&
    min <= max
  );
}

/** Run every Morph Manifest schema check against a raw JSON string. Never throws. */
export function runManifestChecks(
  rawText: string,
  options: ManifestCheckOptions = {},
): ManifestCheckReport {
  const checks: CheckResult[] = [];
  const allowedSides: readonly string[] = options.allowedSides ?? DEFAULT_MORPH_SIDES;
  const allowedStatuses: readonly string[] = options.allowedStatuses ?? DEFAULT_MORPH_STATUSES;

  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    checks.push(fail('MANIFEST_JSON_VALID', 'The manifest is not valid JSON.'));
    return { checks, document: null };
  }
  checks.push(pass('MANIFEST_JSON_VALID', 'The manifest is valid JSON.'));

  const normalized = normalizeEntries(json);
  if (normalized === null) {
    checks.push(
      fail(
        'MANIFEST_REQUIRED_FIELDS',
        'The manifest must be an array of morph entries, or an object with a morphs array.',
      ),
    );
    return { checks, document: null };
  }

  const rawEntries = normalized.rawEntries;
  const entries = rawEntries.map(toEntry);
  /** Original manifest indexes of well-formed entries failing `isValid`. */
  const indexesWhere = (isValid: (entry: MorphManifestEntry) => boolean): number[] =>
    entries.flatMap((entry, index) => (entry === null || isValid(entry) ? [] : [index]));

  const malformedIndexes = entries.flatMap((entry, index) => (entry === null ? [index] : []));
  const missingFieldIndexes = rawEntries.flatMap((raw, index) =>
    isRecord(raw) && REQUIRED_FIELDS.some((field) => raw[field] === undefined) ? [index] : [],
  );
  checks.push(
    malformedIndexes.length === 0 && missingFieldIndexes.length === 0
      ? pass('MANIFEST_REQUIRED_FIELDS', 'Every entry declares the required fields.', {
          requiredFields: REQUIRED_FIELDS,
        })
      : fail('MANIFEST_REQUIRED_FIELDS', 'Some entries are missing required fields.', {
          requiredFields: REQUIRED_FIELDS,
          malformedIndexes,
          missingFieldIndexes,
        }),
  );

  const validEntries = entries.filter((entry): entry is MorphManifestEntry => entry !== null);

  const emptyNameIndexes = indexesWhere((entry) => isNonEmptyString(entry.morphName));
  checks.push(
    emptyNameIndexes.length === 0
      ? pass('MORPH_NAME_NOT_EMPTY', 'Every entry has a non-empty morphName.')
      : fail('MORPH_NAME_NOT_EMPTY', 'Some entries have an empty or missing morphName.', {
          indexes: emptyNameIndexes,
        }),
  );

  const nameFrequency = new Map<string, number>();
  for (const entry of validEntries) {
    if (isNonEmptyString(entry.morphName)) {
      nameFrequency.set(entry.morphName, (nameFrequency.get(entry.morphName) ?? 0) + 1);
    }
  }
  const duplicateNames = [...nameFrequency.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name);
  checks.push(
    duplicateNames.length === 0
      ? pass('MORPH_NAME_UNIQUE', 'Every morphName is unique.')
      : fail('MORPH_NAME_UNIQUE', `Duplicate morphName(s): ${duplicateNames.join(', ')}.`, {
          duplicateNames,
        }),
  );

  const invalidSideIndexes = indexesWhere(
    (entry) => typeof entry.side === 'string' && allowedSides.includes(entry.side),
  );
  checks.push(
    invalidSideIndexes.length === 0
      ? pass('SIDE_CONTROLLED', 'Every entry declares a controlled side value.', { allowedSides })
      : fail('SIDE_CONTROLLED', 'Some entries declare an uncontrolled side value.', {
          indexes: invalidSideIndexes,
          allowedSides,
        }),
  );

  const invalidRangeIndexes = indexesWhere((entry) =>
    isValidIntensityRange(entry.supportedIntensityRange),
  );
  checks.push(
    invalidRangeIndexes.length === 0
      ? pass('INTENSITY_RANGE_VALID', 'Every entry declares a valid supportedIntensityRange.')
      : fail('INTENSITY_RANGE_VALID', 'Some entries declare an invalid supportedIntensityRange.', {
          indexes: invalidRangeIndexes,
        }),
  );

  const invalidStatusIndexes = indexesWhere(
    (entry) => typeof entry.status === 'string' && allowedStatuses.includes(entry.status),
  );
  checks.push(
    invalidStatusIndexes.length === 0
      ? pass('STATUS_VALID', 'Every entry declares a controlled status value.', { allowedStatuses })
      : fail('STATUS_VALID', 'Some entries declare an uncontrolled status value.', {
          indexes: invalidStatusIndexes,
          allowedStatuses,
        }),
  );

  const missingAssetVersionIndexes = indexesWhere((entry) => isNonEmptyString(entry.assetVersion));
  checks.push(
    missingAssetVersionIndexes.length === 0
      ? pass('ASSET_VERSION_PRESENT', 'Every entry declares an assetVersion.')
      : fail('ASSET_VERSION_PRESENT', 'Some entries are missing assetVersion.', {
          indexes: missingAssetVersionIndexes,
        }),
  );

  const document: MorphManifestDocument = {
    assetVersion: normalized.assetVersion,
    morphs: validEntries,
  };

  return { checks, document };
}

/**
 * TEST_ONLY / NOT_CANONICAL / NOT_PRODUCTION_FACS_DATA
 *
 * Fixture packages for exercising the Canonical FACS seed infrastructure.
 * Codes AU901+ are deliberately outside any real FACS numbering and names
 * are placeholders — nothing here is derived from a FACS source. The
 * production initializer refuses TEST_ONLY packages.
 */

import type {
  CanonicalFACSDataPackage,
  CanonicalFACSUnitDefinition,
} from '../canonical-facs/canonical-facs-types';

export const TEST_ONLY_FIXTURE_MARKER = 'TEST_ONLY / NOT_CANONICAL / NOT_PRODUCTION_FACS_DATA';

export const TEST_ONLY_FIXTURE_CODES = ['AU901', 'AU902', 'AU903'] as const;

export function testOnlyUnit(auNumber: string, name?: string): CanonicalFACSUnitDefinition {
  return {
    auNumber,
    name: name ?? `${TEST_ONLY_FIXTURE_MARKER} unit ${auNumber}`,
    description: null,
    muscleGroup: 'test-only',
    facialRegion: 'upper',
    laterality: null,
  };
}

export function buildTestOnlyCanonicalFacsPackage(
  datasetVersion = 1,
  units: readonly CanonicalFACSUnitDefinition[] = TEST_ONLY_FIXTURE_CODES.map((code) =>
    testOnlyUnit(code),
  ),
): CanonicalFACSDataPackage {
  return {
    classification: 'TEST_ONLY',
    datasetVersion,
    provenance: {
      standard: 'FACS',
      referenceEdition: '2002',
      internalDatasetVersion: datasetVersion,
      verificationStatus: 'UNVERIFIED',
      verifiedBy: null,
      verifiedAt: null,
      sourceNote: `${TEST_ONLY_FIXTURE_MARKER} — not derived from any FACS source.`,
      conversionNotes: [],
      exclusions: [],
    },
    units,
  };
}

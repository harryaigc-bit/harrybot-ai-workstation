/**
 * Canonical FACS data package model (Phase A infrastructure).
 *
 * Reference baseline: FACS 2002 (Ekman / Friesen / Hager).
 * The production package is derived from the verified CF01 inventory. It must never carry copyrighted Manual text.
 */

/** Canonical codes are frozen as "AU" + decimal number without leading zeros. */
export const CANONICAL_FACS_CODE_PATTERN = /^AU[1-9][0-9]*$/;

/** t_schema_version.schema_name that records the installed canonical dataset version. */
export const CANONICAL_FACS_SCHEMA_NAME = 'canonical_facs';

/** Version tag written into every canonical row's source_metadata. */
export const CANONICAL_FACS_ROW_METADATA_SCHEMA = 'hairuibo.canonical-facs.row/1';

export const CANONICAL_FACS_STANDARD = 'FACS';
export const CANONICAL_FACS_REFERENCE_EDITION = '2002';

export const CANONICAL_FACS_VERIFICATION_STATUSES = ['UNVERIFIED', 'VERIFIED'] as const;
export type CanonicalFACSVerificationStatus = (typeof CANONICAL_FACS_VERIFICATION_STATUSES)[number];

/**
 * PRODUCTION: a dataset intended for real installs.
 * TEST_ONLY: fixtures — never canonical, never production FACS data. The
 * production initializer refuses these.
 */
export const CANONICAL_FACS_PACKAGE_CLASSIFICATIONS = ['PRODUCTION', 'TEST_ONLY'] as const;
export type CanonicalFACSPackageClassification =
  (typeof CANONICAL_FACS_PACKAGE_CLASSIFICATIONS)[number];

export interface CanonicalFACSProvenance {
  readonly standard: typeof CANONICAL_FACS_STANDARD;
  readonly referenceEdition: typeof CANONICAL_FACS_REFERENCE_EDITION;
  /** Must equal the package's datasetVersion. */
  readonly internalDatasetVersion: number;
  readonly verificationStatus: CanonicalFACSVerificationStatus;
  /** Required when VERIFIED; must be null when UNVERIFIED (never fabricated). */
  readonly verifiedBy: string | null;
  /** ISO date; required when VERIFIED, null when UNVERIFIED. */
  readonly verifiedAt: string | null;
  readonly sourceNote: string;
  readonly conversionNotes: readonly string[];
  readonly exclusions: readonly string[];
}

/**
 * One canonical Action Unit definition.
 *
 * laterality is fixed to null: Canonical Definition-level laterality is not
 * established (left/right/unilateral are per-instance scoring, not AU
 * definition properties). Any future change needs a separate decision.
 */
export interface CanonicalFACSUnitDefinition {
  readonly auNumber: string;
  readonly name: string;
  /** Hairuibo-authored text only — never Manual text. */
  readonly description?: string | null;
  readonly muscleGroup?: string | null;
  readonly facialRegion?: string | null;
  readonly laterality?: null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
  /** Source-verified per-unit facts; recorded under source_metadata.unitSource. */
  readonly unitSource?: Readonly<Record<string, unknown>> | null;
}

export interface CanonicalFACSDataPackage {
  readonly classification: CanonicalFACSPackageClassification;
  /** Internal canonical dataset version: positive integer, strictly increasing. */
  readonly datasetVersion: number;
  readonly provenance: CanonicalFACSProvenance;
  readonly units: readonly CanonicalFACSUnitDefinition[];
}

/** Row-level provenance persisted into t_facs_unit.source_metadata. */
export interface CanonicalFACSRowSourceMetadata {
  readonly schema: typeof CANONICAL_FACS_ROW_METADATA_SCHEMA;
  readonly classification: CanonicalFACSPackageClassification;
  readonly datasetVersion: number;
  readonly provenance: CanonicalFACSProvenance;
  readonly unitSource: Readonly<Record<string, unknown>> | null;
}

export type CanonicalFACSConflictKind = 'ACTIVE_CUSTOM' | 'DELETED_CUSTOM' | 'DELETED_CANONICAL';

export interface CanonicalFACSConflict {
  readonly auNumber: string;
  readonly kind: CanonicalFACSConflictKind;
  readonly existingId: string;
}

export interface CanonicalFACSValidationIssue {
  readonly path: string;
  readonly message: string;
}

export interface CanonicalFACSValidationResult {
  readonly valid: boolean;
  readonly issues: readonly CanonicalFACSValidationIssue[];
}

export type CanonicalFACSSeedAction = 'INSTALLED' | 'UPGRADED' | 'NOOP';

export interface CanonicalFACSSeedResult {
  readonly action: CanonicalFACSSeedAction;
  readonly fromVersion: number | null;
  readonly toVersion: number;
  readonly inserted: readonly string[];
  readonly updated: readonly string[];
}

export interface CanonicalFACSInstalledStatus {
  readonly installedVersion: number | null;
  readonly builtInCount: number;
  /** Distinct provenance records found on built-in rows (1 when consistent). */
  readonly provenance: readonly CanonicalFACSRowSourceMetadata[];
}

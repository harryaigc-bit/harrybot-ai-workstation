export const CANONICAL_FACS_CODE_PATTERN = /^AU[1-9][0-9]*$/;
export const CANONICAL_FACS_SCHEMA_NAME = 'canonical_facs';
export const CANONICAL_FACS_ROW_METADATA_SCHEMA = 'hairuibo.canonical-facs.row/1';
export const CANONICAL_FACS_STANDARD = 'FACS';
export const CANONICAL_FACS_REFERENCE_EDITION = '2002';
export const CANONICAL_FACS_VERIFICATION_STATUSES = ['UNVERIFIED', 'VERIFIED'] as const;
export type CanonicalFACSVerificationStatus = (typeof CANONICAL_FACS_VERIFICATION_STATUSES)[number];
export const CANONICAL_FACS_PACKAGE_CLASSIFICATIONS = ['PRODUCTION', 'TEST_ONLY'] as const;
export type CanonicalFACSPackageClassification =
  (typeof CANONICAL_FACS_PACKAGE_CLASSIFICATIONS)[number];
export interface CanonicalFACSProvenance {
  readonly standard: typeof CANONICAL_FACS_STANDARD;
  readonly referenceEdition: typeof CANONICAL_FACS_REFERENCE_EDITION;
  readonly internalDatasetVersion: number;
  readonly verificationStatus: CanonicalFACSVerificationStatus;
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly sourceNote: string;
  readonly conversionNotes: readonly string[];
  readonly exclusions: readonly string[];
}
export interface CanonicalFACSUnitDefinition {
  readonly auNumber: string;
  readonly name: string;
  readonly description?: string | null;
  readonly muscleGroup?: string | null;
  readonly facialRegion?: string | null;
  readonly laterality?: null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
  readonly unitSource?: Readonly<Record<string, unknown>> | null;
}
export interface CanonicalFACSDataPackage {
  readonly classification: CanonicalFACSPackageClassification;
  readonly datasetVersion: number;
  readonly provenance: CanonicalFACSProvenance;
  readonly units: readonly CanonicalFACSUnitDefinition[];
}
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
  readonly provenance: readonly CanonicalFACSRowSourceMetadata[];
}

/**
 * Runtime Integration Bundle — type definitions.
 *
 * A Runtime Integration Bundle is a derived, runtime-only wrapper around a
 * sealed Production Safe Pack. The sealed pack files are carried byte-for-byte
 * (their hashes never change); the bundle adds one new metadata file
 * (RUNTIME_BUNDLE_MANIFEST.json) carrying format/schema/content versions,
 * module declarations and integrity data. The sealed PACK_MANIFEST.json is
 * never rewritten.
 */

/** Identifier of every knowledge module the loader understands. */
export type KnowledgeModuleId =
  | 'facs-knowledge'
  | 'anatomy'
  | 'observation'
  | 'performance'
  | 'expression'
  | 'provenance'
  | 'contracts'
  | 'runtime-reference'
  | 'f02-reference'
  | 'director-hooks';

/** Identity of the sealed source pack this bundle was derived from. */
export interface RuntimeBundleSourcePack {
  /** Sealed pack id, e.g. "PACK-v001" (must equal PACK_MANIFEST.packVersion). */
  readonly id: string;
  /** Relative path of the sealed manifest inside the bundle. */
  readonly manifestPath: string;
  /** SHA-256 of the sealed PACK_MANIFEST.json. */
  readonly manifestSha256: string;
  /** Relative path of the sealed SHA256SUMS.txt inside the bundle. */
  readonly checksumsPath: string;
  /** SHA-256 of the sealed SHA256SUMS.txt (whole-pack identity). */
  readonly sourcePackSha256: string;
}

/** Build metadata (informational only; never used for trust decisions). */
export interface RuntimeBundleBuildInfo {
  readonly generatedAt: string;
  readonly generator: string;
}

/** A module declared by the bundle. */
export interface RuntimeBundleModule {
  readonly id: KnowledgeModuleId;
  readonly required: boolean;
  readonly files: readonly string[];
}

/** A contract schema shipped in the bundle. */
export interface RuntimeBundleSchemaRef {
  readonly id: string;
  readonly path: string;
}

/** Integrity entry for one bundle file. */
export interface RuntimeBundleIntegrityEntry {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** RUNTIME_BUNDLE_MANIFEST.json */
export interface RuntimeBundleManifest {
  readonly bundleType: string;
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  readonly sourcePack: RuntimeBundleSourcePack;
  readonly build: RuntimeBundleBuildInfo;
  readonly modules: readonly RuntimeBundleModule[];
  readonly schemas: readonly RuntimeBundleSchemaRef[];
  readonly integrity: readonly RuntimeBundleIntegrityEntry[];
}

/** A sealed source pack the application trusts (pinned at build time). */
export interface TrustedSourcePack {
  readonly id: string;
  readonly manifestSha256: string;
  readonly sourcePackSha256: string;
}

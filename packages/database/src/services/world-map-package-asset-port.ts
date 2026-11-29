/**
 * CR-04 B14 — seams between the portable-package services (database package) and the Asset Engine.
 *
 * The package services live in the database package and never touch asset storage themselves: the
 * secure asset APIs (exact-version byte reads, staged imports with SHA-256 verification inside the
 * open project) are injected by the application (see asset-core `createAssetPackagePort`). Without a
 * port a package can still be exported (references only) and imported when every dependency already
 * exists in the target project.
 */

import type Database from 'better-sqlite3';

export interface AssetVersionBytesRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
}

/** Reads the bytes of ONE exact asset version (never "current") through the secure asset API. */
export interface PackageAssetBytesReader {
  readVersionBytes(request: AssetVersionBytesRequest): Promise<Uint8Array>;
}

/** What the commit needs to materialize one dependency whose bytes travel in the package. */
export interface PackageAssetImportItem {
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly name: string;
  readonly mimeType: string;
  readonly assetType: string;
  readonly bytes: Uint8Array;
}

/** Opaque handle of a stored-but-not-yet-registered asset file. */
export interface PreparedPackageAsset {
  readonly sha256: string;
  readonly handle: unknown;
}

export interface RegisteredPackageAsset {
  readonly assetId: string;
  readonly assetVersionId: string;
}

/**
 * Imports package bytes as project assets in two phases so that the database part joins the import
 * transaction: `prepare` (async, files only, verifies the SHA-256 again), `register` (synchronous,
 * runs INSIDE the import transaction and creates the asset rows), `discard` (removes prepared files
 * when the transaction failed).
 */
export interface PackageAssetImporter {
  prepare(projectId: string, item: PackageAssetImportItem): Promise<PreparedPackageAsset>;
  register(
    db: Database.Database,
    projectId: string,
    prepared: PreparedPackageAsset,
  ): RegisteredPackageAsset;
  discard(prepared: PreparedPackageAsset): Promise<void>;
}

/** The port the application injects. Both halves are optional. */
export interface PackageAssetPort {
  readonly reader?: PackageAssetBytesReader;
  readonly importer?: PackageAssetImporter;
}

/** Per-dependency byte cap when exporting with bytes (matches the exact-version read limit, 64 MiB). */
export const PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY = 64 * 1024 * 1024;

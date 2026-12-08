import type Database from 'better-sqlite3';
export interface AssetVersionBytesRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
}
export interface PackageAssetBytesReader {
  readVersionBytes(request: AssetVersionBytesRequest): Promise<Uint8Array>;
}
export interface PackageAssetImportItem {
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly name: string;
  readonly mimeType: string;
  readonly assetType: string;
  readonly bytes: Uint8Array;
}
export interface PreparedPackageAsset {
  readonly sha256: string;
  readonly handle: unknown;
}
export interface RegisteredPackageAsset {
  readonly assetId: string;
  readonly assetVersionId: string;
}
export interface PackageAssetImporter {
  prepare(projectId: string, item: PackageAssetImportItem): Promise<PreparedPackageAsset>;
  register(
    db: Database.Database,
    projectId: string,
    prepared: PreparedPackageAsset,
  ): RegisteredPackageAsset;
  discard(prepared: PreparedPackageAsset): Promise<void>;
}
export interface PackageAssetPort {
  readonly reader?: PackageAssetBytesReader;
  readonly importer?: PackageAssetImporter;
}
export const PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY = 64 * 1024 * 1024;

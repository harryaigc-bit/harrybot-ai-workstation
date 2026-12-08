export const ASSET_VERSION_BYTES_CHANNELS = {
  READ: 'hairuibo:asset:version-bytes-read',
} as const;
export const ASSET_VERSION_BYTES_WRITE_CHANNELS: readonly string[] = [];
export interface AssetVersionBytesReadRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
}
export interface AssetVersionBytesReadResponse {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly bytes: Uint8Array;
}
export interface AssetVersionBytesIpcRequestMap {
  'hairuibo:asset:version-bytes-read': AssetVersionBytesReadRequest;
}
export interface AssetVersionBytesIpcResponseMap {
  'hairuibo:asset:version-bytes-read': AssetVersionBytesReadResponse;
}

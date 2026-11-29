/**
 * Exact AssetVersion byte retrieval IPC contract — Pre-M14 CR-01.
 *
 * One read-only channel. The request names a Project, an Asset and ONE AssetVersion of that
 * Asset — nothing else: no path, URL, offset, length or limit. Main authorizes the triple
 * against the open Project, reads the bytes of exactly that version through the Asset
 * infrastructure, and verifies the recorded size and SHA-256 before answering.
 *
 * Server-controlled limits (not part of the contract, not raisable by the Renderer): 64 MiB per
 * file, two concurrent reads, 128 MiB in flight in total. The current version is never
 * substituted for an unavailable one.
 *
 * Checks, in order: sender is an application window → exact request schema → a Project is open
 * and is the named one → asset / version authorization → read → size + hash → the same Project
 * session is still open. Read-only Projects may call it (it never writes).
 */

export const ASSET_VERSION_BYTES_CHANNELS = {
  READ: 'hairuibo:asset:version-bytes-read',
} as const;

/** Channels of this group that write (none: retrieval is read-only). */
export const ASSET_VERSION_BYTES_WRITE_CHANNELS: readonly string[] = [];

/** The exact request: three identifiers. Any other field is refused. */
export interface AssetVersionBytesReadRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly assetVersionId: string;
}

export interface AssetVersionBytesReadResponse {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly mimeType: string;
  /** Equals bytes.byteLength and the size recorded on the AssetVersion. */
  readonly sizeBytes: number;
  /** Lower-case hex SHA-256 of bytes; equals the hash recorded on the AssetVersion. */
  readonly hashSha256: string;
  readonly bytes: Uint8Array;
}

export interface AssetVersionBytesIpcRequestMap {
  'hairuibo:asset:version-bytes-read': AssetVersionBytesReadRequest;
}

export interface AssetVersionBytesIpcResponseMap {
  'hairuibo:asset:version-bytes-read': AssetVersionBytesReadResponse;
}

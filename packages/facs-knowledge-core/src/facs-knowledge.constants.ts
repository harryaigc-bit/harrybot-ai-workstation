/**
 * FACS Knowledge runtime constants (IMPLEMENT-A).
 */

import type { TrustedSourcePack } from './runtime-bundle.types';

/** File name of the derived runtime manifest at the bundle root. */
export const RUNTIME_BUNDLE_MANIFEST_FILE = 'RUNTIME_BUNDLE_MANIFEST.json';

/** Value of RuntimeBundleManifest.bundleType. */
export const RUNTIME_BUNDLE_TYPE = 'hairuibo.facs-knowledge.runtime-bundle';

/** Sealed pack identity files carried unchanged inside the bundle. */
export const SEALED_MANIFEST_FILE = 'PACK_MANIFEST.json';
export const SEALED_CHECKSUMS_FILE = 'SHA256SUMS.txt';

/** Bundle format versions this loader can read. */
export const SUPPORTED_FORMAT_VERSIONS: readonly number[] = [1];

/** Knowledge schema versions this loader can validate. */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];

/** Content versions: same major only, and not older than the minimum. */
export const SUPPORTED_CONTENT_MAJOR = 1;
export const MIN_CONTENT_VERSION = '1.0.0';

/** File extensions the loader is allowed to read (pack is data only). */
export const ALLOWED_BUNDLE_FILE_EXTENSIONS: readonly string[] = ['.json', '.txt'];

/**
 * Sealed Production Safe Packs trusted by this application.
 *
 * PACK-v001 was sealed after review (PRODUCTION_SAFE_PACK_V001=SEALED).
 * These hashes pin its identity; a bundle derived from any other pack, or
 * from a modified copy, is rejected with KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH.
 */
export const TRUSTED_SEALED_SOURCE_PACKS: readonly TrustedSourcePack[] = [
  {
    id: 'PACK-v001',
    manifestSha256: '566f924b0dfd9b0326f2ed8697312839a12cd5869bc3284353c4277741ab0d87',
    sourcePackSha256: '144006c050e67c5e2187f36f4fd78350ab7c82a675844dd99882a2e461ca3b4f',
  },
];

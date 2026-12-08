import type { TrustedSourcePack } from './runtime-bundle.types';
export const RUNTIME_BUNDLE_MANIFEST_FILE = 'RUNTIME_BUNDLE_MANIFEST.json';
export const RUNTIME_BUNDLE_TYPE = 'hairuibo.facs-knowledge.runtime-bundle';
export const SEALED_MANIFEST_FILE = 'PACK_MANIFEST.json';
export const SEALED_CHECKSUMS_FILE = 'SHA256SUMS.txt';
export const SUPPORTED_FORMAT_VERSIONS: readonly number[] = [1];
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];
export const SUPPORTED_CONTENT_MAJOR = 1;
export const MIN_CONTENT_VERSION = '1.0.0';
export const ALLOWED_BUNDLE_FILE_EXTENSIONS: readonly string[] = ['.json', '.txt'];
export const TRUSTED_SEALED_SOURCE_PACKS: readonly TrustedSourcePack[] = [
  {
    id: 'PACK-v001',
    manifestSha256: '566f924b0dfd9b0326f2ed8697312839a12cd5869bc3284353c4277741ab0d87',
    sourcePackSha256: '144006c050e67c5e2187f36f4fd78350ab7c82a675844dd99882a2e461ca3b4f',
  },
];

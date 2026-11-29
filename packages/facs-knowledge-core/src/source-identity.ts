/**
 * Sealed source pack identity verification.
 *
 * The bundle must carry the sealed PACK_MANIFEST.json and SHA256SUMS.txt
 * byte-for-byte, and both hashes must match a pack pinned in the application
 * (TRUSTED_SEALED_SOURCE_PACKS). The sealed manifest's per-file hash map is
 * then used to prove every module file is an unmodified sealed file.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { isJsonObject, parseJsonBytes, sha256Hex } from './bundle.utils';
import type { PackFileSource } from './pack-file-source';
import type { RuntimeBundleManifest, TrustedSourcePack } from './runtime-bundle.types';

const HEX64 = /^[0-9a-f]{64}$/;

function mismatch(message: string, context?: Record<string, unknown>): never {
  throw new HairuiboError(
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
    message,
    context,
  );
}

/** Read one declared file and verify it against its integrity entry. */
export function readVerifiedFile(
  manifest: RuntimeBundleManifest,
  source: PackFileSource,
  path: string,
): Uint8Array {
  const entry = manifest.integrity.find((candidate) => candidate.path === path);
  if (!entry) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_MANIFEST_INVALID,
      'File not declared in integrity list',
      { path },
    );
  }
  if (!source.exists(path)) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_REQUIRED_MODULE_MISSING,
      'Declared bundle file is missing',
      { path },
    );
  }
  const bytes = source.readBytes(path);
  if (bytes.byteLength !== entry.bytes || sha256Hex(bytes) !== entry.sha256) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_HASH_MISMATCH,
      'Bundle file hash mismatch',
      { path },
    );
  }
  return bytes;
}

/**
 * Verify the sealed source identity. Returns the sealed per-file hash map
 * (relative path → sha256) used to check module files.
 */
export function verifySourceIdentity(
  manifest: RuntimeBundleManifest,
  source: PackFileSource,
  trustedPacks: readonly TrustedSourcePack[],
): ReadonlyMap<string, string> {
  const declared = manifest.sourcePack;
  const trusted = trustedPacks.find((candidate) => candidate.id === declared.id);
  if (!trusted)
    mismatch('Source pack is not trusted by this application', { sourcePackId: declared.id });
  if (
    declared.manifestSha256 !== trusted.manifestSha256 ||
    declared.sourcePackSha256 !== trusted.sourcePackSha256
  ) {
    mismatch('Declared source pack hashes differ from the pinned sealed pack', {
      sourcePackId: declared.id,
    });
  }

  const sealedManifestBytes = readVerifiedFile(manifest, source, declared.manifestPath);
  if (sha256Hex(sealedManifestBytes) !== trusted.manifestSha256)
    mismatch('Sealed manifest hash differs from pinned value');
  const checksumBytes = readVerifiedFile(manifest, source, declared.checksumsPath);
  if (sha256Hex(checksumBytes) !== trusted.sourcePackSha256)
    mismatch('Sealed checksum file hash differs from pinned value');

  const sealed = parseJsonBytes(
    sealedManifestBytes,
    declared.manifestPath,
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
  );
  if (
    !isJsonObject(sealed) ||
    sealed['packVersion'] !== declared.id ||
    !isJsonObject(sealed['sha256'])
  ) {
    mismatch('Sealed manifest does not describe the declared source pack', {
      sourcePackId: declared.id,
    });
  }
  const hashes = new Map<string, string>();
  for (const [path, hash] of Object.entries(sealed['sha256'])) {
    if (typeof hash === 'string' && HEX64.test(hash)) hashes.set(path, hash);
  }
  return hashes;
}

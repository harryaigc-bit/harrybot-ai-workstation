/**
 * Runtime Integration Bundle builder (dev/build tool).
 *
 * Derives RUNTIME_BUNDLE_MANIFEST.json from a sealed Production Safe Pack.
 * Sealed files are copied byte-for-byte; nothing in the sealed pack is
 * rewritten. Only files needed at runtime are included (the pack's reports,
 * markdown and build scripts are excluded — the loader reads data only).
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { isJsonObject, parseJsonBytes, sha256Hex } from './bundle.utils';
import {
  RUNTIME_BUNDLE_MANIFEST_FILE,
  RUNTIME_BUNDLE_TYPE,
  SEALED_CHECKSUMS_FILE,
  SEALED_MANIFEST_FILE,
  TRUSTED_SEALED_SOURCE_PACKS,
} from './facs-knowledge.constants';
import { CONTRACT_SCHEMA_IDS, MODULE_DEFINITIONS, contractSchemaPath } from './module-definitions';
import type { PackFileSource } from './pack-file-source';
import type {
  KnowledgeModuleId,
  RuntimeBundleManifest,
  TrustedSourcePack,
} from './runtime-bundle.types';

export interface BuildRuntimeBundleInput {
  readonly sealedPack: PackFileSource;
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  readonly generatedAt: string;
  readonly trustedSourcePacks?: readonly TrustedSourcePack[];
  /** Optional modules to leave out (tests / reduced bundles). */
  readonly omitModules?: readonly KnowledgeModuleId[];
}

export interface BuiltRuntimeBundle {
  readonly manifest: RuntimeBundleManifest;
  /** Relative path → bytes, including RUNTIME_BUNDLE_MANIFEST.json. */
  readonly files: ReadonlyMap<string, Uint8Array>;
}

function identityError(message: string): never {
  throw new HairuiboError(
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
    message,
  );
}

export function buildRuntimeBundle(input: BuildRuntimeBundleInput): BuiltRuntimeBundle {
  const trusted = input.trustedSourcePacks ?? TRUSTED_SEALED_SOURCE_PACKS;
  const manifestBytes = input.sealedPack.readBytes(SEALED_MANIFEST_FILE);
  const checksumBytes = input.sealedPack.readBytes(SEALED_CHECKSUMS_FILE);
  const manifestSha = sha256Hex(manifestBytes);
  const checksumSha = sha256Hex(checksumBytes);
  const pin = trusted.find((candidate) => candidate.manifestSha256 === manifestSha);
  if (!pin || pin.sourcePackSha256 !== checksumSha)
    identityError('Sealed pack is not a trusted, unmodified sealed pack');
  const sealed = parseJsonBytes(
    manifestBytes,
    SEALED_MANIFEST_FILE,
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
  );
  if (
    !isJsonObject(sealed) ||
    sealed['packVersion'] !== pin.id ||
    !isJsonObject(sealed['sha256'])
  ) {
    identityError('Sealed manifest does not match the pinned pack id');
  }
  const sealedHashes = sealed['sha256'];

  const files = new Map<string, Uint8Array>([
    [SEALED_MANIFEST_FILE, manifestBytes],
    [SEALED_CHECKSUMS_FILE, checksumBytes],
  ]);
  const omit = new Set(input.omitModules ?? []);
  const modules = MODULE_DEFINITIONS.filter(
    (definition) => !(omit.has(definition.id) && !definition.required),
  ).map((definition) => {
    for (const rule of definition.files) {
      const bytes = input.sealedPack.readBytes(rule.path);
      if (sealedHashes[rule.path] !== sha256Hex(bytes))
        identityError(`Sealed file changed since sealing: ${rule.path}`);
      files.set(rule.path, bytes);
    }
    return {
      id: definition.id,
      required: definition.required,
      files: definition.files.map((rule) => rule.path),
    };
  });

  const manifest: RuntimeBundleManifest = {
    bundleType: RUNTIME_BUNDLE_TYPE,
    formatVersion: input.formatVersion,
    schemaVersion: input.schemaVersion,
    contentVersion: input.contentVersion,
    sourcePack: {
      id: pin.id,
      manifestPath: SEALED_MANIFEST_FILE,
      manifestSha256: manifestSha,
      checksumsPath: SEALED_CHECKSUMS_FILE,
      sourcePackSha256: checksumSha,
    },
    build: {
      generatedAt: input.generatedAt,
      generator: '@hairuibo/facs-knowledge-core buildRuntimeBundle',
    },
    modules,
    schemas: CONTRACT_SCHEMA_IDS.map((id) => ({ id, path: contractSchemaPath(id) })),
    integrity: [...files.entries()]
      .map(([path, bytes]) => ({ path, sha256: sha256Hex(bytes), bytes: bytes.byteLength }))
      .sort((left, right) => left.path.localeCompare(right.path)),
  };
  files.set(
    RUNTIME_BUNDLE_MANIFEST_FILE,
    new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  );
  return { manifest, files };
}

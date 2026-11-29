/**
 * RUNTIME_BUNDLE_MANIFEST.json validation: shape, versions, and module
 * declarations checked against the code-defined catalogue.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import {
  RUNTIME_BUNDLE_TYPE,
  SEALED_CHECKSUMS_FILE,
  SEALED_MANIFEST_FILE,
} from './facs-knowledge.constants';
import { JsonSchemaValidator } from './json-schema-validator';
import { CONTRACT_SCHEMA_IDS, MODULE_DEFINITIONS, contractSchemaPath } from './module-definitions';
import type { RuntimeBundleManifest } from './runtime-bundle.types';
import { assertSupportedVersions } from './version-rules';

const HEX64 = '^[0-9a-f]{64}$';
const STR = { type: 'string', minLength: 1, maxLength: 200 };

/** Code-defined schema of the runtime manifest. */
export const RUNTIME_MANIFEST_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: [
    'bundleType',
    'formatVersion',
    'schemaVersion',
    'contentVersion',
    'sourcePack',
    'build',
    'modules',
    'schemas',
    'integrity',
  ],
  properties: {
    bundleType: { const: RUNTIME_BUNDLE_TYPE },
    formatVersion: { type: 'integer', minimum: 0 },
    schemaVersion: { type: 'integer', minimum: 0 },
    contentVersion: STR,
    sourcePack: {
      type: 'object',
      required: ['id', 'manifestPath', 'manifestSha256', 'checksumsPath', 'sourcePackSha256'],
      properties: {
        id: STR,
        manifestPath: { const: SEALED_MANIFEST_FILE },
        manifestSha256: { type: 'string', pattern: HEX64 },
        checksumsPath: { const: SEALED_CHECKSUMS_FILE },
        sourcePackSha256: { type: 'string', pattern: HEX64 },
      },
    },
    build: {
      type: 'object',
      required: ['generatedAt', 'generator'],
      properties: { generatedAt: STR, generator: STR },
    },
    modules: {
      type: 'array',
      maxItems: 32,
      items: {
        type: 'object',
        required: ['id', 'required', 'files'],
        properties: {
          id: STR,
          required: { type: 'boolean' },
          files: { type: 'array', items: STR, maxItems: 32 },
        },
      },
    },
    schemas: {
      type: 'array',
      items: { type: 'object', required: ['id', 'path'], properties: { id: STR, path: STR } },
    },
    integrity: {
      type: 'array',
      maxItems: 256,
      items: {
        type: 'object',
        required: ['path', 'sha256', 'bytes'],
        properties: {
          path: STR,
          sha256: { type: 'string', pattern: HEX64 },
          bytes: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
} as const;

function invalid(message: string, context?: Record<string, unknown>): never {
  throw new HairuiboError(
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_MANIFEST_INVALID,
    message,
    context,
  );
}

/** Validate shape and versions. Returns the typed manifest. */
export function validateRuntimeManifest(value: unknown): RuntimeBundleManifest {
  const validator = new JsonSchemaValidator();
  validator.register('runtime-manifest', RUNTIME_MANIFEST_SCHEMA);
  const shape = validator.check('runtime-manifest', value);
  if (!shape.ok) invalid('Runtime bundle manifest has an invalid shape', { errors: shape.errors });
  const manifest = value as RuntimeBundleManifest;
  assertSupportedVersions(manifest);
  return manifest;
}

/**
 * Check module declarations against the catalogue.
 * Returns the ids of optional modules that are not declared (→ DEGRADED).
 */
export function checkModuleDeclarations(manifest: RuntimeBundleManifest): string[] {
  const seen = new Set<string>();
  for (const declared of manifest.modules) {
    const definition = MODULE_DEFINITIONS.find((candidate) => candidate.id === declared.id);
    if (!definition) invalid('Unknown module declared', { moduleId: declared.id });
    if (seen.has(declared.id)) invalid('Module declared twice', { moduleId: declared.id });
    seen.add(declared.id);
    if (declared.required !== definition.required) {
      invalid('Module required flag differs from the application catalogue', {
        moduleId: declared.id,
      });
    }
    const expected = definition.files.map((file) => file.path).sort();
    const actual = [...declared.files].sort();
    if (
      expected.length !== actual.length ||
      expected.some((path, index) => path !== actual[index])
    ) {
      invalid('Module file list differs from the application catalogue', { moduleId: declared.id });
    }
  }
  const missingRequired = MODULE_DEFINITIONS.filter(
    (definition) => definition.required && !seen.has(definition.id),
  );
  if (missingRequired.length > 0) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_REQUIRED_MODULE_MISSING,
      'Required module not declared',
      {
        modules: missingRequired.map((definition) => definition.id),
      },
    );
  }
  const expectedSchemas = CONTRACT_SCHEMA_IDS.map((id) => `${id}=${contractSchemaPath(id)}`).sort();
  const declaredSchemas = manifest.schemas.map((schema) => `${schema.id}=${schema.path}`).sort();
  if (expectedSchemas.join('|') !== declaredSchemas.join('|'))
    invalid('Schema list differs from the application catalogue');

  const declaredFiles = new Set<string>([SEALED_MANIFEST_FILE, SEALED_CHECKSUMS_FILE]);
  for (const declared of manifest.modules)
    for (const path of declared.files) declaredFiles.add(path);
  const integrityPaths = manifest.integrity.map((entry) => entry.path);
  if (new Set(integrityPaths).size !== integrityPaths.length) invalid('Duplicate integrity entry');
  const covered =
    integrityPaths.length === declaredFiles.size &&
    integrityPaths.every((path) => declaredFiles.has(path));
  if (!covered) invalid('Integrity list must cover exactly the declared files');

  return MODULE_DEFINITIONS.filter(
    (definition) => !definition.required && !seen.has(definition.id),
  ).map((d) => d.id);
}

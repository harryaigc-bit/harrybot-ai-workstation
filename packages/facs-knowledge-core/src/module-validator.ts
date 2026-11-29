/**
 * Validate one knowledge module into a staged, frozen file map.
 * Throws HairuiboError on the first failure; never mutates shared state.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { deepFreeze, isJsonObject, parseJsonBytes, sha256Hex } from './bundle.utils';
import type { JsonSchemaValidator } from './json-schema-validator';
import type { ModuleDefinition } from './module-definitions';
import type { PackFileSource } from './pack-file-source';
import { findPolicyViolation } from './policy-checks';
import type { RuntimeBundleManifest } from './runtime-bundle.types';
import { readVerifiedFile } from './source-identity';

function schemaFailure(message: string, context: Record<string, unknown>): never {
  throw new HairuiboError(
    FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SCHEMA_VALIDATION_FAILED,
    message,
    context,
  );
}

export interface ModuleValidationContext {
  readonly manifest: RuntimeBundleManifest;
  readonly source: PackFileSource;
  readonly sealedHashes: ReadonlyMap<string, string>;
  readonly schemas: JsonSchemaValidator;
}

export function validateModule(
  definition: ModuleDefinition,
  context: ModuleValidationContext,
): Record<string, unknown> {
  const staged: Record<string, unknown> = {};
  for (const rule of definition.files) {
    const bytes = readVerifiedFile(context.manifest, context.source, rule.path);
    if (context.sealedHashes.get(rule.path) !== sha256Hex(bytes)) {
      throw new HairuiboError(
        FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
        'Module file is not an unmodified sealed pack file',
        { path: rule.path },
      );
    }
    const document = parseJsonBytes(
      bytes,
      rule.path,
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_SCHEMA_VALIDATION_FAILED,
    );
    if (!isJsonObject(document))
      schemaFailure('Module file must be a JSON object', { path: rule.path });
    const missingKeys = rule.requiredKeys.filter((key) => !(key in document));
    if (missingKeys.length > 0)
      schemaFailure('Module file is missing required keys', { path: rule.path, missingKeys });

    if (definition.id === 'contracts') {
      const compiled = context.schemas.register(rule.path, document);
      if (!compiled.ok)
        schemaFailure('Contract schema does not compile', {
          path: rule.path,
          errors: compiled.errors,
        });
    }
    if (rule.contract && rule.extractItems) {
      const contractPath = `contracts/${rule.contract}.schema.json`;
      if (!context.schemas.has(contractPath))
        schemaFailure('Contract schema not loaded', { path: rule.path, contract: rule.contract });
      const items = rule.extractItems(document);
      if (items === null)
        schemaFailure('Module file has an unexpected structure', { path: rule.path });
      items.forEach((item, index) => {
        const result = context.schemas.check(contractPath, item);
        if (!result.ok)
          schemaFailure('Item violates contract schema', {
            path: rule.path,
            index,
            errors: result.errors,
          });
      });
    }
    const violation = findPolicyViolation(rule.path, document);
    if (violation) {
      throw new HairuiboError(
        FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_POLICY_VIOLATION,
        'Pack policy violation',
        {
          path: rule.path,
          violation,
        },
      );
    }
    staged[rule.path] = deepFreeze(document);
  }
  return staged;
}

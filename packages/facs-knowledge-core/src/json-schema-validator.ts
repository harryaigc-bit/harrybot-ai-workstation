/**
 * JSON Schema (draft 2020-12) validation via Ajv.
 *
 * Schemas are data from the hash-verified sealed pack (or code-defined for the
 * runtime manifest). They are compiled, never executed as pack-supplied code.
 */

import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';

export interface SchemaCheck {
  readonly ok: boolean;
  /** First few error descriptions (instance path + message), no data values. */
  readonly errors: readonly string[];
}

function describe(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? [])
    .slice(0, 5)
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`);
}

/** A small compiled-schema cache bound to one validation run. */
export class JsonSchemaValidator {
  private readonly ajv = new Ajv2020({ strict: false, allErrors: false, validateFormats: false });
  private readonly compiled = new Map<string, ValidateFunction>();

  /** Compile and register a schema. Returns an error list if it does not compile. */
  register(id: string, schema: unknown): SchemaCheck {
    try {
      if (schema === null || typeof schema !== 'object')
        return { ok: false, errors: ['schema is not an object'] };
      this.compiled.set(id, this.ajv.compile(schema));
      return { ok: true, errors: [] };
    } catch (error) {
      return {
        ok: false,
        errors: [error instanceof Error ? error.message.slice(0, 200) : 'compile failed'],
      };
    }
  }

  has(id: string): boolean {
    return this.compiled.has(id);
  }

  check(id: string, value: unknown): SchemaCheck {
    const validate = this.compiled.get(id);
    if (!validate) return { ok: false, errors: [`schema not registered: ${id}`] };
    const ok = validate(value);
    return { ok, errors: ok ? [] : describe(validate.errors) };
  }
}

/**
 * Pre-M14 residual blocker: project delete, duplicate, import and relocate used a lazy
 * `require('@hairuibo/database')` that cannot be resolved inside the bundled desktop app
 * ("Unexpected token 'export'"). Deleting failed outright; duplicate / import swallowed the error
 * and silently skipped the registry entry. Workspace packages must be imported at the top of the
 * module so the bundler can include them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Pre-M14 project-core bundling guard', () => {
  it('does not load workspace packages with a runtime require()', () => {
    const offenders = readdirSync(__dirname)
      .filter((name) => name.endsWith('.ts') && !name.includes('.test.'))
      .filter((name) =>
        /require\(\s*['"]@hairuibo\//.test(readFileSync(join(__dirname, name), 'utf8')),
      );
    expect(offenders).toEqual([]);
  });
});

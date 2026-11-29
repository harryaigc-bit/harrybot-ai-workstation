import { mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

/**
 * The product refuses to write a workflow export anywhere under a folder named "Desktop"
 * (workflow-production/package-path.ts). In a checkout that itself sits on a Desktop, every fixture that exports
 * into the repository's own `.tmp/` is therefore refused with UNSAFE_OUTPUT.
 */
export function underDesktop(path: string): boolean {
  return resolve(path)
    .split(sep)
    .some((part) => part.toLowerCase() === 'desktop');
}

/**
 * Where the native fixtures of a suite that EXPORTS live: `<repository>/.tmp/<relative>` (ignored by git), resolved
 * from the package directory the tests run in — or, when that is under a Desktop folder, the OS temp folder.
 * Suites that do not export stay in `.tmp/` (project deletion, for one, refuses the system temp folder).
 */
export function fixtureBase(relative: string): string {
  const local = resolve('../../.tmp', relative);
  if (!underDesktop(local)) return local;
  const base = join(tmpdir(), 'hairuibo-test-fixtures', relative);
  mkdirSync(base, { recursive: true });
  // the export guard compares against the real path (no 8.3 short names, no links)
  return realpathSync.native(base);
}

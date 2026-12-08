import { mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
export function underDesktop(path: string): boolean {
  return resolve(path)
    .split(sep)
    .some((part) => part.toLowerCase() === 'desktop');
}
export function fixtureBase(relative: string): string {
  const local = resolve('../../.tmp', relative);
  if (!underDesktop(local)) return local;
  const base = join(tmpdir(), 'hairuibo-test-fixtures', relative);
  mkdirSync(base, { recursive: true });
  return realpathSync.native(base);
}

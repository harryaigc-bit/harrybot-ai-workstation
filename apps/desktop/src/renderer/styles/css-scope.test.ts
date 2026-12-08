// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
const SHARED_NAMES = ['top', 'lg'] as const;
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}
describe('stylesheet scoping', () => {
  const files = cssFiles(join(__dirname, '..'));
  it.each(SHARED_NAMES)(
    'no stylesheet styles a bare `.%s` (it must be scoped to its own container)',
    (name) => {
      const bare = new RegExp(`(^|[},])\\s*\\.${name}(\\.[\\w-]+)*\\s*[,{]`, 'mu');
      const offenders = files.filter((file) => bare.test(readFileSync(file, 'utf8')));
      expect(offenders).toEqual([]);
    },
  );
});

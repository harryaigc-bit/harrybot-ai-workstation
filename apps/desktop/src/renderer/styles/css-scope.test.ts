// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every page's stylesheet is bundled into one global sheet, so a bare class name that two pages use means the second
 * page inherits the first one's rule. Two such leaks broke the 角色库 character page (2026-10-28): the prompt page's
 * `.top` (min-height 232px) made the header 268px tall, and the portfolio legend's `.lg` (display: inline-flex)
 * overrode `.av` and threw the avatar letter to the left. These class names are shared with other markup, so their
 * page rules must stay scoped to their own container.
 */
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

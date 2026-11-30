import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DIRECTOR_CORE_TEMP_MAX_AGE_MS, sweepDirectorCoreTemp } from './director-core-temp';

describe('stale Director Core temp folders', () => {
  let base: string;
  const now = Date.now() + DIRECTOR_CORE_TEMP_MAX_AGE_MS + 60_000;
  const make = (name: string, ageMs: number, file = true): string => {
    const target = join(base, name);
    mkdirSync(join(target, 'extracted'), { recursive: true });
    if (file) writeFileSync(join(target, 'extracted', 'sealed.zip'), 'x');
    const at = new Date(now - ageMs);
    utimesSync(target, at, at);
    return target;
  };
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'hairuibo-core-temp-test-'));
  });
  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('removes the Core folders older than the limit and nothing else', async () => {
    const old = DIRECTOR_CORE_TEMP_MAX_AGE_MS + 60_000;
    const stale = [make('h3-knowledge-Jw5jnh', old), make('int01-verified-bJHinp', old)];
    const kept = [
      make('h3-knowledge-AAAAAA', 60_000), // young: a running tool may still use it
      make('h3-knowledge-notes', old), // not the Core's naming
      make('other-app-XXXXXX', old),
      make('int01-verified-toolong1', old),
    ];
    writeFileSync(join(base, 'h3-knowledge-FILE00'), 'a file, not a folder');
    expect(await sweepDirectorCoreTemp({ directory: base, now, processStartedAt: now })).toEqual({
      removed: 2,
      kept: 2,
    });
    for (const target of stale) expect(existsSync(target)).toBe(false);
    for (const target of kept) expect(existsSync(target)).toBe(true);
    expect(existsSync(join(base, 'h3-knowledge-FILE00'))).toBe(true);
  });

  it('keeps a current-session folder even when both its age and modified time look stale', async () => {
    const target = make('h3-knowledge-active', DIRECTOR_CORE_TEMP_MAX_AGE_MS + 120_000);
    expect(await sweepDirectorCoreTemp({ directory: base, now })).toEqual({ removed: 0, kept: 1 });
    expect(existsSync(join(target, 'extracted', 'sealed.zip'))).toBe(true);
  });

  it('answers quietly when the temp folder cannot be read', async () => {
    expect(await sweepDirectorCoreTemp({ directory: join(base, 'missing'), now })).toEqual({
      removed: 0,
      kept: 0,
    });
  });
});

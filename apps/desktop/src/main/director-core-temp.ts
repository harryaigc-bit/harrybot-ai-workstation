/**
 * The Director Core unpacks its sealed knowledge packages into fresh folders of the OS temp folder
 * (`h3-knowledge-XXXXXX`, and `int01-verified-XXXXXX` from the integration package inside them) the first time a
 * process plans a prompt, and never removes them: about 45 MB stay behind for every run of the app that generated.
 *
 * The startup sweep and manual clearing use the same cutoff. The Core reuses extracted paths for
 * the life of the process, so even a long-running app must preserve directories created in its session.
 */
import type { Stats } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const DIRECTOR_TEMP_PATTERN = /^(?:h3-knowledge|int01-verified)-[A-Za-z0-9_-]{6}$/u;
export const DIRECTOR_CORE_TEMP_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const PROCESS_STARTED_AT = Date.now() - process.uptime() * 1000;

export interface DirectorCoreTempTiming {
  now?: number;
  maxAgeMs?: number;
  processStartedAt?: number;
}

export function directorCoreTempCutoff(timing: DirectorCoreTempTiming = {}): number {
  const oldEnough = (timing.now ?? Date.now()) - (timing.maxAgeMs ?? DIRECTOR_CORE_TEMP_MAX_AGE_MS);
  return Math.min(oldEnough, timing.processStartedAt ?? PROCESS_STARTED_AT);
}

export function isStaleDirectorCoreTemp(info: Stats, cutoff: number): boolean {
  return info.isDirectory() && info.birthtimeMs < cutoff && info.mtimeMs < cutoff;
}

export async function sweepDirectorCoreTemp(
  options: DirectorCoreTempTiming & { directory?: string } = {},
): Promise<{ removed: number; kept: number }> {
  const directory = options.directory ?? tmpdir();
  const cutoff = directorCoreTempCutoff(options);
  let removed = 0;
  let kept = 0;
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return { removed, kept };
  }
  for (const name of names) {
    if (!DIRECTOR_TEMP_PATTERN.test(name)) continue;
    const target = join(directory, name);
    try {
      const info = await lstat(target);
      if (!isStaleDirectorCoreTemp(info, cutoff)) {
        kept += 1;
        continue;
      }
      await rm(target, { recursive: true, force: true, maxRetries: 0 });
      removed += 1;
    } catch {
      kept += 1;
    }
  }
  return { removed, kept };
}

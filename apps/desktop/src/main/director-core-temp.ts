/**
 * The Director Core unpacks its sealed knowledge packages into fresh folders of the OS temp folder
 * (`h3-knowledge-XXXXXX`, and `int01-verified-XXXXXX` from the integration package inside them) the first time a
 * process plans a prompt, and never removes them: about 45 MB stay behind for every run of the app that generated.
 *
 * The app holds the single-instance lock, so at start no other instance of it is using such a folder. Folders
 * older than two days (a development tool or a test still running would be younger) are removed in the background;
 * a folder that cannot be removed is left for the next start. Nothing else in the temp folder is touched.
 */
import { readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OWNED = /^(?:h3-knowledge|int01-verified)-[A-Za-z0-9_-]{6}$/u;
export const DIRECTOR_CORE_TEMP_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

export async function sweepDirectorCoreTemp(
  options: { directory?: string; now?: number; maxAgeMs?: number } = {},
): Promise<{ removed: number; kept: number }> {
  const directory = options.directory ?? tmpdir();
  const limit = (options.now ?? Date.now()) - (options.maxAgeMs ?? DIRECTOR_CORE_TEMP_MAX_AGE_MS);
  let removed = 0;
  let kept = 0;
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return { removed, kept };
  }
  for (const name of names) {
    if (!OWNED.test(name)) continue;
    const target = join(directory, name);
    try {
      const info = await stat(target);
      if (!info.isDirectory() || info.mtimeMs > limit) {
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

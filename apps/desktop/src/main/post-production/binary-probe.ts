import { constants as fsConstants, accessSync, statSync } from 'node:fs';
import { join } from 'node:path';

export type MediaBinaryName = 'ffmpeg' | 'ffprobe';

export interface ResolveMediaBinaryOptions {
  readonly platform?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly resourcesPath?: string;
  readonly customPath?: string | null;
  readonly existsAndExecutable?: (candidatePath: string) => boolean;
}

export interface ResolvedMediaBinary {
  readonly found: boolean;
  readonly path: string | null;
  readonly source: 'custom' | 'env' | 'bundled' | 'path' | 'missing';
}

function defaultExecutableCheck(platform: string): (candidatePath: string) => boolean {
  return (candidatePath: string): boolean => {
    try {
      const stat = statSync(candidatePath);
      if (!stat.isFile()) return false;
      if (platform !== 'win32') {
        accessSync(candidatePath, fsConstants.X_OK);
      }
      return true;
    } catch {
      return false;
    }
  };
}

/**
 * [FIX-7a] Cross-platform media tool probe (Windows `.exe` vs macOS/Linux bare binary).
 * Defensively guards `process` globals so stripped unit-test stubs never throw.
 */
export function resolveMediaBinary(
  name: MediaBinaryName,
  options: ResolveMediaBinaryOptions = {},
): ResolvedMediaBinary {
  const proc =
    typeof process !== 'undefined'
      ? (process as unknown as {
          platform?: string;
          env?: Record<string, string | undefined>;
          resourcesPath?: string;
        })
      : undefined;

  const platform = options.platform ?? proc?.platform ?? 'linux';
  const env = options.env ?? proc?.env ?? {};
  const resourcesPath = options.resourcesPath ?? proc?.resourcesPath;
  const check = options.existsAndExecutable ?? defaultExecutableCheck(platform);
  const ext = platform === 'win32' ? '.exe' : '';
  const fileName = `${name}${ext}`;

  const custom = options.customPath?.trim();
  if (custom) {
    if (check(custom)) {
      return { found: true, path: custom, source: 'custom' };
    }
  }

  const envKey = name === 'ffmpeg' ? 'HAIRUIBO_FFMPEG_PATH' : 'HAIRUIBO_FFPROBE_PATH';
  const fromEnv = env[envKey]?.trim();
  if (fromEnv && check(fromEnv)) {
    return { found: true, path: fromEnv, source: 'env' };
  }

  if (resourcesPath) {
    const bundledCandidates = [
      join(resourcesPath, 'bin', fileName),
      join(resourcesPath, 'ffmpeg', fileName),
      join(resourcesPath, fileName),
    ];
    for (const candidate of bundledCandidates) {
      if (check(candidate)) {
        return { found: true, path: candidate, source: 'bundled' };
      }
    }
  }

  const rawPath = env['PATH'] ?? env['Path'] ?? '';
  const delimiter = platform === 'win32' ? ';' : ':';
  for (const dir of rawPath.split(delimiter)) {
    const cleanDir = dir.trim().replace(/^"(.*)"$/, '$1');
    if (!cleanDir) continue;
    const candidate = join(cleanDir, fileName);
    if (check(candidate)) {
      return { found: true, path: candidate, source: 'path' };
    }
  }

  return { found: false, path: null, source: 'missing' };
}

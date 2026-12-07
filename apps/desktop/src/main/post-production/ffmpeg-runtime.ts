import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { resolveMediaBinary, type ResolvedMediaBinary } from './binary-probe';

export interface ResolveFfmpegRuntimeOptions {
  readonly customPath?: string | null;
  readonly userDataPath?: string | null;
  readonly resourcesPath?: string;
  readonly platform?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly existsAndExecutable?: (candidatePath: string) => boolean;
}

export function managedFfmpegBinaryPath(userDataPath: string, platform?: string): string {
  const procPlatform =
    typeof process !== 'undefined'
      ? (process as unknown as { platform?: string }).platform
      : undefined;
  const targetPlatform = platform ?? procPlatform ?? 'linux';
  const ext = targetPlatform === 'win32' ? '.exe' : '';
  return join(userDataPath, 'tools', 'ffmpeg', 'bin', `ffmpeg${ext}`);
}

/**
 * [FIX-7a] Cross-platform FFmpeg binary discovery:
 * Settings custom path -> HAIRUIBO_FFMPEG_PATH env -> userData/tools/ffmpeg/bin -> bundled resources -> PATH.
 */
export function resolveFfmpegRuntime(
  options: ResolveFfmpegRuntimeOptions = {},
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
  const checker =
    options.existsAndExecutable ??
    ((candidate: string) => {
      try {
        return existsSync(candidate) && statSync(candidate).isFile();
      } catch {
        return false;
      }
    });

  // 1. Custom path or env or resources/PATH via binary-probe
  const directOrSystem = resolveMediaBinary('ffmpeg', {
    platform,
    ...(options.customPath !== undefined ? { customPath: options.customPath } : {}),
    ...(options.resourcesPath !== undefined ? { resourcesPath: options.resourcesPath } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.existsAndExecutable ? { existsAndExecutable: options.existsAndExecutable } : {}),
  });

  if (directOrSystem.source === 'custom' || directOrSystem.source === 'env') {
    return directOrSystem;
  }

  // 2. Managed userData/tools/ffmpeg/bin/
  if (options.userDataPath) {
    const managedPath = managedFfmpegBinaryPath(options.userDataPath, platform);
    if (checker(managedPath)) {
      return { found: true, path: managedPath, source: 'bundled' };
    }
  }

  return directOrSystem;
}

export interface InstallFfmpegBinaryOptions {
  readonly downloadUrl: string;
  readonly expectedSha256: string;
  readonly userDataPath: string;
  readonly platform?: string;
  readonly signal?: AbortSignal;
}

/**
 * Downloads an FFmpeg single-binary asset from an approved mirror, verifies SHA-256,
 * places it in `userData/tools/ffmpeg/bin/`, and applies `chmod 0o755` on POSIX hosts.
 */
export async function installFfmpegBinaryFromUrl(
  options: InstallFfmpegBinaryOptions,
): Promise<string> {
  const destPath = managedFfmpegBinaryPath(options.userDataPath, options.platform);
  const tempPath = `${destPath}.download`;
  mkdirSync(dirname(destPath), { recursive: true });

  const response = await fetch(options.downloadUrl, {
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok || !response.body) {
    throw new Error(`下载 FFmpeg 失败（HTTP ${response.status}）`);
  }

  await pipeline(
    Readable.fromWeb(response.body as never),
    createWriteStream(tempPath),
    ...(options.signal ? [{ signal: options.signal }] : []),
  );

  const actualSha = createHash('sha256').update(readFileSync(tempPath)).digest('hex').toLowerCase();
  if (actualSha !== options.expectedSha256.trim().toLowerCase()) {
    throw new Error(`FFmpeg 校验和不一致：期望 ${options.expectedSha256}，实际 ${actualSha}`);
  }

  const { renameSync } = await import('node:fs');
  renameSync(tempPath, destPath);

  const targetPlatform =
    options.platform ??
    (typeof process !== 'undefined'
      ? (process as unknown as { platform?: string }).platform
      : 'linux');
  if (targetPlatform !== 'win32') {
    chmodSync(destPath, 0o755);
  }
  return destPath;
}

export interface FfmpegRenderProgress {
  readonly pct: number;
  readonly outTimeMs: number;
  readonly totalDurationMs: number;
  readonly speed: string | null;
  readonly phase: 'preparing' | 'rendering' | 'done' | 'cancelled' | 'error';
  readonly message: string;
}

export function parseFfmpegProgressChunk(
  chunkText: string,
  totalDurationMs: number,
): FfmpegRenderProgress | null {
  const lines = chunkText.split(/\r?\n/);
  let outTimeMs: number | null = null;
  let speed: string | null = null;
  let ended = false;

  for (const line of lines) {
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key === 'out_time_us' || key === 'out_time_ms') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) {
        outTimeMs = Math.round(n / 1000);
      }
    } else if (key === 'speed' && val && val !== 'N/A') {
      speed = val;
    } else if (key === 'progress' && val === 'end') {
      ended = true;
    }
  }

  if (outTimeMs === null && !ended) return null;
  const safeTotal = Math.max(1, totalDurationMs);
  const resolvedMs = ended ? safeTotal : Math.min(safeTotal, outTimeMs ?? 0);
  const pct = ended ? 100 : Math.min(99, Math.round((resolvedMs / safeTotal) * 100));

  return {
    pct,
    outTimeMs: resolvedMs,
    totalDurationMs: safeTotal,
    speed,
    phase: ended ? 'done' : 'rendering',
    message: ended ? '渲染完成' : `正在编码出片（${pct}%${speed ? ` · ${speed}` : ''}）`,
  };
}

export type SpawnFfmpegLike = (
  command: string,
  args: readonly string[],
  options: { shell: false; windowsHide: boolean },
) => ChildProcess;

export interface RunFfmpegWithProgressOptions {
  readonly binPath: string;
  readonly args: readonly string[];
  readonly totalDurationMs: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: FfmpegRenderProgress) => void;
  readonly spawnFn?: SpawnFfmpegLike;
}

export async function runFfmpegWithProgress(
  options: RunFfmpegWithProgressOptions,
): Promise<{ readonly stderrTail: string }> {
  const spawnImpl: SpawnFfmpegLike =
    options.spawnFn ??
    ((cmd, args, opts) => spawn(cmd, [...args], opts));

  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('渲染已取消'));
      return;
    }

    const child = spawnImpl(options.binPath, options.args, {
      shell: false,
      windowsHide: true,
    });

    let stderrTail = '';
    let settled = false;

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore kill error */
      }
      if (!settled) {
        settled = true;
        options.onProgress?.({
          pct: 0,
          outTimeMs: 0,
          totalDurationMs: Math.max(1, options.totalDurationMs),
          speed: null,
          phase: 'cancelled',
          message: '渲染已取消',
        });
        reject(new Error('渲染已取消'));
      }
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const parsed = parseFfmpegProgressChunk(String(chunk), options.totalDurationMs);
      if (parsed) options.onProgress?.(parsed);
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderrTail = `${stderrTail}${String(chunk)}`.slice(-4000);
    });

    child.on('error', (err) => {
      options.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });

    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve({ stderrTail });
      } else {
        reject(
          new Error(`FFmpeg 渲染失败（退出码 ${String(code)}）：${stderrTail.trim() || '未知错误'}`),
        );
      }
    });
  });
}

function extractFfmpegFromZipBuffer(zipBuf: Buffer, binaryFilename: string): Buffer | null {
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65558); i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;
  const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const cdEnd = Math.min(zipBuf.length, cdOffset + cdSize);
  let pos = cdOffset;
  const { inflateRawSync } = require('node:zlib') as typeof import('node:zlib');

  while (pos + 46 <= cdEnd) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
    const entryName = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    const base = entryName.split(/[\\/]/).pop()?.toLowerCase();
    if (base !== binaryFilename.toLowerCase()) continue;
    if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const slice = zipBuf.subarray(dataStart, dataStart + compSize);
    if (method === 0) return Buffer.from(slice);
    if (method === 8) return inflateRawSync(slice);
  }
  return null;
}

export interface InstallPortableFfmpegResult {
  readonly found: boolean;
  readonly path: string | null;
  readonly source: ResolvedMediaBinary['source'];
  readonly installedNow: boolean;
  readonly message: string;
}

/**
 * Ensures FFmpeg is available by inspecting existing runtimes and, when missing,
 * downloading a portable FFmpeg build (ZIP archive or raw binary) into `userData/tools/ffmpeg/bin/`.
 */
export async function installPortableFfmpeg(options: {
  readonly userDataPath: string;
  readonly downloadUrl?: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<InstallPortableFfmpegResult> {
  const targetPlatform =
    options.platform ??
    (typeof process !== 'undefined' ? (process as unknown as { platform?: string }).platform : 'win32') ??
    'win32';
  const existing = resolveFfmpegRuntime({
    userDataPath: options.userDataPath,
    platform: targetPlatform,
  });
  if (existing.found && existing.path) {
    return {
      found: true,
      path: existing.path,
      source: existing.source,
      installedNow: false,
      message: `已就绪（${existing.source}）：${existing.path}`,
    };
  }

  const defaultUrl =
    process.env['HAIRUIBO_FFMPEG_DOWNLOAD_URL']?.trim() ||
    (targetPlatform === 'win32'
      ? 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
      : targetPlatform === 'darwin'
        ? 'https://evermeet.cx/ffmpeg/getrelease/zip'
        : '');
  const url = options.downloadUrl?.trim() || defaultUrl;
  if (!url) {
    throw new Error('当前系统暂无内置便携 FFmpeg 下载源，请手动安装 FFmpeg 并加入系统 PATH。');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    redirect: 'follow',
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) {
    throw new Error(`下载便携版 FFmpeg 失败（HTTP ${response.status}）`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const destPath = managedFfmpegBinaryPath(options.userDataPath, targetPlatform);
  const binName = targetPlatform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  mkdirSync(dirname(destPath), { recursive: true });

  const { writeFileSync } = await import('node:fs');
  const isZip = bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50;
  if (isZip) {
    const extracted = extractFfmpegFromZipBuffer(bytes, binName);
    if (!extracted || extracted.length < 1024) {
      throw new Error(`下载压缩包中未找到有效 ${binName} 可执行文件`);
    }
    writeFileSync(destPath, extracted);
  } else {
    writeFileSync(destPath, bytes);
  }

  if (targetPlatform !== 'win32') {
    chmodSync(destPath, 0o755);
  }

  return {
    found: true,
    path: destPath,
    source: 'bundled',
    installedNow: true,
    message: `便携版 FFmpeg 已自动安装到：${destPath}`,
  };
}

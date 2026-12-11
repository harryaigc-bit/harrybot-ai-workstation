import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { createInflateRaw } from 'node:zlib';
import { dirname, join } from 'node:path';
import { resolveMediaBinary, type ResolvedMediaBinary } from './binary-probe';
const MAX_FFMPEG_DOWNLOAD_BYTES = 250 * 1024 * 1024;
const MIN_FFMPEG_BINARY_BYTES = 64 * 1024;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
// Update the versioned URL and archive digest together when upgrading FFmpeg.
// Windows digest: https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip.sha256
const PORTABLE_FFMPEG_RELEASES: Readonly<Record<string, { url: string; sha256: string }>> = {
  win32: {
    url: 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip',
    sha256: 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',
  },
};
function hasValidExecutableMagic(filePath: string, platform: string): boolean {
  let fd: number | null = null;
  try {
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size < MIN_FFMPEG_BINARY_BYTES) return false;
    fd = openSync(filePath, 'r');
    const head = Buffer.alloc(4);
    if (readSync(fd, head, 0, 4, 0) < 4) return false;
    if (platform === 'win32') return head[0] === 0x4d && head[1] === 0x5a; // MZ
    return head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46; // ELF
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* ignore close failure */
      }
    }
  }
}
function defaultVerifyFfmpegBinary(binPath: string): boolean {
  try {
    const res = spawnSync(binPath, ['-version'], {
      stdio: 'ignore',
      timeout: 8000,
      shell: false,
      windowsHide: true,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}
async function streamToFileWithHashAndLimit(
  response: Response,
  destTempPath: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ readonly sha256: string; readonly bytes: number }> {
  const headerLen = Number(response.headers.get('content-length'));
  if (Number.isFinite(headerLen) && headerLen > maxBytes) {
    throw new Error(`下载体积超出上限（${Math.round(headerLen / (1024 * 1024))}MB > ${Math.round(maxBytes / (1024 * 1024))}MB）`);
  }
  if (!response.body) {
    throw new Error('下载响应体为空。');
  }
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  const stream = createWriteStream(destTempPath, { mode: 0o755 });
  let total = 0;
  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      if (signal?.aborted) throw new Error('下载已取消');
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new Error(`下载体积超出 ${Math.round(maxBytes / (1024 * 1024))}MB 安全上限`);
      }
      hash.update(value);
      const chunkBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      if (!stream.write(chunkBuf)) {
        await new Promise<void>((resolve, reject) => {
          stream.once('drain', resolve);
          stream.once('error', reject);
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      stream.once('close', resolve);
      stream.once('error', reject);
      stream.end();
    });
    return { sha256: hash.digest('hex').toLowerCase(), bytes: total };
  } catch (err) {
    await new Promise<void>((resolve) => {
      if (stream.closed || stream.destroyed) {
        stream.destroy();
        resolve();
        return;
      }
      stream.once('close', () => resolve());
      stream.destroy();
    });
    try {
      rmSync(destTempPath, { force: true, maxRetries: 3, retryDelay: 20 });
    } catch {
      /* ignore temp cleanup error */
    }
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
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
export function managedFfprobeBinaryPath(userDataPath: string, platform?: string): string {
  const procPlatform =
    typeof process !== 'undefined'
      ? (process as unknown as { platform?: string }).platform
      : undefined;
  const targetPlatform = platform ?? procPlatform ?? 'linux';
  const ext = targetPlatform === 'win32' ? '.exe' : '';
  return join(userDataPath, 'tools', 'ffmpeg', 'bin', `ffprobe${ext}`);
}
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
    ((candidate: string) => hasValidExecutableMagic(candidate, platform));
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
  readonly maxBytes?: number;
  readonly verifyBinary?: (binPath: string) => boolean;
}
export async function installFfmpegBinaryFromUrl(
  options: InstallFfmpegBinaryOptions,
): Promise<string> {
  const expected = options.expectedSha256.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(expected)) {
    throw new Error('FFmpeg 缺少有效的 SHA-256 校验值，已拒绝安装。');
  }
  const targetPlatform =
    options.platform ??
    (typeof process !== 'undefined'
      ? (process as unknown as { platform?: string }).platform
      : 'linux') ??
    'linux';
  const destPath = managedFfmpegBinaryPath(options.userDataPath, options.platform);
  const tempPath = `${destPath}.download.${Date.now()}.${randomUUID()}`;
  mkdirSync(dirname(destPath), { recursive: true });
  try {
    const response = await fetch(options.downloadUrl, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!response.ok || !response.body) {
      throw new Error(`下载 FFmpeg 失败（HTTP ${response.status}）`);
    }
    const { sha256: actualSha } = await streamToFileWithHashAndLimit(
      response,
      tempPath,
      options.maxBytes ?? MAX_FFMPEG_DOWNLOAD_BYTES,
      options.signal,
    );
    if (actualSha !== expected) {
      throw new Error(`FFmpeg 校验和不一致：期望 ${expected}，实际 ${actualSha}`);
    }
    const verifyFn = options.verifyBinary ?? defaultVerifyFfmpegBinary;
    if (!hasValidExecutableMagic(tempPath, targetPlatform) || !verifyFn(tempPath)) {
      throw new Error('FFmpeg 二进制校验或试运行失败，已放弃安装。');
    }
    renameSync(tempPath, destPath);
    if (targetPlatform !== 'win32') {
      chmodSync(destPath, 0o755);
    }
    return destPath;
  } finally {
    rmSync(tempPath, { force: true });
  }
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
  /** Keep output cleanup behind process exit when a caller owns a temporary file. */
  readonly waitForExitOnAbort?: boolean;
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
    let stdoutBuffer = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const clearKillTimer = (): void => {
      if (killTimer !== null) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };
    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore kill error */
      }
      if (killTimer === null) {
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            /* ignore force-kill error */
          }
        }, 3000);
        killTimer.unref?.();
      }
      if (!settled) {
        options.onProgress?.({
          pct: 0,
          outTimeMs: 0,
          totalDurationMs: Math.max(1, options.totalDurationMs),
          speed: null,
          phase: 'cancelled',
          message: '渲染已取消',
        });
        if (!options.waitForExitOnAbort) {
          settled = true;
          reject(new Error('渲染已取消'));
        }
      }
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdoutBuffer += String(chunk);
      const lastNewline = stdoutBuffer.lastIndexOf('\n');
      if (lastNewline < 0) return;
      const completeText = stdoutBuffer.slice(0, lastNewline);
      stdoutBuffer = stdoutBuffer.slice(lastNewline + 1);
      const parsed = parseFfmpegProgressChunk(completeText, options.totalDurationMs);
      if (parsed) options.onProgress?.(parsed);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderrTail = `${stderrTail}${String(chunk)}`.slice(-4000);
    });
    child.on('error', (err) => {
      clearKillTimer();
      options.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });
    child.on('close', (code) => {
      clearKillTimer();
      options.signal?.removeEventListener('abort', onAbort);
      if (stdoutBuffer.trim()) {
        const parsed = parseFfmpegProgressChunk(stdoutBuffer, options.totalDurationMs);
        if (parsed) options.onProgress?.(parsed);
        stdoutBuffer = '';
      }
      if (settled) return;
      settled = true;
      if (options.signal?.aborted) {
        reject(new Error('渲染已取消'));
      } else if (code === 0) {
        resolve({ stderrTail });
      } else {
        reject(
          new Error(`FFmpeg 渲染失败（退出码 ${String(code)}）：${stderrTail.trim() || '未知错误'}`),
        );
      }
    });
  });
}
async function extractBinaryFromZip(
  archivePath: string,
  outputPath: string,
  binaryFilename: string,
  maxBytes: number,
  signal?: AbortSignal,
  required = true,
): Promise<boolean> {
  const fileSize = statSync(archivePath).size;
  const fd = openSync(archivePath, 'r');
  const read = (offset: number, size: number): Buffer => {
    if (offset < 0 || size < 0 || offset + size > fileSize) throw new Error('FFmpeg ZIP 条目越界');
    const data = Buffer.alloc(size);
    if (readSync(fd, data, 0, size, offset) !== size) throw new Error('FFmpeg ZIP 不完整');
    return data;
  };
  let entry: { start: number; size: number; method: number } | undefined;
  try {
    const tail = read(Math.max(0, fileSize - 65557), Math.min(fileSize, 65557));
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('FFmpeg ZIP 缺少目录');
    const count = tail.readUInt16LE(eocd + 10);
    const end = tail.readUInt32LE(eocd + 16) + tail.readUInt32LE(eocd + 12);
    if (end > fileSize || count === 0xffff) throw new Error('FFmpeg ZIP 目录无效');
    let pos = tail.readUInt32LE(eocd + 16);
    const targetLower = binaryFilename.toLowerCase();
    for (let i = 0; i < count && pos + 46 <= end; i += 1) {
      const header = read(pos, 46);
      if (header.readUInt32LE(0) !== 0x02014b50) throw new Error('FFmpeg ZIP 目录无效');
      const nameLen = header.readUInt16LE(28);
      const name = read(pos + 46, nameLen).toString('utf8');
      pos += 46 + nameLen + header.readUInt16LE(30) + header.readUInt16LE(32);
      if (pos > end) throw new Error('FFmpeg ZIP 目录越界');
      const parts = name.split(/[\\/]/).filter(Boolean);
      const base = parts[parts.length - 1]?.toLowerCase();
      if (base !== targetLower) continue;
      if (parts.length >= 2 && parts[parts.length - 2]!.toLowerCase() !== 'bin' && entry) continue;
      const method = header.readUInt16LE(10);
      if (header.readUInt32LE(24) > maxBytes) throw new Error('FFmpeg 解压体积超出安全上限');
      if ((header.readUInt16LE(8) & 1) || (method !== 0 && method !== 8)) throw new Error('FFmpeg ZIP 压缩方式不支持');
      const localOffset = header.readUInt32LE(42);
      const local = read(localOffset, 30);
      if (local.readUInt32LE(0) !== 0x04034b50) throw new Error('FFmpeg ZIP 本地条目无效');
      const start = localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const size = header.readUInt32LE(20);
      if (size === 0 || start + size > fileSize) throw new Error('FFmpeg ZIP 数据越界');
      entry = { start, size, method };
      if (parts.length < 2 || parts[parts.length - 2]!.toLowerCase() === 'bin') break;
    }
  } finally { closeSync(fd); }
  if (!entry) {
    if (!required) return false;
    throw new Error(`下载压缩包中未找到有效 ${binaryFilename} 可执行文件`);
  }
  const input = createReadStream(archivePath, { start: entry.start, end: entry.start + entry.size - 1, highWaterMark: 64 * 1024 });
  const output = createWriteStream(outputPath, { mode: 0o755, highWaterMark: 64 * 1024 });
  let bytes = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) done(new Error('FFmpeg 解压体积超出安全上限'));
      else done(null, chunk);
    },
  });
  if (entry.method === 8) await pipeline(input, createInflateRaw(), limiter, output, { signal });
  else await pipeline(input, limiter, output, { signal });
  return true;
}
export interface InstallPortableFfmpegResult {
  readonly found: boolean;
  readonly path: string | null;
  readonly source: ResolvedMediaBinary['source'];
  readonly installedNow: boolean;
  readonly message: string;
}
export async function installPortableFfmpeg(options: {
  readonly userDataPath: string;
  readonly downloadUrl?: string;
  readonly expectedSha256?: string;
  readonly maxBytes?: number;
  readonly platform?: string;
  readonly arch?: string;
  readonly signal?: AbortSignal;
  readonly requireProbe?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly verifyBinary?: (binPath: string) => boolean;
}): Promise<InstallPortableFfmpegResult> {
  const targetPlatform =
    options.platform ??
    (typeof process !== 'undefined' ? (process as unknown as { platform?: string }).platform : 'win32') ??
    'win32';
  const verifyFn = options.verifyBinary ?? defaultVerifyFfmpegBinary;
  const existing = resolveFfmpegRuntime({
    userDataPath: options.userDataPath,
    platform: targetPlatform,
    existsAndExecutable: (candidate) =>
      hasValidExecutableMagic(candidate, targetPlatform) && verifyFn(candidate),
  });
  const existingProbe = (): boolean => {
    const name = targetPlatform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
    const candidates = [
      ...(existing.path ? [join(dirname(existing.path), name)] : []),
      managedFfprobeBinaryPath(options.userDataPath, targetPlatform),
    ];
    return candidates.some((candidate) => hasValidExecutableMagic(candidate, targetPlatform) && verifyFn(candidate));
  };
  if (existing.found && existing.path && (!options.requireProbe || existingProbe())) {
    return {
      found: true,
      path: existing.path,
      source: existing.source,
      installedNow: false,
      message: `已就绪（${existing.source}）：${existing.path}`,
    };
  }
  const release = PORTABLE_FFMPEG_RELEASES[targetPlatform];
  const customUrl = options.downloadUrl?.trim() || process.env['HAIRUIBO_FFMPEG_DOWNLOAD_URL']?.trim();
  const url = customUrl || release?.url;
  if (!url) {
    throw new Error('当前系统暂无内置便携 FFmpeg 下载源，请手动安装 FFmpeg 并加入系统 PATH。');
  }
  const expectedSha = (
    options.expectedSha256 ??
    process.env['HAIRUIBO_FFMPEG_SHA256'] ??
    (!customUrl ? release?.sha256 : undefined) ??
    ''
  ).trim().toLowerCase();
  if (!SHA256_HEX_RE.test(expectedSha)) {
    throw new Error('便携版 FFmpeg 安装缺少有效的 SHA-256 校验值（HAIRUIBO_FFMPEG_SHA256），已拒绝执行未校验下载。');
  }
  const destPath = managedFfmpegBinaryPath(options.userDataPath, targetPlatform);
  const probeDestPath = managedFfprobeBinaryPath(options.userDataPath, targetPlatform);
  const maxBytes = options.maxBytes ?? MAX_FFMPEG_DOWNLOAD_BYTES;
  const tempDownloadPath = `${destPath}.download.${Date.now()}.${randomUUID()}`;
  const tempExtractedPath = `${destPath}.extracted.${Date.now()}.${randomUUID()}`;
  const tempProbeExtractedPath = `${probeDestPath}.extracted.${Date.now()}.${randomUUID()}`;
  mkdirSync(dirname(destPath), { recursive: true });
  try {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(url, {
      redirect: 'follow',
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!response.ok) {
      throw new Error(`下载便携版 FFmpeg 失败（HTTP ${response.status}）`);
    }
    const { sha256: actualSha } = await streamToFileWithHashAndLimit(
      response,
      tempDownloadPath,
      maxBytes,
      options.signal,
    );
    if (actualSha !== expectedSha) {
      throw new Error(`FFmpeg 安装包 SHA-256 校验失败：期望 ${expectedSha}，实际 ${actualSha}`);
    }
    const binName = targetPlatform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const probeBinName = targetPlatform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
    const header = Buffer.alloc(4);
    const fd = openSync(tempDownloadPath, 'r');
    let isZip: boolean;
    try { isZip = readSync(fd, header, 0, 4, 0) === 4 && header.readUInt32LE(0) === 0x04034b50; }
    finally { closeSync(fd); }
    let stageBinPath = tempDownloadPath;
    let hasStagedProbe = false;
    if (isZip) {
      await extractBinaryFromZip(tempDownloadPath, tempExtractedPath, binName, maxBytes, options.signal, true);
      const extractedSize = statSync(tempExtractedPath).size;
      if (extractedSize < MIN_FFMPEG_BINARY_BYTES || extractedSize > maxBytes) {
        throw new Error(`下载压缩包中未找到有效 ${binName} 可执行文件`);
      }
      stageBinPath = tempExtractedPath;
      const probeFound = await extractBinaryFromZip(
        tempDownloadPath,
        tempProbeExtractedPath,
        probeBinName,
        maxBytes,
        options.signal,
        false,
      );
      if (probeFound) {
        const probeSize = statSync(tempProbeExtractedPath).size;
        if (
          probeSize < MIN_FFMPEG_BINARY_BYTES ||
          probeSize > maxBytes ||
          !hasValidExecutableMagic(tempProbeExtractedPath, targetPlatform) ||
          !verifyFn(tempProbeExtractedPath)
        ) {
          throw new Error(`下载的 ${probeBinName} 未通过可执行校验，已清理临时文件。`);
        }
        hasStagedProbe = true;
      }
    }
    if (options.requireProbe && !hasStagedProbe) {
      throw new Error('便携版安装包缺少 ffprobe。');
    }
    if (!hasValidExecutableMagic(stageBinPath, targetPlatform) || !verifyFn(stageBinPath)) {
      throw new Error(`下载的 ${binName} 未通过可执行校验，已清理临时文件。`);
    }
    renameSync(stageBinPath, destPath);
    if (targetPlatform !== 'win32') {
      chmodSync(destPath, 0o755);
    }
    if (hasStagedProbe) {
      renameSync(tempProbeExtractedPath, probeDestPath);
      if (targetPlatform !== 'win32') {
        chmodSync(probeDestPath, 0o755);
      }
    }
    return {
      found: true,
      path: destPath,
      source: 'bundled',
      installedNow: true,
      message: `便携版 FFmpeg 已自动安装到：${destPath}`,
    };
  } finally {
    rmSync(tempDownloadPath, { force: true });
    rmSync(tempExtractedPath, { force: true });
    rmSync(tempProbeExtractedPath, { force: true });
  }
}

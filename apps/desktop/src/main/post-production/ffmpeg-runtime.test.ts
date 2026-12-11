import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installPortableFfmpeg,
  managedFfmpegBinaryPath,
  resolveFfmpegRuntime,
  runFfmpegWithProgress,
} from './ffmpeg-runtime';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('M1/L2/L15 FFmpeg runtime security and buffering', () => {
  it('report-34: same-millisecond concurrent installs do not share temporary files', async () => {
    vi.stubEnv('PATH', ''); vi.stubEnv('Path', ''); vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
    vi.spyOn(Date, 'now').mockReturnValue(123456);
    const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-concurrent-'));
    tempDirs.push(dir);
    const payload = Buffer.alloc(70 * 1024); payload.write('MZ');
    const hash = createHash('sha256').update(payload).digest('hex');
    const options = { userDataPath: dir, platform: 'win32', downloadUrl: 'https://test.invalid/ffmpeg.exe',
      expectedSha256: hash, verifyBinary: () => true,
      fetchImpl: async () => new Response(payload),
    };
    const results = await Promise.allSettled([installPortableFfmpeg(options), installPortableFfmpeg(options)]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin'))).toEqual(['ffmpeg.exe']);
  });
  it.skipIf(process.env['FFMPEG_LIVE_INSTALL_TEST'] !== '1' || process.platform !== 'win32')(
    'new-N1: installs default release in a clean environment and executes -version', async () => {
      vi.stubEnv('PATH', '');
      vi.stubEnv('Path', '');
      vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
      vi.stubEnv('HAIRUIBO_FFMPEG_SHA256', undefined);
      vi.stubEnv('HAIRUIBO_FFMPEG_DOWNLOAD_URL', undefined);
      const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-n1-live-'));
      tempDirs.push(dir);
      const result = await installPortableFfmpeg({ userDataPath: dir });
      expect(result.installedNow).toBe(true);
      const version = spawnSync(result.path!, ['-version'], { encoding: 'utf8', windowsHide: true });
      expect(version.status).toBe(0);
      expect(version.stdout).toContain('ffmpeg version');
      expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin')).sort()).toEqual(['ffmpeg.exe', 'ffprobe.exe']);
      console.info(version.stdout.split('\n')[0]);
    }, 180_000,
  );

  it('new-N1: default installer reaches pinned download without checksum configuration', async () => {
    vi.stubEnv('PATH', '');
    vi.stubEnv('Path', '');
    vi.stubEnv('HAIRUIBO_FFMPEG_PATH', '');
    vi.stubEnv('HAIRUIBO_FFMPEG_SHA256', undefined);
    vi.stubEnv('HAIRUIBO_FFMPEG_DOWNLOAD_URL', undefined);
    const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-n1-default-'));
    tempDirs.push(dir);
    const fetchImpl = vi.fn(async (_url: unknown) => new Response('tampered archive'));
    await expect(installPortableFfmpeg({ userDataPath: dir, platform: 'win32', fetchImpl }))
      .rejects.toThrow(/安装包 SHA-256 校验失败/u);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(String(fetchImpl.mock.calls[0]?.[0])).toMatch(/ffmpeg-\d+\.\d+.*\.zip$/u);
    expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin'))).toEqual([]);
  });

  it('rejects truncated or corrupt binary in resolveFfmpegRuntime', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-m1-corrupt-'));
    tempDirs.push(dir);
    const binPath = managedFfmpegBinaryPath(dir, 'win32');
    mkdirSync(join(dir, 'tools', 'ffmpeg', 'bin'), { recursive: true });
    writeFileSync(binPath, Buffer.from('corrupt-small-payload'));

    const resolved = resolveFfmpegRuntime({
      userDataPath: dir,
      platform: 'win32',
      env: {},
    });
    expect(resolved.source).not.toBe('bundled');
  });

  it('refuses unverified installPortableFfmpeg download without SHA-256 checksum', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-m1-nochecksum-'));
    tempDirs.push(dir);
    const fetchSpy = vi.fn();
    await expect(
      installPortableFfmpeg({
        userDataPath: dir,
        platform: 'win32',
        downloadUrl: 'https://example.invalid/ffmpeg.exe',
        fetchImpl: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/SHA-256/u);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('aborts oversized download, cleans up temp files on SHA mismatch, and installs valid verified binary', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-m1-stream-'));
    tempDirs.push(dir);

    const payload = Buffer.alloc(70 * 1024, 0x90);
    payload[0] = 0x4d;
    payload[1] = 0x5a;
    const goodSha = createHash('sha256').update(payload).digest('hex');

    // 1. Oversized stream rejected cleanly with zero temp files left behind
    const bigFetch = vi.fn(async () => new Response(payload, { status: 200 }));
    await expect(
      installPortableFfmpeg({
        userDataPath: dir,
        platform: 'win32',
        downloadUrl: 'https://example.invalid/ffmpeg.exe',
        expectedSha256: goodSha,
        maxBytes: 1024,
        fetchImpl: bigFetch as unknown as typeof fetch,
        verifyBinary: () => true,
      }),
    ).rejects.toThrow(/上限/u);
    const binDir = join(dir, 'tools', 'ffmpeg', 'bin');
    expect(existsSync(binDir) ? readdirSync(binDir) : []).toEqual([]);

    // 2. Checksum mismatch rejected without running verifyBinary and cleans temp file
    const verifySpy = vi.fn(() => true);
    const mismatchFetch = vi.fn(async () => new Response(payload, { status: 200 }));
    await expect(
      installPortableFfmpeg({
        userDataPath: dir,
        platform: 'win32',
        downloadUrl: 'https://example.invalid/ffmpeg.exe',
        expectedSha256: '0'.repeat(64),
        fetchImpl: mismatchFetch as unknown as typeof fetch,
        verifyBinary: verifySpy,
      }),
    ).rejects.toThrow(/校验失败/u);
    expect(verifySpy).not.toHaveBeenCalled();
    expect(readdirSync(binDir)).toEqual([]);

    // 3. Valid payload with matching SHA-256 passes and lands atomically
    const goodFetch = vi.fn(async () => new Response(payload, { status: 200 }));
    const res = await installPortableFfmpeg({
      userDataPath: dir,
      platform: 'win32',
      downloadUrl: 'https://example.invalid/ffmpeg.exe',
      expectedSha256: goodSha,
      fetchImpl: goodFetch as unknown as typeof fetch,
      verifyBinary: verifySpy,
    });
    expect(res.found).toBe(true);
    expect(res.installedNow).toBe(true);
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(readdirSync(binDir)).toEqual(['ffmpeg.exe']);
  });

  it('buffers partial stdout lines across progress chunks (L15)', async () => {
    const updates: number[] = [];
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: ReturnType<typeof vi.fn>;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = vi.fn();

    const promise = runFfmpegWithProgress({
      binPath: 'ffmpeg',
      args: [],
      totalDurationMs: 10_000,
      onProgress: (p) => updates.push(p.pct),
      spawnFn: () => child as never,
    });

    // Split `out_time_ms=5000000\n` across two chunks so unbuffered parsing would misread `5000` (0%)
    child.stdout.emit('data', Buffer.from('out_time_ms=500'));
    child.stdout.emit('data', Buffer.from('0000\nprogress=continue\n'));
    child.emit('close', 0);

    await promise;
    expect(updates).toContain(50);
  });
});

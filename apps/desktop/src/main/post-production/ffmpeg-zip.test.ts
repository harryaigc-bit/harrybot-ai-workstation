import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, expect, it, vi } from 'vitest';
import { installPortableFfmpeg } from './ffmpeg-runtime';

const reads = vi.hoisted(() => ({ wholeArchive: 0, extractedSize: 0 }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, createWriteStream: (...args: Parameters<typeof fs.createWriteStream>) => {
    const stream = fs.createWriteStream(...args);
    if (String(args[0]).includes('.extracted.')) stream.once('close', () => {
      reads.extractedSize = fs.statSync(args[0]).size;
    });
    return stream;
  }, readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
    if (String(args[0]).includes('.download.')) reads.wholeArchive += 1;
    return fs.readFileSync(...args);
  } };
});
afterEach(() => vi.unstubAllEnvs());
it('new-S4: stops inflation at 1 MiB even when the ZIP directory understates the size', async () => {
  vi.stubEnv('PATH', ''); vi.stubEnv('Path', ''); vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
  const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-zip-limit-'));
  try {
    const zip = new AdmZip(); zip.addFile('ffmpeg.exe', Buffer.alloc(16 * 1024 * 1024));
    const archive = zip.toBuffer();
    const central = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    archive.writeUInt32LE(70 * 1024, central + 24);
    const verifyBinary = vi.fn(() => true);
    await expect(installPortableFfmpeg({
      userDataPath: dir, platform: 'win32', downloadUrl: 'https://test.invalid/bomb.zip', maxBytes: 1024 * 1024,
      expectedSha256: createHash('sha256').update(archive).digest('hex'),
      fetchImpl: async () => new Response(archive), verifyBinary,
    })).rejects.toThrow(/解压.*上限/u);
    expect(reads.extractedSize).toBeLessThanOrEqual(1024 * 1024);
    expect(verifyBinary).not.toHaveBeenCalled();
    expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin'))).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
it.skipIf(!process.env['FFMPEG_LARGE_ZIP_FILE'])('report-27: 250 MB archive stays within a 128 MiB RSS growth budget', async () => {
  vi.stubEnv('PATH', ''); vi.stubEnv('Path', ''); vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
  const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-largezip-'));
  const archive = process.env['FFMPEG_LARGE_ZIP_FILE']!;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const baseline = process.memoryUsage().rss;
  let peak = baseline;
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
  try {
    const result = await installPortableFfmpeg({
      userDataPath: dir, platform: 'win32', downloadUrl: 'https://test.invalid/large.zip',
      expectedSha256: hash.digest('hex'),
      fetchImpl: async () => new Response(Readable.toWeb(createReadStream(archive)) as ReadableStream),
      verifyBinary: () => true,
    });
    expect(result.installedNow).toBe(true);
    expect(peak - baseline).toBeLessThan(128 * 1024 * 1024);
    console.info('large ZIP peak RSS increase bytes:', peak - baseline);
  } finally { clearInterval(timer); rmSync(dir, { recursive: true, force: true }); }
}, 60_000);
it('report-27: extracts a ZIP without reading the whole archive into memory', async () => {
  vi.stubEnv('PATH', ''); vi.stubEnv('Path', ''); vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
  const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-streamzip-'));
  try {
    const payload = Buffer.alloc(70 * 1024, 0x90); payload.write('MZ');
    const zip = new AdmZip(); zip.addFile('release/bin/ffmpeg.exe', payload);
    const archive = zip.toBuffer();
    const result = await installPortableFfmpeg({
      userDataPath: dir, platform: 'win32', downloadUrl: 'https://test.invalid/archive.zip',
      expectedSha256: createHash('sha256').update(archive).digest('hex'),
      fetchImpl: async () => new Response(archive), verifyBinary: () => true,
    });
    expect(result.installedNow).toBe(true);
    expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin'))).toEqual(['ffmpeg.exe']);
    expect(reads.wholeArchive).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('extracts and validates both ffmpeg.exe and ffprobe.exe from a portable Windows ZIP', async () => {
  vi.stubEnv('PATH', ''); vi.stubEnv('Path', ''); vi.stubEnv('HAIRUIBO_FFMPEG_PATH', undefined);
  const dir = mkdtempSync(join(tmpdir(), 'ffmpeg-probe-zip-'));
  try {
    const ffmpegPayload = Buffer.alloc(70 * 1024, 0x90); ffmpegPayload.write('MZ');
    const ffprobePayload = Buffer.alloc(68 * 1024, 0x90); ffprobePayload.write('MZ');
    const zip = new AdmZip();
    zip.addFile('ffmpeg-9.1-essentials_build/bin/ffmpeg.exe', ffmpegPayload);
    zip.addFile('ffmpeg-9.1-essentials_build/bin/ffprobe.exe', ffprobePayload);
    const archive = zip.toBuffer();
    const verified: string[] = [];
    const result = await installPortableFfmpeg({
      userDataPath: dir,
      platform: 'win32',
      downloadUrl: 'https://test.invalid/archive-with-probe.zip',
      expectedSha256: createHash('sha256').update(archive).digest('hex'),
      fetchImpl: async () => new Response(archive),
      verifyBinary: (p) => { verified.push(p); return true; },
    });
    expect(result.installedNow).toBe(true);
    expect(verified).toHaveLength(2);
    expect(readdirSync(join(dir, 'tools', 'ffmpeg', 'bin')).sort()).toEqual(['ffmpeg.exe', 'ffprobe.exe']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

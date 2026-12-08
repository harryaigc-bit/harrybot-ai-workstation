import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, expect, it, vi } from 'vitest';
import { installPortableFfmpeg } from './ffmpeg-runtime';

const reads = vi.hoisted(() => ({ wholeArchive: 0 }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
    if (String(args[0]).includes('.download.')) reads.wholeArchive += 1;
    return fs.readFileSync(...args);
  } };
});
afterEach(() => vi.unstubAllEnvs());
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

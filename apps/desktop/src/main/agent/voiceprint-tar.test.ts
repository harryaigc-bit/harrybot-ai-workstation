import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { extractTarArchive } from './voiceprint-tts-manager';
const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
function archive(name: string, type = '0', link = '') {
  const root = mkdtempSync(join(tmpdir(), 'voice-tar-')); roots.push(root);
  const header = Buffer.alloc(512);
  header.write(name); header.write('0000644\0', 100); header.write('0000000\0', 108); header.write('0000000\0', 116);
  header.write(type === '0' ? '00000000002\0' : '00000000000\0', 124); header.write('00000000000\0', 136); header.fill(32, 148, 156);
  header.write(type, 156); header.write(link, 157); header.write('ustar\0', 257); header.write('00', 263);
  const sum = header.reduce((a, b) => a + b, 0); header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const payload = Buffer.alloc(512); payload.write('ok');
  const path = join(root, 'fixture.tar.gz'); writeFileSync(path, gzipSync(Buffer.concat([header, ...(type === '0' ? [payload] : []), Buffer.alloc(1024)])));
  return { path, dest: join(root, 'out') };
}
it.each([['../escape', '0', ''], ['/absolute', '0', ''], ['pkg/link', '2', '../../escape'], ['pkg/hard', '1', '../escape']])('rejects unsafe tar %s before extracting', async (name, type, link) => {
  const fixture = archive(name!, type!, link!);
  await expect(extractTarArchive(fixture.path, fixture.dest)).rejects.toThrow(/unsafe|不安全/);
  expect(existsSync(fixture.dest)).toBe(false);
});
it('extracts a regular package', async () => {
  const fixture = archive('package/file.txt');
  await extractTarArchive(fixture.path, fixture.dest);
  expect(readFileSync(join(fixture.dest, 'file.txt'), 'utf8')).toBe('ok');
});

import { closeSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { probeMediaFile } from './media-probe';

it('report-14: reads a tail moov after an 8 MiB mdat without ffprobe', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mp4-tail-'));
  try {
    const path = join(dir, 'non-faststart.mp4');
    const fd = openSync(path, 'w');
    try {
      const mdat = Buffer.alloc(8);
      mdat.writeUInt32BE(8 * 1024 * 1024);
      mdat.write('mdat', 4);
      writeSync(fd, mdat, 0, mdat.length, 0);
      const moov = Buffer.alloc(40);
      moov.writeUInt32BE(40, 0); moov.write('moov', 4);
      moov.writeUInt32BE(32, 8); moov.write('mvhd', 12);
      moov.writeUInt32BE(1000, 28); moov.writeUInt32BE(12_345, 32);
      writeSync(fd, moov, 0, moov.length, 8 * 1024 * 1024);
    } finally { closeSync(fd); }
    expect(await probeMediaFile(path, { ffprobePath: null })).toMatchObject({ durationMs: 12_345, probeSource: 'mp4-header' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

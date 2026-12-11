import { closeSync, ftruncateSync, mkdtempSync, openSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseMp4ContainerMetadata, probeMediaFile } from './media-probe';

function ebmlId(id: number): Buffer {
  if (id <= 0xff) return Buffer.from([id]);
  if (id <= 0xffff) return Buffer.from([(id >> 8) & 0xff, id & 0xff]);
  if (id <= 0xffffff) return Buffer.from([(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff]);
  return Buffer.from([(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]);
}

function ebmlVintSize(size: number): Buffer {
  // 4-byte EBML VINT: marker 0x10000000 | size (supports up to ~268 MB)
  const out = Buffer.alloc(4);
  out.writeUInt32BE((0x10000000 | (size >>> 0)) >>> 0, 0);
  return out;
}

function ebmlElem(id: number, payload: Buffer): Buffer {
  return Buffer.concat([ebmlId(id), ebmlVintSize(payload.length), payload]);
}

function ebmlUint(id: number, value: number, bytes = 2): Buffer {
  const b = Buffer.alloc(bytes);
  b.writeUIntBE(value, 0, bytes);
  return ebmlElem(id, b);
}

function ebmlFloat64(id: number, value: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(value, 0);
  return ebmlElem(id, b);
}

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

it('parses WebM files > 4 MiB whose Segment size exceeds the 4 MiB header slice without breaking', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'webm-large-'));
  try {
    const webmPath = join(dir, 'large-segment.webm');
    const ebmlHeader = ebmlElem(0x1a45dfa3, ebmlUint(0x4286, 1, 1));
    const info = ebmlElem(
      0x1549a966,
      Buffer.concat([ebmlUint(0x2ad7b1, 1_000_000, 4), ebmlFloat64(0x4489, 7500.0)]),
    );
    const videoTrack = ebmlElem(
      0xae,
      Buffer.concat([
        ebmlUint(0x83, 1, 1),
        ebmlElem(0xe0, Buffer.concat([ebmlUint(0xb0, 1920, 2), ebmlUint(0xba, 804, 2)])),
      ]),
    );
    const audioTrack = ebmlElem(
      0xae,
      Buffer.concat([
        ebmlUint(0x83, 2, 1),
        ebmlElem(0xe1, Buffer.concat([ebmlUint(0x9f, 1, 1), ebmlFloat64(0xb5, 24000.0)])),
      ]),
    );
    const tracks = ebmlElem(0x1654ae6b, Buffer.concat([videoTrack, audioTrack]));
    const declaredSegmentBytes = 6 * 1024 * 1024;
    const clusterStart = Buffer.concat([ebmlId(0x1f43b675), ebmlVintSize(5 * 1024 * 1024)]);
    const prefix = Buffer.concat([
      ebmlHeader,
      ebmlId(0x18538067),
      ebmlVintSize(declaredSegmentBytes),
      info,
      tracks,
      clusterStart,
    ]);
    const fd = openSync(webmPath, 'w');
    try {
      ftruncateSync(fd, ebmlHeader.length + 8 + declaredSegmentBytes);
      writeSync(fd, prefix, 0, prefix.length, 0);
    } finally {
      closeSync(fd);
    }
    const probed = await probeMediaFile(webmPath, { ffprobePath: null });
    expect(probed).toEqual({
      durationMs: 7500,
      fps: null,
      width: 1920,
      height: 804,
      hasAudio: true,
      audioChannels: 1,
      audioSampleRate: 24000,
      probeSource: 'webm-header',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reads real MP4 stsd mono channelcount and multi-entry VFR stts average frame rate', () => {
  const box = (type: string, body: Buffer): Buffer => {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(8 + body.length, 0);
    h.write(type, 4, 4, 'latin1');
    return Buffer.concat([h, body]);
  };
  const mdhdV = Buffer.alloc(24);
  mdhdV.writeUInt32BE(1000, 12);
  mdhdV.writeUInt32BE(2000, 16); // 2.0s total duration
  const hdlrV = Buffer.alloc(16);
  hdlrV.write('vide', 8, 4, 'latin1');
  const tkhdV = Buffer.alloc(84);
  tkhdV.writeUInt32BE(1920 << 16, 76);
  tkhdV.writeUInt32BE(1080 << 16, 80);
  // First frame has an atypical 500ms delta, remaining 49 frames sum to 1500ms -> 50 frames / 2s = 25 fps (not 2 fps!)
  const sttsV = Buffer.alloc(24);
  sttsV.writeUInt32BE(2, 4);
  sttsV.writeUInt32BE(1, 8);
  sttsV.writeUInt32BE(500, 12);
  sttsV.writeUInt32BE(49, 16);
  sttsV.writeUInt32BE(30, 20);
  const trakV = box(
    'trak',
    Buffer.concat([
      box('tkhd', tkhdV),
      box('mdia', Buffer.concat([box('mdhd', mdhdV), box('hdlr', hdlrV), box('minf', box('stbl', box('stts', sttsV)))])),
    ]),
  );
  const mdhdA = Buffer.alloc(24);
  mdhdA.writeUInt32BE(24000, 12);
  mdhdA.writeUInt32BE(48000, 16);
  const hdlrA = Buffer.alloc(16);
  hdlrA.write('soun', 8, 4, 'latin1');
  const mp4aBody = Buffer.alloc(28);
  mp4aBody.writeUInt16BE(1, 6); // data_reference_index
  mp4aBody.writeUInt16BE(1, 16); // channelcount = 1 (mono)
  mp4aBody.writeUInt16BE(16, 18); // samplesize = 16
  mp4aBody.writeUInt32BE(24000 << 16, 24);
  const stsdHeader = Buffer.alloc(8);
  stsdHeader.writeUInt32BE(1, 4);
  const stsdA = box('stsd', Buffer.concat([stsdHeader, box('mp4a', mp4aBody)]));
  const trakA = box(
    'trak',
    box('mdia', Buffer.concat([box('mdhd', mdhdA), box('hdlr', hdlrA), box('minf', box('stbl', stsdA))])),
  );
  const parsed = parseMp4ContainerMetadata(box('moov', Buffer.concat([trakV, trakA])));
  expect(parsed.fps).toBe(25);
  expect(parsed.audioChannels).toBe(1);
  expect(parsed.audioSampleRate).toBe(24000);
});

function makeBox(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'latin1');
  return Buffer.concat([header, payload]);
}
export function buildMinimalMp4Buffer(opts: {
  durationSec: number;
  timescale: number;
  width: number;
  height: number;
  fps: number;
  withAudio: boolean;
}): Buffer {
  const mvhdPayload = Buffer.alloc(24);
  mvhdPayload.writeUInt32BE(opts.timescale, 12);
  mvhdPayload.writeUInt32BE(Math.round(opts.durationSec * opts.timescale), 16);
  const tkhdPayload = Buffer.alloc(84);
  tkhdPayload.writeUInt32BE(opts.width << 16, 76);
  tkhdPayload.writeUInt32BE(opts.height << 16, 80);
  const mdhdPayload = Buffer.alloc(24);
  mdhdPayload.writeUInt32BE(opts.timescale, 12);
  mdhdPayload.writeUInt32BE(Math.round(opts.durationSec * opts.timescale), 16);
  const hdlrVideo = Buffer.alloc(16);
  hdlrVideo.write('vide', 8, 4, 'latin1');
  const sttsPayload = Buffer.alloc(16);
  sttsPayload.writeUInt32BE(1, 4);
  sttsPayload.writeUInt32BE(Math.round(opts.durationSec * opts.fps), 8);
  sttsPayload.writeUInt32BE(Math.round(opts.timescale / opts.fps), 12);
  const stbl = makeBox('stbl', makeBox('stts', sttsPayload));
  const minf = makeBox('minf', stbl);
  const mdiaVideo = makeBox(
    'mdia',
    Buffer.concat([makeBox('mdhd', mdhdPayload), makeBox('hdlr', hdlrVideo), minf]),
  );
  const trakVideo = makeBox('trak', Buffer.concat([makeBox('tkhd', tkhdPayload), mdiaVideo]));
  const tracks = [makeBox('mvhd', mvhdPayload), trakVideo];
  if (opts.withAudio) {
    const mdhdAudio = Buffer.alloc(24);
    mdhdAudio.writeUInt32BE(48000, 12);
    mdhdAudio.writeUInt32BE(Math.round(opts.durationSec * 48000), 16);
    const hdlrAudio = Buffer.alloc(16);
    hdlrAudio.write('soun', 8, 4, 'latin1');
    const mdiaAudio = makeBox(
      'mdia',
      Buffer.concat([makeBox('mdhd', mdhdAudio), makeBox('hdlr', hdlrAudio)]),
    );
    tracks.push(makeBox('trak', mdiaAudio));
  }
  return Buffer.concat([
    makeBox('ftyp', Buffer.alloc(8)),
    makeBox('moov', Buffer.concat(tracks)),
    makeBox('mdat', Buffer.alloc(4)),
  ]);
}

// TEST_ONLY, original CC0 numerical fixtures. No third party assets.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function chunk(type, bytes = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type), bytes]);
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), bytes.length + 8);
  return result;
}
const paeth = (a, b, c) => {
  const p = a + b - c,
    x = Math.abs(p - a),
    y = Math.abs(p - b),
    z = Math.abs(p - c);
  return x <= y && x <= z ? a : y <= z ? b : c;
};
export function png({
  width,
  height,
  bitDepth = 16,
  samples,
  colorType = 0,
  interlace = 0,
  raw,
  compressed,
}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = bitDepth;
  header[9] = colorType;
  header[12] = interlace;
  const bpp = bitDepth / 8,
    stride = width * bpp;
  if (!raw && !compressed) {
    const pixels = Buffer.alloc(stride * height);
    samples.forEach((value, i) =>
      bpp === 2 ? pixels.writeUInt16BE(value, i * 2) : pixels.writeUInt8(value, i),
    );
    raw = Buffer.alloc((stride + 1) * height);
    for (let row = 0; row < height; row++) {
      const filter = row % 5;
      raw[row * (stride + 1)] = filter;
      for (let col = 0; col < stride; col++) {
        const i = row * stride + col,
          a = col >= bpp ? pixels[i - bpp] : 0,
          b = row > 0 ? pixels[i - stride] : 0,
          c = row > 0 && col >= bpp ? pixels[i - stride - bpp] : 0;
        const predictor = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
        raw[row * (stride + 1) + col + 1] = (pixels[i] - predictor + 256) % 256;
      }
    }
  }
  const data = compressed ?? deflateSync(raw),
    split = Math.floor(data.length / 2);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', data.subarray(0, split)),
    chunk('IDAT', data.subarray(split)),
    chunk('IEND'),
  ]);
}
if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())
) {
  const width = 33,
    height = 25;
  const base = Array.from({ length: width * height }, (_, i) => {
    const x = (i % width) / (width - 1),
      z = Math.floor(i / width) / (height - 1);
    return Math.round(
      Math.max(
        0,
        Math.min(
          1,
          0.28 +
            0.45 * Math.exp(-((x - 0.3) ** 2 + (z - 0.4) ** 2) * 22) +
            0.55 * Math.exp(-((x - 0.78) ** 2 + (z - 0.65) ** 2) * 120) -
            0.25 * Math.exp(-((x - 0.6) ** 2 + (z - 0.3) ** 2) * 80),
        ),
      ) * 65535,
    );
  });
  // Explicit edge/low-byte truth, exercising precision Canvas would lose.
  base.splice(0, 9, 0, 1, 255, 256, 257, 32767, 32768, 65534, 65535);
  const truth = {
    TEST_ONLY: true,
    license: 'CC0-1.0',
    width,
    height,
    png16: base,
    png8: base.map((v) => Math.round(v / 257)),
  };
  for (const bitDepth of [8, 16])
    writeFileSync(
      new URL(`./hills-${bitDepth}.png`, import.meta.url),
      png({ width, height, bitDepth, samples: truth[`png${bitDepth}`] }),
    );
  writeFileSync(new URL('./truth.json', import.meta.url), JSON.stringify(truth, null, 2) + '\n');
}

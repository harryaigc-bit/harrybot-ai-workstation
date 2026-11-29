/** Controlled grayscale bytes only. No paths, requests, calibration or business state. */
export interface PngHeightSamples {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: 8 | 16;
  readonly sourceFormat: 'png-gray8' | 'png-gray16-be';
  readonly samples: Uint8Array | Uint16Array;
}
export const PNG_HEIGHT_LIMITS = Object.freeze({
  maxFileBytes: 4 * 1024 * 1024,
  maxPixels: 257 * 257,
  maxInflatedBytes: 257 * (1 + 257 * 2),
  maxWorkingBytes: 16 * 1024 * 1024,
});
export type PngHeightLimits = typeof PNG_HEIGHT_LIMITS;
function fail(reason: string): never {
  throw new Error(`PNG_${reason}`);
}
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c,
    x = Math.abs(p - a),
    y = Math.abs(p - b),
    z = Math.abs(p - c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}
function byte(bytes: Uint8Array, index: number): number {
  return bytes[index] ?? fail('FILTER: internal byte boundary');
}
/** Native zlib streaming validates CMF/FLG, deflate, Adler and trailing input.
 * Read into a fixed destination; never accumulate unbounded decompressed chunks. */
async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function')
    fail('ENVIRONMENT: DecompressionStream unavailable');
  // Small compressed pulls cap per-transform expansion (~1032:1 deflate maximum),
  // including queued output on a hostile stream. Never feed a whole file at once.
  let inputOffset = 0;
  const source = new ReadableStream<BufferSource>({
    pull(controller) {
      if (inputOffset === bytes.length) controller.close();
      else {
        const end = Math.min(inputOffset + 256, bytes.length);
        controller.enqueue(bytes.subarray(inputOffset, end));
        inputOffset = end;
      }
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader();
  const output = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset) fail('BUDGET: inflated bytes exceed declared image');
      output.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) fail('INFLATE: incorrect decompressed length');
    return output;
  } catch (error) {
    await reader.cancel().catch(() => {});
    fail(`INFLATE: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    reader.releaseLock();
  }
}
export async function decodePngHeightSamples(
  input: ArrayBuffer,
  overrides: Partial<PngHeightLimits> = {},
): Promise<PngHeightSamples> {
  const limits = { ...PNG_HEIGHT_LIMITS, ...overrides };
  for (const key of Object.keys(PNG_HEIGHT_LIMITS) as (keyof PngHeightLimits)[]) {
    const value = limits[key];
    if (!Number.isSafeInteger(value) || value <= 0 || value > PNG_HEIGHT_LIMITS[key])
      fail(`BUDGET: invalid ${key} (limits may only tighten)`);
  }
  if (!(input instanceof ArrayBuffer)) fail('INPUT: expected controlled ArrayBuffer');
  if (input.byteLength > limits.maxFileBytes) fail('BUDGET: file bytes');
  // Bound snapshot allocation too, before trusting any header.
  if (input.byteLength * 3 + 1024 * 1024 > limits.maxWorkingBytes)
    fail('BUDGET: snapshot working memory');
  const bytes = new Uint8Array(input.slice(0)),
    view = new DataView(bytes.buffer);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((v, i) => bytes[i] === v)) fail('SIGNATURE: invalid PNG');
  let offset = 8,
    width = 0,
    height = 0,
    depth: 8 | 16 = 8,
    idatBytes = 0,
    chunks = 0;
  let seenHeader = false,
    seenData = false,
    dataEnded = false,
    seenEnd = false;
  const data: Uint8Array[] = [];
  while (offset < bytes.length) {
    if (++chunks > 1024) fail('BUDGET: chunk count');
    if (bytes.length - offset < 12) fail('CHUNK: truncated header');
    const length = view.getUint32(offset),
      end = offset + 12 + length;
    if (end > bytes.length) fail('CHUNK: truncated payload');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) fail('CHUNK: invalid/reserved type');
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4))
      fail('CRC: chunk checksum mismatch');
    const start = offset + 8;
    if (!seenHeader && type !== 'IHDR') fail('IHDR: must be first');
    if (type === 'IHDR') {
      if (seenHeader || length !== 13) fail('IHDR: duplicate or invalid length');
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
      const bitDepth = bytes[start + 8];
      if (
        width < 1 ||
        height < 1 ||
        width > 257 ||
        height > 257 ||
        width * height > limits.maxPixels
      )
        fail('BUDGET: dimensions/pixels (1..257)');
      if (bitDepth !== 8 && bitDepth !== 16) fail('UNSUPPORTED: grayscale depth must be 8 or 16');
      if (
        bytes[start + 9] !== 0 ||
        bytes[start + 10] !== 0 ||
        bytes[start + 11] !== 0 ||
        bytes[start + 12] !== 0
      )
        fail('UNSUPPORTED: color/compression/filter/interlace');
      depth = bitDepth;
      seenHeader = true;
      const raw = height * (1 + (width * depth) / 8);
      if (
        raw > limits.maxInflatedBytes ||
        bytes.length * 3 + raw * 3 + width * height * 2 + 1024 * 1024 > limits.maxWorkingBytes
      )
        fail('BUDGET: inflated/working bytes');
    } else if (type === 'IDAT') {
      if (dataEnded) fail('IDAT: noncontiguous chunks');
      seenData = true;
      idatBytes += length;
      data.push(bytes.subarray(start, start + length));
    } else {
      if (seenData) dataEnded = true;
      if (type === 'IEND') {
        if (length !== 0 || !seenData || idatBytes === 0 || end !== bytes.length)
          fail('IEND: invalid/missing data or trailing bytes');
        seenEnd = true;
      } else if (
        type[0] === type[0]?.toUpperCase() ||
        ['acTL', 'fcTL', 'fdAT', 'tRNS'].includes(type)
      )
        fail('UNSUPPORTED: critical/animated/transparency chunk');
      // Ancillary metadata is CRC checked but never changes raw grayscale values.
    }
    offset = end;
  }
  if (!seenEnd) fail('IEND: missing');
  const compressed = new Uint8Array(idatBytes);
  let cursor = 0;
  for (const part of data) {
    compressed.set(part, cursor);
    cursor += part.length;
  }
  const bpp = depth / 8,
    stride = width * bpp;
  const raw = await inflate(compressed, height * (stride + 1)),
    pixels = new Uint8Array(height * stride);
  for (let row = 0; row < height; row++) {
    const filter = byte(raw, row * (stride + 1));
    if (filter > 4) fail('FILTER: unsupported scanline filter');
    for (let col = 0; col < stride; col++) {
      const i = row * stride + col,
        a = col >= bpp ? byte(pixels, i - bpp) : 0,
        b = row > 0 ? byte(pixels, i - stride) : 0,
        c = row > 0 && col >= bpp ? byte(pixels, i - stride - bpp) : 0;
      const predictor =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? Math.floor((a + b) / 2)
                : paeth(a, b, c);
      pixels[i] = (byte(raw, row * (stride + 1) + 1 + col) + predictor) & 255;
    }
  }
  if (depth === 8)
    return { width, height, bitDepth: 8, sourceFormat: 'png-gray8', samples: pixels };
  const samples = new Uint16Array(width * height),
    pixelView = new DataView(pixels.buffer);
  for (let i = 0; i < samples.length; i++) samples[i] = pixelView.getUint16(i * 2, false);
  return { width, height, bitDepth: 16, sourceFormat: 'png-gray16-be', samples };
}

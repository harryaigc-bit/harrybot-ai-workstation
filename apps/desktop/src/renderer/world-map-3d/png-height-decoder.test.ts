import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { decodePngHeightSamples } from './png-height-decoder';
// Test-only fixture encoder is independent of decoder implementation.
// @ts-expect-error TEST_ONLY Node fixture generator has no TS declaration.
import { png, chunk } from '../../../tests/world-map-3d/png-fixtures/generate.mjs';
const binary = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;
const fixture = (name: string) =>
  binary(
    readFileSync(new URL(`../../../tests/world-map-3d/png-fixtures/${name}`, import.meta.url)),
  );
const truth = JSON.parse(
  readFileSync(
    new URL('../../../tests/world-map-3d/png-fixtures/truth.json', import.meta.url),
    'utf8',
  ),
);
describe('bounded lossless grayscale PNG decoder', () => {
  for (const depth of [8, 16] as const)
    it(`decodes every PNG${depth} sample, all filters, split IDAT, without mutation`, async () => {
      const bytes = fixture(`hills-${depth}.png`),
        before = new Uint8Array(bytes).slice();
      const result = await decodePngHeightSamples(bytes);
      expect(result).toMatchObject({
        width: 33,
        height: 25,
        bitDepth: depth,
        sourceFormat: depth === 16 ? 'png-gray16-be' : 'png-gray8',
      });
      expect(Array.from(result.samples)).toEqual(truth[`png${depth}`]);
      expect(result.samples).toBeInstanceOf(depth === 16 ? Uint16Array : Uint8Array);
      expect(new Uint8Array(bytes)).toEqual(before);
    });
  it('supports the full 257 square quota without downsampling', async () => {
    const samples = Array.from({ length: 257 * 257 }, (_, i) => i % 65536);
    const result = await decodePngHeightSamples(binary(png({ width: 257, height: 257, samples })));
    expect(Array.from(result.samples)).toEqual(samples);
  });
  const valid = () => png({ width: 2, height: 2, samples: [0, 1, 256, 65535] }) as Buffer;
  it.each([0, 1, 7, 8, 20, 32, 50])('rejects truncation at %i bytes', async (size) => {
    await expect(decodePngHeightSamples(binary(valid().subarray(0, size)))).rejects.toThrow(/PNG_/);
  });
  it('rejects signature and CRC damage', async () => {
    for (const index of [0, 29, 45]) {
      const bytes = valid();
      bytes[index] = bytes[index]! ^ 1;
      await expect(decodePngHeightSamples(binary(bytes))).rejects.toThrow(/PNG_/);
    }
  });
  it('decodes a valid single pixel independently of the terrain minimum grid size', async () => {
    const result = await decodePngHeightSamples(
      binary(png({ width: 1, height: 1, samples: [65535] })),
    );
    expect(Array.from(result.samples)).toEqual([65535]);
  });
  it.each([
    { width: 258 },
    { height: 258 },
    { width: 0 },
    { height: 0 },
    { colorType: 2 },
    { colorType: 4 },
    { colorType: 6 },
    { bitDepth: 4 },
    { interlace: 1 },
  ])('rejects unsupported header %j', async (changes) => {
    await expect(
      decodePngHeightSamples(
        binary(
          png({
            width: 2,
            height: 2,
            samples: [0, 1, 2, 3],
            compressed: deflateSync(new Uint8Array(10)),
            ...changes,
          }),
        ),
      ),
    ).rejects.toThrow(/PNG_/);
  });
  it.each([
    ['short', new Uint8Array(9)],
    ['long', new Uint8Array(11)],
    ['bomb', new Uint8Array(200000)],
    ['bad filter', new Uint8Array([5, 0, 0, 0, 0, 0, 0, 0, 0, 0])],
  ])('rejects inflated %s content', async (_, raw) => {
    await expect(decodePngHeightSamples(binary(png({ width: 2, height: 2, raw })))).rejects.toThrow(
      /PNG_/,
    );
  });
  it('rejects corrupt deflate, bad Adler and compressed trailing bytes even with valid chunk CRC', async () => {
    const compressed = deflateSync(new Uint8Array(10));
    const broken = Buffer.from(compressed);
    broken[broken.length - 1] = broken[broken.length - 1]! ^ 1;
    for (const data of [
      Buffer.from([1, 2, 3]),
      broken,
      Buffer.concat([compressed, Buffer.from([0])]),
    ])
      await expect(
        decodePngHeightSamples(binary(png({ width: 2, height: 2, compressed: data }))),
      ).rejects.toThrow(/PNG_/);
  });
  it('rejects missing IEND, trailing bytes, unknown critical chunk and noncontiguous IDAT', async () => {
    const bytes = valid();
    for (const data of [
      bytes.subarray(0, -12),
      Buffer.concat([bytes, Buffer.from([0])]),
      Buffer.concat([bytes.subarray(0, 33), chunk('ABCD'), bytes.subarray(33)]),
      Buffer.concat([bytes.subarray(0, 33), chunk('IDAT'), chunk('tEXt'), bytes.subarray(33)]),
    ])
      await expect(decodePngHeightSamples(binary(data))).rejects.toThrow(/PNG_/);
  });
  it('enforces file, pixel, inflate and peak allocation budgets', async () => {
    for (const limits of [
      { maxFileBytes: 10 },
      { maxPixels: 3 },
      { maxInflatedBytes: 9 },
      { maxWorkingBytes: 1 },
    ])
      await expect(decodePngHeightSamples(binary(valid()), limits)).rejects.toThrow(/PNG_BUDGET/);
  });
});

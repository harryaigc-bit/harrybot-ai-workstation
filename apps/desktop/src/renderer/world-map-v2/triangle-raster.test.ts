import { expect, it } from 'vitest';
import { rasterTriangle } from './triangle-raster';
it('fills shared diagonal without cracks and leaves absent triangles transparent', () => {
  const pixels = new Uint8ClampedArray(8 * 8 * 4),
    color = [
      [100, 120, 140],
      [100, 120, 140],
      [100, 120, 140],
    ];
  rasterTriangle(
    pixels,
    8,
    8,
    [
      [0, 0],
      [8, 0],
      [8, 8],
    ],
    color,
  );
  expect(pixels[7 * 8 * 4 + 3]).toBe(0);
  rasterTriangle(
    pixels,
    8,
    8,
    [
      [0, 0],
      [8, 8],
      [0, 8],
    ],
    color,
  );
  for (let i = 0; i < pixels.length; i += 4)
    expect([...pixels.slice(i, i + 4)]).toEqual([100, 120, 140, 255]);
});
it('interpolates colors barycentrically and rejects degenerate triangles', () => {
  const pixels = new Uint8ClampedArray(4 * 4 * 4);
  rasterTriangle(
    pixels,
    4,
    4,
    [
      [0, 0],
      [4, 0],
      [4, 4],
    ],
    [
      [0, 0, 0],
      [0, 0, 0],
      [80, 80, 80],
    ],
  );
  expect(pixels[0]).toBe(10);
  const copy = pixels.slice();
  rasterTriangle(
    pixels,
    4,
    4,
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    [[255], [255], [255]],
  );
  expect(pixels).toEqual(copy);
});

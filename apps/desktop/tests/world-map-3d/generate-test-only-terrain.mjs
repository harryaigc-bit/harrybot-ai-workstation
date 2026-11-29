// TEST_ONLY original numeric elevations, CC0-1.0. No surveyed/GIS data or third-party assets.
import { mkdir, writeFile } from 'node:fs/promises';
const folder = new URL('./terrain-fixtures/', import.meta.url);
await mkdir(folder, { recursive: true });
const width = 49,
  height = 33,
  spacingX = 0.5,
  spacingZ = 0.6,
  heightScale = 0.002,
  heightOffset = -4;
const samples = [],
  bytes = Buffer.alloc(width * height * 2);
for (let row = 0; row < height; row++)
  for (let column = 0; column < width; column++) {
    const x = -12 + column * spacingX,
      z = -9.6 + row * spacingZ;
    // Broad hill, sharp isolated peak, basin and negative lowland; deterministic numeric field.
    const hill = 3.8 * Math.exp(-((x + 5) ** 2 / 18 + (z + 1) ** 2 / 16));
    const peak = 6.5 * Math.exp(-((x - 5) ** 2 / 3 + (z - 3) ** 2 / 3));
    const basin = -2.8 * Math.exp(-((x - 2) ** 2 / 12 + (z + 5) ** 2 / 5));
    const elevation = hill + peak + basin - 0.4;
    const raw = Math.round((elevation - heightOffset) / heightScale);
    if (raw < 0 || raw > 65535) throw new Error('TEST_ONLY fixture exceeds R16');
    bytes.writeUInt16LE(raw, (row * width + column) * 2);
    samples.push(raw * heightScale + heightOffset);
  }
const metadata = {
  TEST_ONLY: true,
  source: 'Original deterministic numeric field, CC0-1.0; not surveyed terrain',
  encoding: 'r16-uint',
  byteOrder: 'little-endian',
  width,
  height,
  spacingX,
  spacingZ,
  origin: [-12, -2, -9.6],
  unit: 'local-display-unit',
  heightScale,
  heightOffset,
};
await writeFile(new URL('hills-basin.r16', folder), bytes);
await writeFile(new URL('hills-basin.json', folder), JSON.stringify(metadata, null, 2) + '\n');
await writeFile(
  new URL('hills-basin-samples.json', folder),
  JSON.stringify({ TEST_ONLY: true, samples }, null, 2) + '\n',
);
const grids = {
  TEST_ONLY: true,
  unit: 'local-display-unit',
  flat: {
    width: 3,
    height: 3,
    spacingX: 2,
    spacingZ: 3,
    origin: [0, 0, 0],
    samples: Array(9).fill(0),
  },
  rectangular: {
    width: 4,
    height: 3,
    spacingX: 2,
    spacingZ: 3,
    origin: [-3, 1, -4],
    samples: [-2, -1, 0, -1, 0, 2, 6, 1, -3, -1, 1, 0],
  },
};
await writeFile(new URL('reference-grids.json', folder), JSON.stringify(grids, null, 2) + '\n');

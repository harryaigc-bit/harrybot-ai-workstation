import {
  MAX_TERRAIN_GRID_DIMENSION,
  type TerrainGridLayout,
  type TerrainHeightGrid,
  type R16HeightInput,
} from './terrain-types';
function requireLiteral(value: unknown, expected: string, message: string): void {
  if (value !== expected) throw new Error(message);
}
function isFiniteOrigin(value: unknown): boolean {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}
export function validateTerrainLayout(input: TerrainGridLayout): number {
  if (
    !Number.isInteger(input.width) ||
    !Number.isInteger(input.height) ||
    input.width < 2 ||
    input.height < 2 ||
    input.width > MAX_TERRAIN_GRID_DIMENSION ||
    input.height > MAX_TERRAIN_GRID_DIMENSION
  )
    throw new Error('TERRAIN_DIMENSIONS: expected integer dimensions 2..257');
  requireLiteral(
    input.unit,
    'local-display-unit',
    'TERRAIN_UNIT: explicit local-display-unit required',
  );
  if (
    !Number.isFinite(input.spacingX) ||
    !Number.isFinite(input.spacingZ) ||
    input.spacingX <= 0 ||
    input.spacingZ <= 0
  )
    throw new Error('TERRAIN_SPACING: finite positive spacing required');
  if (!isFiniteOrigin(input.origin))
    throw new Error('TERRAIN_ORIGIN: three finite coordinates required');
  return input.width * input.height;
}
export function validateTerrainGrid(input: TerrainHeightGrid): number {
  const count = validateTerrainLayout(input);
  if (!(input.samples instanceof Float32Array) || input.samples.length !== count)
    throw new Error('TERRAIN_SAMPLES: exact Float32Array length required');
  for (const sample of input.samples)
    if (!Number.isFinite(sample)) throw new Error('TERRAIN_SAMPLES: invalid/NoData sample');
  return count;
}
/** Raw sample decoder, NOT a GeoTIFF/PNG/GIS importer. No IO or extension guessing. */
export function decodeR16HeightGrid(input: R16HeightInput): TerrainHeightGrid {
  const count = validateTerrainLayout(input);
  requireLiteral(
    input.encoding,
    'r16-uint',
    'TERRAIN_ENCODING: explicit R16 unsigned little-endian required',
  );
  requireLiteral(
    input.byteOrder,
    'little-endian',
    'TERRAIN_ENCODING: explicit R16 unsigned little-endian required',
  );
  if (
    !Number.isFinite(input.heightScale) ||
    input.heightScale <= 0 ||
    !Number.isFinite(input.heightOffset)
  )
    throw new Error('TERRAIN_SCALE: positive finite scale and finite offset required');
  if (!(input.bytes instanceof ArrayBuffer) || input.bytes.byteLength !== count * 2)
    throw new Error('TERRAIN_BYTES: expected exactly width*height*2 bytes');
  const data = new DataView(input.bytes),
    samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const value = data.getUint16(i * 2, true) * input.heightScale + input.heightOffset;
    if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
      throw new Error('TERRAIN_SCALE: decoded sample exceeds Float32 range');
    samples[i] = value;
  }
  return {
    width: input.width,
    height: input.height,
    spacingX: input.spacingX,
    spacingZ: input.spacingZ,
    origin: [...input.origin],
    unit: input.unit,
    samples,
  };
}

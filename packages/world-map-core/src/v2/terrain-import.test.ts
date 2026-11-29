import { describe, expect, it } from 'vitest';
import type { BlankTerrainInput } from '@hairuibo/shared-types';
import { restoreTerrain } from './terrain-snapshot';
import { importHeightmap } from './heightmap-import';
import { proposeMeshConversion } from './mesh-conversion';

const terrain: BlankTerrainInput = {
  schemaVersion: '2.0.0',
  identity: {
    projectId: '00000000-0000-4000-8000-000000000001',
    worldMapId: '00000000-0000-4000-8000-000000000002',
    documentId: '00000000-0000-4000-8000-000000000003',
  },
  regionId: '00000000-0000-4000-8000-000000000004',
  coordinates: {
    frame: 'EAST_NORTH_UP',
    unit: 'METER',
    originEast: 0,
    originNorth: 0,
    spacingEast: 1,
    spacingNorth: 1,
  },
  bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  baseElevation: 0,
};
const raster = () => ({
  terrain,
  width: 2,
  height: 2,
  bitDepth: 8,
  samples: new Uint8Array([0, 50, 100, 255]),
  sourceUnit: 'CENTIMETER',
  axis: 'EAST_SOUTH',
  elevationOffset: 100,
  elevationScale: 2,
  noData: 255,
});
const source = () => ({
  assetVersionId: '00000000-0000-4000-8000-000000000005',
  positions: new Float64Array([0, 0, 1, 1, 0, 2, 0, 1, 3, 1, 1, 4]),
  indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
});
const options = () => ({
  terrain,
  sourceUnit: 'METER',
  axis: 'Z_UP',
  transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  intersection: 'HIGHEST',
});
describe('calibrated staged raster import', () => {
  it('maps units, orientation and NoData without changing caller samples or metadata', () => {
    const input = raster(),
      before = structuredClone(input);
    const result = importHeightmap(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const doc = restoreTerrain(result.value);
    if (!doc.ok) throw new Error(doc.error.message);
    expect(doc.value.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 3 });
    expect(doc.value.readSample(1, 0)).toEqual({ status: 'NO_DATA' });
    expect(doc.value.readSample(0, 1)).toEqual({ status: 'VALID', elevation: 1 });
    expect(input).toEqual(before);
  });
  it('imports 16-bit values, negative indices and more than one patch of holes', () => {
    const result = importHeightmap({
      ...raster(),
      terrain: { ...terrain, bounds: { minX: -64, minY: -64, maxX: 64, maxY: 64 } },
      width: 129,
      height: 129,
      bitDepth: 16,
      samples: new Uint16Array(129 ** 2).fill(65535),
      noData: 65535,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const doc = restoreTerrain(result.value);
      if (doc.ok) expect(doc.value.readSample(-64, 64)).toEqual({ status: 'NO_DATA' });
    }
  });
  it.each([
    { width: 3 },
    { bitDepth: 16 },
    { sourceUnit: 'UNKNOWN' },
    { axis: 'UNKNOWN' },
    { noData: undefined },
    { noData: 256 },
    { elevationScale: 0 },
    { elevationOffset: Infinity },
    { elevationScale: 1e40 },
    { samples: [0, 1, 2, 3] },
    { terrain: { ...terrain, bounds: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 } } },
  ])('rejects uncalibrated, malformed and excessive input %j', (change) => {
    expect(importHeightmap({ ...raster(), ...change }).ok).toBe(false);
  });
});
describe('explicit mesh to heightfield proposal', () => {
  it('samples calibrated transformed triangles, pins source version and leaves input intact', () => {
    const mesh = source(),
      before = structuredClone(mesh),
      o = options();
    o.transform[14] = 2;
    const result = proposeMeshConversion(mesh, o);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const doc = restoreTerrain(result.value.snapshot);
    if (!doc.ok) throw new Error(doc.error.message);
    expect(doc.value.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 3 });
    expect(doc.value.readSample(1, 1)).toEqual({ status: 'VALID', elevation: 6 });
    expect(result.value.source.assetVersionId).toBe(mesh.assetVersionId);
    expect(result.value.diagnostics.holes).toBe(0);
    expect(result.value.diagnostics.multipleIntersections).toBe(0);
    expect(mesh).toEqual(before);
    result.value.source.positions.fill(99);
    expect(mesh).toEqual(before);
  });
  it('requires an explicit choice for multiple surfaces and preserves holes', () => {
    const mesh = {
      ...source(),
      positions: new Float64Array([0, 0, 2, 1, 0, 2, 0, 1, 2, 0, 0, 7, 1, 0, 7, 0, 1, 7]),
      indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
    };
    expect(proposeMeshConversion(mesh, { ...options(), intersection: 'REJECT_MULTIPLE' }).ok).toBe(
      false,
    );
    for (const [intersection, height] of [
      ['HIGHEST', 7],
      ['LOWEST', 2],
    ] as const) {
      const result = proposeMeshConversion(mesh, { ...options(), intersection });
      if (!result.ok) throw new Error(result.error.message);
      const doc = restoreTerrain(result.value.snapshot);
      if (!doc.ok) throw new Error(doc.error.message);
      expect(doc.value.readSample(0, 0)).toEqual({ status: 'VALID', elevation: height });
      expect(doc.value.readSample(1, 1)).toEqual({ status: 'NO_DATA' });
      expect(result.value.diagnostics.multipleIntersections).toBe(3);
      expect(result.value.diagnostics.overhangOrCavePotential).toBe(true);
    }
  });
  it('reports vertical faces and Float32 precision loss without filling uncovered ground', () => {
    const mesh = source();
    mesh.positions[2] = 0.1;
    mesh.positions = new Float64Array([...mesh.positions, 0, 0, 0, 0, 0, 3, 0, 1, 0]);
    mesh.indices = new Uint32Array([...mesh.indices, 4, 5, 6]);
    const result = proposeMeshConversion(mesh, options());
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.diagnostics.verticalFaces).toBe(1);
    expect(result.value.diagnostics.precisionLossSamples).toBeGreaterThan(0);
    expect(result.value.diagnostics.resampling).toBe(true);
  });
  it('maps Y-up source axes and feet to target meter coordinates after model transform', () => {
    const mesh = {
      ...source(),
      positions: new Float64Array([
        0,
        10,
        0,
        1 / 0.3048,
        10,
        0,
        0,
        10,
        -1 / 0.3048,
        1 / 0.3048,
        10,
        -1 / 0.3048,
      ]),
    };
    const result = proposeMeshConversion(mesh, { ...options(), axis: 'Y_UP', sourceUnit: 'FOOT' });
    if (!result.ok) throw new Error(result.error.message);
    const doc = restoreTerrain(result.value.snapshot);
    if (!doc.ok) throw new Error(doc.error.message);
    expect(doc.value.readSample(1, 1)).toEqual({ status: 'VALID', elevation: Math.fround(3.048) });
    expect(result.value.diagnostics.holes).toBe(0);
  });
  it.each([
    { indices: new Uint32Array([0, 1, 999]) },
    { positions: new Float64Array([NaN, 0, 0]) },
    { assetVersionId: 'not-exact-version' },
  ])('rejects malformed source before sampling %j', (change) => {
    expect(proposeMeshConversion({ ...source(), ...change }, options()).ok).toBe(false);
  });
  it.each([
    { intersection: undefined },
    { transform: [1] },
    { transform: Array(16).fill(0) },
    { sourceUnit: 'AUTO' },
    { axis: 'AUTO' },
  ])('rejects missing interpretation %j', (change) => {
    expect(proposeMeshConversion(source(), { ...options(), ...change }).ok).toBe(false);
  });
  it('rejects excessive triangle×sample work before allocating output', () => {
    const indices = new Uint32Array(6000).map((_, i) => i % 3);
    expect(
      proposeMeshConversion(
        { ...source(), indices },
        {
          ...options(),
          terrain: { ...terrain, bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 } },
        },
      ).ok,
    ).toBe(false);
  });
  it('does not fill uncovered ground near the edge of a very large triangle', () => {
    const mesh = {
      ...source(),
      positions: new Float64Array([0, 0, 3, 1e9, 0, 3, 0, 1e9, 3]),
      indices: new Uint32Array([0, 1, 2]),
    };
    const target = {
      ...terrain,
      coordinates: { ...terrain.coordinates, originEast: -0.05, spacingEast: 0.0001 },
    };
    const result = proposeMeshConversion(mesh, { ...options(), terrain: target });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.diagnostics.holes).toBe(4);
  });
});

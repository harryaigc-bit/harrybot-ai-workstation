import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { buildTerrainGeometry } from './terrain-geometry';
import { decodeR16HeightGrid } from './terrain-height-grid';
import type { TerrainHeightGrid, R16HeightInput } from './terrain-types';

const grid = (width = 2, height = 2): TerrainHeightGrid => ({
  width,
  height,
  samples: new Float32Array(width * height),
  spacingX: 2,
  spacingZ: 3,
  origin: [10, 5, -7],
  unit: 'local-display-unit',
});
const r16 = (): R16HeightInput => ({
  ...grid(),
  encoding: 'r16-uint',
  byteOrder: 'little-endian',
  heightScale: 0.5,
  heightOffset: -20,
  bytes: new Uint8Array([0, 0, 1, 0, 0, 1, 255, 255]).buffer,
});
describe('actual sampled terrain geometry', () => {
  it('builds encoded TEST_ONLY hills, peak and basin with actual sampled Y and finite upward normals', () => {
    const base = new URL('../../../tests/world-map-3d/terrain-fixtures/', import.meta.url);
    const metadata = JSON.parse(readFileSync(new URL('hills-basin.json', base), 'utf8'));
    const encoded = readFileSync(new URL('hills-basin.r16', base));
    const input = decodeR16HeightGrid({
      ...metadata,
      bytes: encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength),
    });
    const before = input.samples.slice(),
      { geometry, summary } = buildTerrainGeometry(input),
      p = geometry.getAttribute('position'),
      n = geometry.getAttribute('normal');
    expect(summary.minElevation).toBeLessThan(-2);
    expect(summary.maxElevation).toBeGreaterThan(6);
    for (let i = 0; i < input.samples.length; i++) {
      expect(p.getY(i)).toBe(Math.fround(input.samples[i]! + input.origin[1]));
      expect(n.getY(i)).toBeGreaterThan(0);
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5);
    }
    expect(input.samples).toEqual(before);
    geometry.dispose();
  });
  it.each([
    [2, 2, 4, 2],
    [3, 3, 9, 8],
  ])('builds %ix%i counts and upward triangles', (w, h, vertices, triangles) => {
    const result = buildTerrainGeometry(grid(w, h));
    const { geometry } = result;
    expect(geometry.getAttribute('position').count).toBe(vertices);
    expect(geometry.index?.count).toBe(triangles * 3);
    const p = geometry.getAttribute('position'),
      n = geometry.getAttribute('normal');
    for (let i = 0; i < vertices; i++) {
      expect(n.getX(i)).toBe(0);
      expect(n.getY(i)).toBeCloseTo(1);
      expect(n.getZ(i)).toBe(0);
    }
    for (let i = 0; i < geometry.index!.count; i += 3) {
      const a = new Vector3().fromBufferAttribute(p, geometry.index!.getX(i));
      const b = new Vector3().fromBufferAttribute(p, geometry.index!.getX(i + 1));
      const c = new Vector3().fromBufferAttribute(p, geometry.index!.getX(i + 2));
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
    expect(geometry.getAttribute('uv').count).toBe(vertices);
    geometry.dispose();
  });
  it('preserves rectangular row-major data, unequal spacing, origin, negatives and exact bounds', () => {
    const input = { ...grid(3, 2), samples: new Float32Array([-5, 0, 7, 2, -3, 4]) };
    const copy = input.samples.slice();
    const { geometry, summary } = buildTerrainGeometry(input);
    const p = geometry.getAttribute('position');
    expect(Array.from(p.array)).toEqual([
      10, 0, -7, 12, 5, -7, 14, 12, -7, 10, 7, -4, 12, 2, -4, 14, 9, -4,
    ]);
    expect(input.samples).toEqual(copy);
    expect(summary).toMatchObject({
      min: [10, 0, -7],
      max: [14, 12, -4],
      size: [4, 12, 3],
      center: [12, 6, -5.5],
      width: 3,
      height: 2,
      vertexCount: 6,
      triangleCount: 4,
      minElevation: -5,
      maxElevation: 7,
    });
    expect(geometry.boundingBox?.min.toArray()).toEqual(summary.min);
    const sphere = geometry.boundingSphere!;
    expect(sphere.center.toArray()).toEqual(summary.center);
    for (let i = 0; i < p.count; i++)
      expect(new Vector3().fromBufferAttribute(p, i).distanceTo(sphere.center)).toBeLessThanOrEqual(
        sphere.radius + 1e-10,
      );
    geometry.dispose();
  });
  it('computes analytic slope normals and nonflat Y values from samples', () => {
    const input = {
      ...grid(),
      origin: [0, 0, 0] as const,
      samples: new Float32Array([0, 2, 3, 5]),
    };
    const { geometry } = buildTerrainGeometry(input);
    const normal = geometry.getAttribute('normal');
    const expected = new Vector3(-1, 1, -1).normalize();
    for (let i = 0; i < 4; i++) {
      expect(normal.getX(i)).toBeCloseTo(expected.x);
      expect(normal.getY(i)).toBeCloseTo(expected.y);
      expect(normal.getZ(i)).toBeCloseTo(expected.z);
    }
    expect(geometry.getAttribute('position').getY(3)).toBe(5);
    geometry.dispose();
  });
  it('uses Uint32 for 257x257 and primitive-restart boundary 256x256; Uint16 below boundary', () => {
    const large = buildTerrainGeometry(grid(257, 257));
    expect(large.geometry.index?.array).toBeInstanceOf(Uint32Array);
    expect(large.summary.vertexCount).toBe(66049);
    expect(large.summary.triangleCount).toBe(131072);
    large.geometry.dispose();
    const small = buildTerrainGeometry(grid(256, 256));
    expect(small.geometry.index?.array).toBeInstanceOf(Uint32Array);
    small.geometry.dispose();
    const below = buildTerrainGeometry(grid(255, 257));
    expect(below.geometry.index?.array).toBeInstanceOf(Uint16Array);
    below.geometry.dispose();
  });
  it.each([
    { width: 1 },
    { width: 2.5 },
    { height: 258 },
    { width: Infinity },
    { samples: new Float32Array(3) },
    { samples: new Float32Array([0, NaN, 1, 2]) },
    { samples: new Float32Array([0, Infinity, 1, 2]) },
    { spacingX: 0 },
    { spacingZ: -1 },
    { spacingX: Infinity },
    { origin: [0, NaN, 0] },
    { origin: [1e40, 0, 0] },
    { spacingX: 1e40 },
    { origin: [1e20, 0, 0] },
    { unit: 'meters' },
    { samples: [0, 0, 0, 0] },
  ])('rejects invalid/unsafe grid %j', (patch) => {
    expect(() => buildTerrainGeometry({ ...grid(), ...patch } as TerrainHeightGrid)).toThrow(
      /TERRAIN_/,
    );
  });
});
describe('controlled R16 little-endian decoding', () => {
  it('decodes actual bytes and applies scale/offset without mutating bytes', () => {
    const input = r16(),
      before = new Uint8Array(input.bytes).slice();
    const result = decodeR16HeightGrid(input);
    expect(Array.from(result.samples)).toEqual([-20, -19.5, 108, 32747.5]);
    expect(result.spacingX).toBe(2);
    expect(result.origin).toEqual([10, 5, -7]);
    expect(new Uint8Array(input.bytes)).toEqual(before);
  });
  it.each([
    { bytes: new ArrayBuffer(7) },
    { bytes: new ArrayBuffer(10) },
    { heightScale: 0 },
    { heightScale: -1 },
    { heightScale: NaN },
    { heightOffset: Infinity },
    { byteOrder: 'big-endian' },
    { encoding: 'png' },
    { width: 258 },
    { height: 1 },
    { spacingZ: 0 },
    { heightScale: 1e40 },
  ])('rejects invalid R16 metadata or truncated bytes %j', (patch) => {
    expect(() => decodeR16HeightGrid({ ...r16(), ...patch } as R16HeightInput)).toThrow(/TERRAIN_/);
  });
});

import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { validateTerrainGrid } from './terrain-height-grid';
import type { TerrainBounds, TerrainHeightGrid } from './terrain-types';
/** Three-facing builder output stays inside this module; renderer port returns only summary. */
export function buildTerrainGeometry(input: TerrainHeightGrid): {
  geometry: BufferGeometry;
  summary: TerrainBounds;
} {
  const count = validateTerrainGrid(input),
    { width, height, spacingX, spacingZ, origin, samples } = input;
  const positions = new Float32Array(count * 3),
    uv = new Float32Array(count * 2);
  let minElevation = Infinity,
    maxElevation = -Infinity;
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const i = row * width + column,
        sample = samples[i];
      if (sample === undefined) throw new Error('TERRAIN_SAMPLES: missing sample');
      const x = Math.fround(origin[0] + column * spacingX),
        y = Math.fround(origin[1] + sample),
        z = Math.fround(origin[2] + row * spacingZ);
      if (![x, y, z].every(Number.isFinite))
        throw new Error('TERRAIN_COORDINATES: nonfinite Float32 position');
      if (
        (column > 0 && x <= (positions[(i - 1) * 3] ?? Infinity)) ||
        (row > 0 && z <= (positions[(i - width) * 3 + 2] ?? Infinity))
      )
        throw new Error('TERRAIN_PRECISION: horizontal samples collapse in Float32');
      positions.set([x, y, z], i * 3);
      uv.set([column / (width - 1), row / (height - 1)], i * 2);
      minElevation = Math.min(minElevation, sample);
      maxElevation = Math.max(maxElevation, sample);
    }
  const triangleCount = (width - 1) * (height - 1) * 2;
  // WebGL2 reserves 65535 for fixed primitive restart; Three uses the same threshold.
  const indices =
    count - 1 >= 65535 ? new Uint32Array(triangleCount * 3) : new Uint16Array(triangleCount * 3);
  let offset = 0;
  for (let row = 0; row < height - 1; row++)
    for (let column = 0; column < width - 1; column++) {
      const a = row * width + column,
        b = a + 1,
        c = a + width,
        d = c + 1;
      // +Z cross +X => +Y. Both triangles keep their positive Y-facing winding.
      indices.set([a, c, b, b, c, d], offset);
      offset += 6;
    }
  const geometry = new BufferGeometry();
  try {
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < count; i++)
      if (
        ![normal.getX(i), normal.getY(i), normal.getZ(i)].every(Number.isFinite) ||
        normal.getY(i) <= 0
      )
        throw new Error('TERRAIN_PRECISION: invalid/degenerate normals');
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const box = geometry.boundingBox,
      sphere = geometry.boundingSphere;
    if (!box || !sphere || !Number.isFinite(sphere.radius))
      throw new Error('TERRAIN_BOUNDS: invalid geometry bounds');
    const summary: TerrainBounds = {
      min: box.min.toArray(),
      max: box.max.toArray(),
      size: box.getSize(new Vector3()).toArray(),
      center: box.getCenter(new Vector3()).toArray(),
      width,
      height,
      vertexCount: count,
      triangleCount,
      minElevation,
      maxElevation,
    };
    return { geometry, summary };
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}

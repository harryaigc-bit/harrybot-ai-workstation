import {
  TERRAIN_V2_LIMITS,
  type BlankTerrainInput,
  type TerrainSnapshot,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { importUnitMeters, stageTerrainImport, type ImportSourceUnit } from './heightmap-import';
import {
  failure,
  isRecord,
  validElevation,
  validId,
  validateBlankTerrain,
} from './terrain-validation';

export const MESH_CONVERSION_LIMITS = Object.freeze({
  maxVertices: 100_000,
  maxTriangles: 100_000,
  maxIntersectionTests: 8_000_000,
});
export interface TriangleMeshSource {
  readonly assetVersionId: string;
  readonly positions: Float32Array | Float64Array;
  readonly indices: Uint16Array | Uint32Array;
}
export interface MeshConversionOptions {
  readonly terrain: BlankTerrainInput;
  readonly sourceUnit: ImportSourceUnit;
  /** Y_UP maps model (x,y,z) to ENU (x,-z,y); Z_UP maps (x,y,z) directly. */
  readonly axis: 'Z_UP' | 'Y_UP';
  /** Column-major affine model transform, applied before axis/unit conversion. */
  readonly transform: readonly number[];
  readonly intersection: 'HIGHEST' | 'LOWEST' | 'REJECT_MULTIPLE';
}
export interface MeshConversionDiagnostics {
  readonly holes: number;
  readonly multipleIntersections: number;
  readonly verticalFaces: number;
  readonly overhangOrCavePotential: boolean;
  readonly resampling: true;
  readonly precisionLossSamples: number;
  readonly maxElevationRoundingError: number;
  readonly coverage: number;
  readonly warnings: readonly string[];
}
export interface MeshConversionProposal {
  readonly snapshot: TerrainSnapshot;
  readonly diagnostics: MeshConversionDiagnostics;
  /** Detached original mesh; never replaced with the sampled terrain. */
  readonly source: TriangleMeshSource;
}
type Point = readonly [number, number, number];
interface Triangle {
  a: Point;
  b: Point;
  c: Point;
  denominator: number;
}

/** Explicit proposal only. No live terrain/session/asset is reachable from this function. */
export function proposeMeshConversion(
  source: unknown,
  options: unknown,
): TerrainV2Result<MeshConversionProposal> {
  if (!isRecord(source) || !isRecord(options) || !validId(source['assetVersionId']))
    return failure(
      'INVALID_CONTRACT',
      'An exact source AssetVersion UUID and conversion interpretation are required',
    );
  const checked = validateBlankTerrain(options['terrain']);
  if (!checked.ok) return checked;
  const rawPositions = source['positions'],
    rawIndices = source['indices'];
  const unit = importUnitMeters(options['sourceUnit']),
    matrix = options['transform'];
  const axis = options['axis'],
    choice = options['intersection'];
  if (
    !(rawPositions instanceof Float32Array || rawPositions instanceof Float64Array) ||
    !(rawIndices instanceof Uint16Array || rawIndices instanceof Uint32Array) ||
    rawPositions.length < 9 ||
    rawPositions.length % 3 ||
    rawIndices.length < 3 ||
    rawIndices.length % 3 ||
    unit === null ||
    (axis !== 'Z_UP' && axis !== 'Y_UP') ||
    !['HIGHEST', 'LOWEST', 'REJECT_MULTIPLE'].includes(String(choice)) ||
    !Array.isArray(matrix) ||
    matrix.length !== 16 ||
    !Array.from(matrix).every((v: unknown) => typeof v === 'number' && Number.isFinite(v)) ||
    matrix[3] !== 0 ||
    matrix[7] !== 0 ||
    matrix[11] !== 0 ||
    matrix[15] !== 1
  )
    return failure(
      'INVALID_CONTRACT',
      'Invalid triangle mesh, units, axes, selection or affine transform',
    );
  const m = matrix as number[];
  const determinant =
    (m[0] ?? 0) * ((m[5] ?? 0) * (m[10] ?? 0) - (m[9] ?? 0) * (m[6] ?? 0)) -
    (m[4] ?? 0) * ((m[1] ?? 0) * (m[10] ?? 0) - (m[9] ?? 0) * (m[2] ?? 0)) +
    (m[8] ?? 0) * ((m[1] ?? 0) * (m[6] ?? 0) - (m[5] ?? 0) * (m[2] ?? 0));
  if (!Number.isFinite(determinant) || determinant === 0)
    return failure('INVALID_CONTRACT', 'Singular or overflowing model transform');
  const b = checked.value.bounds,
    width = b.maxX - b.minX + 1,
    count = width * (b.maxY - b.minY + 1);
  if (
    rawPositions.length / 3 > MESH_CONVERSION_LIMITS.maxVertices ||
    rawIndices.length / 3 > MESH_CONVERSION_LIMITS.maxTriangles ||
    (rawIndices.length / 3) * count > MESH_CONVERSION_LIMITS.maxIntersectionTests
  )
    return failure(
      'ALLOCATION_LIMIT',
      'Mesh conversion exceeds vertex, triangle or intersection-work budget',
    );
  const positions = new Float64Array(rawPositions),
    indices = new Uint32Array(rawIndices);
  if (!positions.every(Number.isFinite) || !indices.every((i) => i < positions.length / 3))
    return failure('INVALID_CONTRACT', 'Nonfinite mesh positions or invalid triangle indices');
  const vertices: Point[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0,
      y = positions[i + 1] ?? 0,
      z = positions[i + 2] ?? 0;
    const v = [0, 1, 2].map(
      (row) =>
        ((m[row] ?? 0) * x + (m[row + 4] ?? 0) * y + (m[row + 8] ?? 0) * z + (m[row + 12] ?? 0)) *
        unit,
    );
    const point: Point =
      axis === 'Z_UP' ? [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0] : [v[0] ?? 0, -(v[2] ?? 0), v[1] ?? 0];
    if (
      !point.every(
        (n) => Number.isFinite(n) && Math.abs(n) <= TERRAIN_V2_LIMITS.maxAbsCoordinate,
      ) ||
      !validElevation(point[2])
    )
      return failure(
        'INVALID_COORDINATE',
        'Transformed mesh exceeds coordinate or elevation range',
      );
    vertices.push(point);
  }
  const triangles: Triangle[] = [];
  let verticalFaces = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = vertices[indices[i] ?? 0],
      c = vertices[indices[i + 2] ?? 0],
      bb = vertices[indices[i + 1] ?? 0];
    if (!a || !bb || !c) return failure('INVALID_CONTRACT', 'Missing triangle vertex');
    const denominator = (bb[1] - c[1]) * (a[0] - c[0]) + (c[0] - bb[0]) * (a[1] - c[1]);
    if (denominator === 0) {
      verticalFaces++;
      continue;
    }
    if (!Number.isFinite(denominator))
      return failure('INVALID_COORDINATE', 'Triangle arithmetic overflow');
    triangles.push({ a, b: bb, c, denominator });
  }
  const heights = new Float64Array(count),
    validity = new Uint8Array(count),
    c = checked.value.coordinates;
  let holes = 0,
    multipleIntersections = 0,
    precisionLossSamples = 0,
    maxElevationRoundingError = 0;
  // ponytail: bounded direct triangle scan; add spatial indexing if larger accepted budgets require it.
  for (let y = b.minY; y <= b.maxY; y++)
    for (let x = b.minX; x <= b.maxX; x++) {
      const east = c.originEast + x * c.spacingEast,
        north = c.originNorth + y * c.spacingNorth;
      let first: number | null = null,
        low = Infinity,
        high = -Infinity,
        multiple = false;
      for (const t of triangles) {
        const wa =
          ((t.b[1] - t.c[1]) * (east - t.c[0]) + (t.c[0] - t.b[0]) * (north - t.c[1])) /
          t.denominator;
        const wb =
          ((t.c[1] - t.a[1]) * (east - t.c[0]) + (t.a[0] - t.c[0]) * (north - t.c[1])) /
          t.denominator;
        const wc = 1 - wa - wb;
        const tolerance = Number.EPSILON * 32;
        if (Math.min(wa, wb, wc) < -tolerance || Math.max(wa, wb, wc) > 1 + tolerance) continue;
        const height = wa * t.a[2] + wb * t.b[2] + wc * t.c[2];
        if (!validElevation(height))
          return failure('INVALID_CONTRACT', 'Mesh interpolation exceeds Float32 range');
        // Adjacent coplanar triangles share one intersection; distinct layers remain explicit.
        if (first === null) first = height;
        else if (
          Math.abs(first - height) >
          Number.EPSILON * 32 * Math.max(1, Math.abs(first), Math.abs(height))
        )
          multiple = true;
        low = Math.min(low, height);
        high = Math.max(high, height);
      }
      const offset = (y - b.minY) * width + x - b.minX;
      if (first === null) {
        holes++;
        continue;
      }
      if (multiple) {
        multipleIntersections++;
        if (choice === 'REJECT_MULTIPLE')
          return failure(
            'INVALID_CONTRACT',
            'Multiple height intersections; explicitly choose HIGHEST or LOWEST to discard layers',
          );
      }
      const height = choice === 'LOWEST' ? low : high;
      heights[offset] = height;
      validity[offset] = 1;
      const error = Math.abs(Math.fround(height) - height);
      if (error > 0) precisionLossSamples++;
      maxElevationRoundingError = Math.max(maxElevationRoundingError, error);
    }
  const staged = stageTerrainImport(checked.value, (x, y) => {
    const offset = (y - b.minY) * width + x - b.minX;
    return { valid: validity[offset] === 1, elevation: heights[offset] ?? 0 };
  });
  if (!staged.ok) return staged;
  return {
    ok: true,
    value: {
      snapshot: staged.value,
      source: {
        assetVersionId: source['assetVersionId'],
        positions: new Float64Array(positions),
        indices: new Uint32Array(indices),
      },
      diagnostics: {
        holes,
        multipleIntersections,
        verticalFaces,
        overhangOrCavePotential: verticalFaces > 0 || multipleIntersections > 0,
        resampling: true,
        precisionLossSamples,
        maxElevationRoundingError,
        coverage: (count - holes) / count,
        warnings: [
          'Triangle mesh resampled onto a meter-based grid; original topology, caves, materials and textures are retained only in the original asset.',
          ...(holes ? ['Uncovered grid vertices remain NoData.'] : []),
          ...(verticalFaces || multipleIntersections
            ? [
                'Vertical surfaces, overhangs or caves cannot be represented faithfully by a single-valued heightfield.',
              ]
            : []),
        ],
      },
    },
  };
}

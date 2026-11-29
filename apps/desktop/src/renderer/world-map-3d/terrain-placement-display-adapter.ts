import type { TerrainPlacement, TerrainFramePoint, MapFramePoint } from '@hairuibo/shared-types';
/** Explicit session-only rebasing; no persisted display coordinates or inferred datum. */
export interface TerrainPlacementDisplayInput {
  readonly placement: TerrainPlacement;
  readonly displayOrigin: {
    readonly east: number;
    readonly north: number;
    readonly elevation: number;
  };
}
function finite(...values: unknown[]): void {
  if (!values.every((v) => typeof v === 'number' && Number.isFinite(v)))
    throw new Error('PLACEMENT: nonfinite coordinate');
}
function requireObject(value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('PLACEMENT: missing explicit object');
}
function requireVersion(value: unknown): void {
  if (value !== '1.0.0') throw new Error('PLACEMENT: invalid contractVersion');
}
function point(point: TerrainFramePoint): TerrainFramePoint {
  finite(point.x, point.z);
  if (point.y !== null) finite(point.y);
  return point;
}
/** Pure data, matching the sealed mapPointToTerrain/terrainPointToMap convention.
 * T(E0-OE,H0-OH,-N0+ON) * Ry(+theta) * uniformScale. No Three objects. */
export class TerrainPlacementDisplayAdapter {
  readonly transform: {
    readonly translation: readonly [number, number, number];
    readonly rotationY: number;
    readonly scale: number;
  };
  private readonly origin: TerrainPlacementDisplayInput['displayOrigin'];
  constructor(input: TerrainPlacementDisplayInput) {
    requireObject(input);
    const p = input.placement;
    requireObject(p);
    const o = p.origin,
      d = input.displayOrigin;
    requireObject(o);
    requireObject(d);
    requireVersion(p.contractVersion);
    finite(o.x, o.y, o.elevation, p.scale, p.rotationDegrees, d.east, d.north, d.elevation);
    if (
      [o.x, o.y, o.elevation].some((v) => Math.abs(v) > 1e9) ||
      p.scale < 1e-6 ||
      p.scale > 1e6 ||
      Math.abs(p.rotationDegrees) >= 360
    )
      throw new Error('PLACEMENT: outside formal contract limits');
    if (
      Object.keys(p).some(
        (k) => !['contractVersion', 'origin', 'rotationDegrees', 'scale'].includes(k),
      ) ||
      Object.keys(o).some((k) => !['x', 'y', 'elevation'].includes(k))
    )
      throw new Error('PLACEMENT: unknown formal field');
    const translation: [number, number, number] = [
      o.x - d.east,
      o.elevation - d.elevation,
      d.north - o.y,
    ];
    finite(...translation);
    this.transform = Object.freeze({
      translation: Object.freeze(translation),
      rotationY: (p.rotationDegrees * Math.PI) / 180,
      scale: p.scale,
    });
    this.origin = Object.freeze({ ...d });
  }
  terrainToDisplay(input: TerrainFramePoint): TerrainFramePoint {
    const p = point(input),
      { translation: t, rotationY: r, scale: s } = this.transform,
      c = Math.cos(r),
      q = Math.sin(r);
    return point({
      x: t[0] + s * (c * p.x + q * p.z),
      y: p.y === null ? null : t[1] + s * p.y,
      z: t[2] + s * (-q * p.x + c * p.z),
    });
  }
  displayToTerrain(input: TerrainFramePoint): TerrainFramePoint {
    const p = point(input),
      { translation: t, rotationY: r, scale: s } = this.transform,
      c = Math.cos(r),
      q = Math.sin(r),
      x = (p.x - t[0]) / s,
      z = (p.z - t[2]) / s;
    return point({ x: c * x - q * z, y: p.y === null ? null : (p.y - t[1]) / s, z: q * x + c * z });
  }
  mapToDisplay(p: MapFramePoint): TerrainFramePoint {
    finite(p.x, p.y);
    if (p.elevation !== null) finite(p.elevation);
    return point({
      x: p.x - this.origin.east,
      y: p.elevation === null ? null : p.elevation - this.origin.elevation,
      z: this.origin.north - p.y,
    });
  }
  displayToMap(input: TerrainFramePoint): MapFramePoint {
    const p = point(input),
      x = p.x + this.origin.east,
      y = this.origin.north - p.z,
      elevation = p.y === null ? null : p.y + this.origin.elevation;
    finite(x, y);
    if (elevation !== null) finite(elevation);
    return { x, y, elevation };
  }
}

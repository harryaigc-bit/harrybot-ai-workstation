import {
  TERRAIN_V2_LIMITS,
  type TerrainPatch,
  type TerrainReader,
  type TerrainV2Result,
} from '@hairuibo/shared-types';

export interface MapPoint {
  east: number;
  north: number;
}
export interface BrushSettings {
  kind: 'RAISE' | 'LOWER' | 'FLATTEN' | 'SMOOTH';
  radius: number;
  strength: number;
  height: number;
}
const reject = (message: string): TerrainV2Result<never> => ({
  ok: false,
  error: { code: 'INVALID_COMMAND', message },
});

function distance(p: MapPoint, a: MapPoint, b: MapPoint): number {
  const dx = b.east - a.east,
    dy = b.north - a.north;
  const t = Math.max(
    0,
    Math.min(1, ((p.east - a.east) * dx + (p.north - a.north) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(p.east - a.east - t * dx, p.north - a.north - t * dy);
}

/** Spatial swept-disc brush. Repeated/overlapping path segments never multiply strength. */
export function planBrush(
  reader: TerrainReader,
  path: readonly MapPoint[],
  settings: BrushSettings,
): TerrainV2Result<TerrainPatch> {
  if (
    !['RAISE', 'LOWER', 'FLATTEN', 'SMOOTH'].includes(settings.kind) ||
    !Number.isFinite(settings.radius) ||
    settings.radius <= 0 ||
    settings.radius > 4096 ||
    !Number.isFinite(settings.strength) ||
    settings.strength < 0 ||
    settings.strength > 10000 ||
    !Number.isFinite(settings.height) ||
    !Number.isFinite(Math.fround(settings.height)) ||
    path.length === 0 ||
    path.length > 256 ||
    path.some((p) => !Number.isFinite(p.east) || !Number.isFinite(p.north))
  )
    return reject('Invalid brush settings or path (maximum 256 points)');
  const d = reader.describe(),
    c = d.coordinates,
    b = d.bounds;
  const xs = path.map((p) => (p.east - c.originEast) / c.spacingEast),
    ys = path.map((p) => (p.north - c.originNorth) / c.spacingNorth);
  const minX = Math.max(b.minX, Math.ceil(Math.min(...xs) - settings.radius / c.spacingEast));
  const maxX = Math.min(b.maxX, Math.floor(Math.max(...xs) + settings.radius / c.spacingEast));
  const minY = Math.max(b.minY, Math.ceil(Math.min(...ys) - settings.radius / c.spacingNorth));
  const maxY = Math.min(b.maxY, Math.floor(Math.max(...ys) + settings.radius / c.spacingNorth));
  if (
    Math.max(0, maxX - minX + 1) * Math.max(0, maxY - minY + 1) >
    TERRAIN_V2_LIMITS.maxCommandSamples
  )
    return reject('Brush candidate area exceeds 16384 samples; reduce radius or stroke extent');
  const changes: TerrainPatch['changes'][number][] = [];
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const old = reader.readSample(x, y);
      if (old.status === 'PENDING')
        return {
          ok: false,
          error: { code: 'PENDING', message: 'Load brush samples before planning' },
        };
      if (old.status !== 'VALID') continue;
      const p = {
        east: c.originEast + x * c.spacingEast,
        north: c.originNorth + y * c.spacingNorth,
      };
      let dist = Infinity;
      for (let i = 0; i < path.length; i++) {
        const a = path[i],
          next = path[i + 1] ?? a;
        if (a && next) dist = Math.min(dist, distance(p, a, next));
      }
      if (dist >= settings.radius) continue;
      const weight = 1 - dist / settings.radius;
      let h = old.elevation;
      if (settings.kind === 'RAISE' || settings.kind === 'LOWER')
        h += (settings.kind === 'RAISE' ? 1 : -1) * settings.strength * weight;
      else {
        let target = settings.height;
        if (settings.kind === 'SMOOTH') {
          let sum = 0,
            count = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const n = reader.readSample(x + dx, y + dy);
              if (n.status === 'VALID') {
                sum += n.elevation;
                count++;
              }
            }
          target = sum / count;
        }
        h += (target - h) * Math.min(1, settings.strength) * weight;
      }
      h = Math.fround(h);
      if (!Number.isFinite(h)) return reject('Brush height overflow');
      if (!Object.is(h, old.elevation))
        changes.push({
          x,
          y,
          before: { valid: true, elevation: old.elevation },
          after: { valid: true, elevation: h },
        });
    }
  return { ok: true, value: { schemaVersion: d.schemaVersion, identity: d.identity, changes } };
}

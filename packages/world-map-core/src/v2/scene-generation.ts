import type {
  SceneGenerationCapabilities,
  ScenePlan,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { validateGenerateSceneRequest, validateScenePlan } from './scene-generation-validation';
import { offlineScene, generationId } from './scene-generation-offline';
import { stagePreviewRegion, validatedPreview } from './constraint-staging';
import { restoreTerrain } from './terrain-snapshot';
import { pathPoints, pointInPolygon, transformPoint } from './scene-spatial';
import { failure } from './terrain-validation';
export interface SceneGenerationLifecycle {
  readonly signal?: { readonly aborted: boolean };
  readonly isCurrent?: () => boolean;
}
export function sceneGenerationCapabilities(): SceneGenerationCapabilities {
  return {
    offline: {
      status: 'AVAILABLE',
      model: 'offline-scene-v1',
      description:
        'Deterministic offline fictional layout with editable placeholders; this is not a live AI provider.',
    },
    live: { status: 'NOT_CONFIGURED' },
  };
}
/** Offline data generator only; callers explicitly accept a validated plan in one session operation. */
export function generateOfflineScene(
  input: TerrainSnapshot,
  requestInput: unknown,
  token: TerrainSessionToken,
  lifecycle: SceneGenerationLifecycle = {},
): TerrainV2Result<ScenePlan> {
  const current = (): boolean =>
    !lifecycle.signal?.aborted && (!lifecycle.isCurrent || lifecycle.isCurrent());
  if (!current()) return failure('SESSION_CLOSED', 'Generation cancelled or session is stale');
  const request = validateGenerateSceneRequest(requestInput, token, input);
  if (!request.ok) return request;
  const valid = validatedPreview(input);
  if (!valid.ok) return valid;
  const snapshot = valid.value,
    req = request.value,
    layout = offlineScene(snapshot, req);
  if (!layout.ok) return layout;
  let staged = snapshot;
  if (req.allowedElements.includes('TERRAIN')) {
    const restored = restoreTerrain(snapshot);
    if (!restored.ok) return restored;
    const r = req.targetRegion,
      c = snapshot.terrain.coordinates,
      w = (r.maxX - r.minX) * c.spacingEast,
      h = (r.maxY - r.minY) * c.spacingNorth,
      u = Math.min(w, h) / 64;
    const center = restored.value.readSample(
      Math.floor((r.minX + r.maxX) / 2),
      Math.floor((r.minY + r.maxY) / 2),
    );
    if (center.status !== 'VALID')
      return failure('NO_DATA', 'Generation center requires valid terrain');
    const created = new Set(layout.value.generatedObjectIds),
      objects = layout.value.scene.objects.filter(
        (o) => created.has(o.id) && ['ROAD', 'RIVER', 'LAKE', 'BUILDING'].includes(o.kind),
      );
    const shapes = objects.map((o) => ({
      object: o,
      points: pathPoints(o).map((p) => transformPoint(p, o.transform)),
    }));
    const phase =
      (parseInt(generationId(req.seed, req.prompt).slice(0, 8), 16) / 0xffffffff) * Math.PI * 2;
    const distance = (p: { east: number; north: number }, a: typeof p, b: typeof p): number => {
      const dx = b.east - a.east,
        dy = b.north - a.north,
        t = Math.max(
          0,
          Math.min(
            1,
            ((p.east - a.east) * dx + (p.north - a.north) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
      return Math.hypot(p.east - a.east - t * dx, p.north - a.north - t * dy);
    };
    const result = stagePreviewRegion(snapshot, r, (x, y, before) => {
      if (!current()) return failure('SESSION_CLOSED', 'Generation cancelled or session is stale');
      if (!before.valid)
        return failure(
          'NO_DATA',
          'Generation target contains NoData; fill/import explicitly before generation',
        );
      const point = {
        east: c.originEast + x * c.spacingEast,
        north: c.originNorth + y * c.spacingNorth,
      };
      let elevation =
        before.elevation +
        3 *
          u *
          Math.sin(((x - r.minX) / (r.maxX - r.minX)) * Math.PI * 2 + phase) *
          Math.cos(((y - r.minY) / (r.maxY - r.minY)) * Math.PI * 2);
      const fx = (x - r.minX) / (r.maxX - r.minX),
        fy = (y - r.minY) / (r.maxY - r.minY);
      if (/mountain|ridge|山/i.test(req.prompt))
        elevation += 14 * u * Math.exp(-(((fx - 0.22) / 0.15) ** 2 + ((fy - 0.18) / 0.23) ** 2));
      if (/valley|谷/i.test(req.prompt))
        elevation -= 5 * u * Math.exp(-(((fx - 0.68) / 0.1) ** 2)) * Math.sin(fy * Math.PI) ** 2;
      for (const shape of shapes) {
        let inside =
          shape.object.geometry.type === 'POLYGON' && pointInPolygon(point, shape.points);
        if (shape.object.geometry.type === 'PATH')
          for (let i = 1; i < shape.points.length; i++) {
            const a = shape.points[i - 1],
              b = shape.points[i];
            if (a && b && distance(point, a, b) <= shape.object.geometry.width / 2) inside = true;
          }
        if (inside)
          elevation =
            shape.object.kind === 'RIVER' || shape.object.kind === 'LAKE'
              ? Math.min(elevation, center.elevation - 2 * u)
              : center.elevation;
      }
      return { ok: true, value: { valid: true, elevation } };
    });
    if (!result.ok) return result;
    staged = result.value;
  }
  if (!current()) return failure('SESSION_CLOSED', 'Generation cancelled or session is stale');
  const plan: ScenePlan = {
    schemaVersion: '2.5.0',
    requestId: req.requestId,
    scope: { ...token },
    targetRegion: { ...req.targetRegion },
    unit: 'METER',
    mode: req.mode,
    snapshot: { ...staged, scene: layout.value.scene },
    generatedObjectIds: layout.value.generatedObjectIds,
    replacedObjectIds: layout.value.replacedObjectIds,
    provenance: {
      provider: 'OFFLINE_DETERMINISTIC',
      model: 'offline-scene-v1',
      seed: req.seed,
      prompt: req.prompt,
      liveProviderStatus: 'NOT_CONFIGURED',
    },
  };
  return validateScenePlan(plan, req, token, snapshot);
}

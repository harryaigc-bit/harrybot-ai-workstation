import { describe, expect, it } from 'vitest';
import type {
  GenerateSceneRequest,
  ScenePlan,
  TerrainSessionToken,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain } from './terrain-snapshot';
import { generateOfflineScene } from './scene-generation';
import { validateScenePlan, validateGenerateSceneRequest } from './scene-generation-validation';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const token: TerrainSessionToken = {
  schemaVersion: '2.0.0',
  projectId: id(1),
  worldMapId: id(2),
  documentId: id(3),
  sessionId: id(4),
  sessionEpoch: id(5),
  expectedRevision: 0,
};
function fixture(): { snapshot: TerrainSnapshot; request: GenerateSceneRequest; plan: ScenePlan } {
  const document = createBlankTerrain({
    schemaVersion: '2.0.0',
    identity: { projectId: id(1), worldMapId: id(2), documentId: id(3) },
    regionId: id(6),
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 1,
      spacingNorth: 1,
    },
    bounds: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
    baseElevation: 2,
  });
  if (!document.ok) throw Error(document.error.message);
  const snapshot = captureTerrain(document.value),
    request: GenerateSceneRequest = {
      schemaVersion: '2.5.0',
      requestId: id(7),
      prompt: 'An editable fictional village.',
      scope: token,
      targetRegion: { minX: 16, minY: 16, maxX: 48, maxY: 48 },
      unit: 'METER',
      allowedElements: [
        'TERRAIN',
        'ROAD',
        'RIVER',
        'LAKE',
        'BUILDING',
        'FLOOR',
        'ROOM',
        'FURNITURE',
        'TREE',
        'OBSTACLE',
      ],
      mode: 'NEW_MAP',
      replaceConfirmed: false,
      seed: 'test',
      budgets: {
        maxObjects: 128,
        maxLayers: 16,
        maxTerrainSamples: 16384,
        maxPlanBytes: 64 * 1024 * 1024,
      },
    };
  const generated = generateOfflineScene(snapshot, request, token);
  if (!generated.ok) throw Error(generated.error.message);
  return { snapshot, request, plan: generated.value };
}
describe('untrusted scene generation integrity', () => {
  it('rejects provider terrain mutations when an existing terrain layer is locked', () => {
    const f = fixture(),
      layer = {
        id: id(90),
        name: 'Locked terrain',
        category: 'TERRAIN' as const,
        locked: true,
        visible: true,
        order: 0,
      };
    const current = {
      ...f.snapshot,
      scene: {
        schemaVersion: '2.3.0' as const,
        layers: [layer],
        objects: [],
        assets: [],
        displayUnit: 'METER' as const,
        abstractUnitsPerMeter: 1,
      },
    };
    const plan = structuredClone(f.plan);
    if (!plan.snapshot.scene) throw Error('scene');
    plan.snapshot.scene.layers = [layer, ...plan.snapshot.scene.layers];
    expect(validateScenePlan(plan, f.request, token, current).ok).toBe(false);
  });
  it('bounds terrain changes to the exact region and rejects NoData validity changes', () => {
    const f = fixture();
    expect(f.plan.snapshot.samples.subarray(0, 5)).toEqual(f.snapshot.samples.subarray(0, 5));
    const outside = structuredClone(f.plan);
    new DataView(outside.snapshot.samples.buffer).setFloat32(0, 99, true);
    expect(validateScenePlan(outside, f.request, token, f.snapshot).ok).toBe(false);
    const hole = structuredClone(f.plan),
      offset = (20 * 65 + 20) * 5;
    hole.snapshot.samples[offset + 4] = 0;
    new DataView(hole.snapshot.samples.buffer).setFloat32(offset, 0, true);
    expect(validateScenePlan(hole, f.request, token, f.snapshot).ok).toBe(false);
  });
  it('includes path width in selected-region containment checks', () => {
    const f = fixture(),
      road = f.plan.snapshot.scene?.objects.find((o) => o.kind === 'ROAD');
    if (!road) throw Error('road');
    road.geometry.width = 1000;
    expect(validateScenePlan(f.plan, f.request, token, f.snapshot).ok).toBe(false);
  });
  it('uses only needed semantic layers when one allowed category has a one-layer budget', () => {
    const f = fixture(),
      request = {
        ...f.request,
        allowedElements: ['ROAD'] as const,
        budgets: { ...f.request.budgets, maxLayers: 1 },
      };
    const result = generateOfflineScene(f.snapshot, request, token);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.snapshot.scene?.layers).toHaveLength(1);
      expect(result.value.snapshot.samples).toEqual(f.snapshot.samples);
    }
  });
  it('rejects unix/UNC paths and unknown nested metadata instead of laundering it', () => {
    const f = fixture();
    for (const name of ['/etc/private/secrets', '\\\\host\\share\\file']) {
      const plan = structuredClone(f.plan),
        object = plan.snapshot.scene?.objects[0];
      if (!object) throw Error('object');
      object.name = name;
      expect(validateScenePlan(plan, f.request, token, f.snapshot).ok).toBe(false);
    }
    expect(
      validateGenerateSceneRequest(
        { ...f.request, budgets: { ...f.request.budgets, command: 'eval(x)' } },
        token,
        f.snapshot,
      ).ok,
    ).toBe(false);
    const plan = structuredClone(f.plan);
    Object.assign(plan.snapshot.terrain, { filesystemPath: '/etc/secrets' });
    expect(validateScenePlan(plan, f.request, token, f.snapshot).ok).toBe(false);
  });
  it('accepts provider property ordering while requiring exact field membership', () => {
    const f = fixture(),
      r = f.request.targetRegion;
    Object.assign(f.plan, {
      targetRegion: { maxY: r.maxY, maxX: r.maxX, minY: r.minY, minX: r.minX },
    });
    expect(validateScenePlan(f.plan, f.request, token, f.snapshot).ok).toBe(true);
  });
  it('rejects excessive geometry and response bytes', () => {
    const f = fixture(),
      object = f.plan.snapshot.scene?.objects[0];
    if (!object) throw Error('object');
    object.geometry.points = Array.from({ length: 1025 }, () => ({ east: 0, north: 0 }));
    expect(validateScenePlan(f.plan, f.request, token, f.snapshot).ok).toBe(false);
    expect(
      generateOfflineScene(
        f.snapshot,
        { ...f.request, budgets: { ...f.request.budgets, maxPlanBytes: 64 } },
        token,
      ).ok,
    ).toBe(false);
  });
  it('abandons a staged computation when its captured scope becomes stale', () => {
    const f = fixture(),
      before = structuredClone(f.snapshot);
    let checks = 0;
    expect(
      generateOfflineScene(f.snapshot, f.request, token, { isCurrent: () => ++checks < 8 }).ok,
    ).toBe(false);
    expect(f.snapshot).toEqual(before);
  });
});

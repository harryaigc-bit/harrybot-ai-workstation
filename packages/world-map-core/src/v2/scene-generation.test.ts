import { describe, expect, it } from 'vitest';
import type {
  GenerateSceneRequest,
  TerrainSessionToken,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain } from './terrain-snapshot';
import { planSceneCommand } from './scene-commands';
import { generateOfflineScene, sceneGenerationCapabilities } from './scene-generation';
import { validateGenerateSceneRequest, validateScenePlan } from './scene-generation-validation';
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
function snapshot(): TerrainSnapshot {
  const doc = createBlankTerrain({
    schemaVersion: '2.0.0',
    identity: {
      projectId: token.projectId,
      worldMapId: token.worldMapId,
      documentId: token.documentId,
    },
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
    baseElevation: 8,
  });
  if (!doc.ok) throw Error(doc.error.message);
  return captureTerrain(doc.value);
}
function request(): GenerateSceneRequest {
  return {
    schemaVersion: '2.5.0',
    requestId: id(7),
    prompt: '虚构的山谷村庄，有河流、湖泊、道路、房屋室内和树木。',
    scope: token,
    targetRegion: { minX: 0, minY: 0, maxX: 64, maxY: 64 },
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
      'FENCE',
      'MODEL',
    ],
    mode: 'NEW_MAP',
    replaceConfirmed: false,
    seed: 'fictional-valley',
    budgets: {
      maxObjects: 128,
      maxLayers: 16,
      maxTerrainSamples: 16384,
      maxPlanBytes: 64 * 1024 * 1024,
    },
  };
}
describe('deterministic offline complete fictional scene', () => {
  it('returns editable terrain/semantic interiors and honest provider capability provenance', () => {
    const input = snapshot(),
      before = structuredClone(input),
      req = request(),
      result = generateOfflineScene(input, req, token);
    if (!result.ok) throw Error(result.error.message);
    expect(generateOfflineScene(input, req, token)).toEqual(result);
    const scene = result.value.snapshot.scene;
    expect(scene?.layers).toHaveLength(7);
    for (const kind of req.allowedElements.filter((k) => k !== 'TERRAIN'))
      expect(scene?.objects.some((o) => o.kind === kind)).toBe(true);
    expect(scene?.objects.find((o) => o.kind === 'FURNITURE')?.parentId).not.toBeNull();
    expect(result.value.snapshot.samples).not.toEqual(input.samples);
    expect(result.value.provenance.provider).toBe('OFFLINE_DETERMINISTIC');
    expect(sceneGenerationCapabilities().live.status).toBe('NOT_CONFIGURED');
    expect(input).toEqual(before);
    expect(validateScenePlan(result.value, req, token, input).ok).toBe(true);
    const root = scene?.objects.find((o) => o.kind === 'BUILDING');
    if (!root) throw Error('building');
    expect(
      planSceneCommand(result.value.snapshot, {
        kind: 'PUT_OBJECT',
        object: { ...root, name: 'Independently editable' },
      }).ok,
    ).toBe(true);
  });
  it('adds independent content preserving old objects, replaces selected content only explicitly', () => {
    const input = snapshot(),
      initial = generateOfflineScene(input, request(), token);
    if (!initial.ok) throw Error(initial.error.message);
    const current = initial.value.snapshot,
      req = { ...request(), requestId: id(8), mode: 'ADD' as const };
    const added = generateOfflineScene(current, req, token);
    if (!added.ok) throw Error(added.error.message);
    for (const old of current.scene?.objects ?? [])
      expect(added.value.snapshot.scene?.objects).toContainEqual(old);
    const replace = { ...req, mode: 'REPLACE_REGION' as const };
    expect(generateOfflineScene(current, replace, token).ok).toBe(false);
    const replaced = generateOfflineScene(current, { ...replace, replaceConfirmed: true }, token);
    if (!replaced.ok) throw Error(replaced.error.message);
    expect(replaced.value.replacedObjectIds.length).toBeGreaterThan(0);
  });
  it.each([
    { unit: 'AUTO' },
    { prompt: 'DROP TABLE maps;' },
    { prompt: 'load file:///secret' },
    { callback: 'eval(payload)' },
    { budgets: { maxObjects: 999999 } },
    { allowedElements: ['ROOM'] },
  ])('rejects unsafe or uncalibrated request %j', (change) => {
    expect(validateGenerateSceneRequest({ ...request(), ...change }, token, snapshot()).ok).toBe(
      false,
    );
  });
  it('rejects wrong-project, stale-revision, old-epoch and cancelled requests', () => {
    const input = snapshot(),
      req = request();
    for (const change of [{ projectId: id(99) }, { expectedRevision: 1 }, { sessionEpoch: id(99) }])
      expect(generateOfflineScene(input, req, { ...token, ...change }).ok).toBe(false);
    const controller = new AbortController();
    controller.abort();
    expect(generateOfflineScene(input, req, token, { signal: controller.signal }).ok).toBe(false);
  });
  it('rejects over-budget generation without partial scene changes', () => {
    const input = snapshot(),
      before = structuredClone(input);
    expect(
      generateOfflineScene(
        input,
        { ...request(), budgets: { ...request().budgets, maxObjects: 1 } },
        token,
      ).ok,
    ).toBe(false);
    expect(input).toEqual(before);
  });
  it('rejects malicious provider fields, scripts, hierarchy cycles and dangling model dependencies', () => {
    const input = snapshot(),
      req = request(),
      generated = generateOfflineScene(input, req, token);
    if (!generated.ok) throw Error(generated.error.message);
    for (const mode of ['code', 'sql', 'path', 'cycle', 'asset', 'scope', 'outside']) {
      const plan = structuredClone(generated.value),
        scene = plan.snapshot.scene;
      if (!scene) throw Error('scene');
      const object = scene.objects[0];
      if (!object) throw Error('object');
      if (mode === 'code') Object.assign(object.geometry, { execute: 'eval("x")' });
      if (mode === 'sql') object.name = 'SELECT * FROM secrets';
      if (mode === 'path') object.name = 'C:\\private\\secret';
      if (mode === 'cycle') object.parentId = object.id;
      if (mode === 'asset')
        object.geometry = { ...object.geometry, type: 'MODEL', assetVersionId: id(99) };
      if (mode === 'scope') Object.assign(plan.scope, { sessionEpoch: id(99) });
      if (mode === 'outside') Object.assign(plan.snapshot.terrain.coordinates, { spacingEast: 2 });
      expect(validateScenePlan(plan, req, token, input).ok).toBe(false);
    }
  });
});

import type {
  ScenePlan,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { failure, validId } from './terrain-validation';
import { validatedPreview } from './constraint-staging';
import { strictSnapshotData, exactRecord } from './scene-generation-schema';
import {
  sameGenerationScope,
  validateGenerateSceneRequest,
  validGenerationScope,
} from './scene-generation-request';
import { replacementIds } from './scene-generation-offline';
import { unchangedGenerationTerrain } from './scene-generation-terrain';
import { emptyScene } from './scene-validation';
import { resolveObject, pathPoints, transformPoint } from './scene-spatial';
import { restoreTerrain } from './terrain-snapshot';
export {
  validateGenerateSceneRequest,
  GENERATION_ELEMENTS,
  GENERATION_LIMITS,
} from './scene-generation-request';

/** Provider output is data only. Validation never invokes commands or mutates a session. */
export function validateScenePlan(
  input: unknown,
  requestInput: unknown,
  token: TerrainSessionToken,
  currentInput: TerrainSnapshot,
): TerrainV2Result<ScenePlan> {
  const checked = validateGenerateSceneRequest(requestInput, token, currentInput);
  if (!checked.ok) return checked;
  const request = checked.value;
  if (
    !exactRecord(input, [
      'schemaVersion',
      'requestId',
      'scope',
      'targetRegion',
      'unit',
      'mode',
      'snapshot',
      'generatedObjectIds',
      'replacedObjectIds',
      'provenance',
    ]) ||
    input['schemaVersion'] !== '2.5.0' ||
    input['requestId'] !== request.requestId ||
    !validGenerationScope(input['scope']) ||
    !sameGenerationScope(input['scope'], token) ||
    !exactRecord(input['targetRegion'], ['minX', 'minY', 'maxX', 'maxY']) ||
    input['targetRegion']['minX'] !== request.targetRegion.minX ||
    input['targetRegion']['minY'] !== request.targetRegion.minY ||
    input['targetRegion']['maxX'] !== request.targetRegion.maxX ||
    input['targetRegion']['maxY'] !== request.targetRegion.maxY ||
    input['unit'] !== 'METER' ||
    input['mode'] !== request.mode ||
    !strictSnapshotData(input['snapshot'])
  )
    return failure('INVALID_CONTRACT', 'Invalid or stale ScenePlan schema/scope/units/data');
  const provenance = input['provenance'];
  if (
    !exactRecord(provenance, ['provider', 'model', 'seed', 'prompt', 'liveProviderStatus']) ||
    provenance['provider'] !== 'OFFLINE_DETERMINISTIC' ||
    provenance['model'] !== 'offline-scene-v1' ||
    provenance['seed'] !== request.seed ||
    provenance['prompt'] !== request.prompt ||
    provenance['liveProviderStatus'] !== 'NOT_CONFIGURED'
  )
    return failure(
      'INVALID_CONTRACT',
      'Unsupported or inconsistent generation provenance/provider',
    );
  const generated = input['generatedObjectIds'],
    replaced = input['replacedObjectIds'];
  if (
    !Array.isArray(generated) ||
    generated.length > request.budgets.maxObjects ||
    !generated.every(validId) ||
    new Set(generated).size !== generated.length ||
    !Array.isArray(replaced) ||
    replaced.length > 4096 ||
    !replaced.every(validId) ||
    new Set(replaced).size !== replaced.length
  )
    return failure('ALLOCATION_LIMIT', 'Invalid generated/replaced object ID budgets');
  const current = validatedPreview(currentInput),
    snapshot = validatedPreview(input['snapshot']);
  if (!current.ok) return current;
  if (!snapshot.ok) return snapshot;
  if (!unchangedGenerationTerrain(current.value, snapshot.value, request))
    return failure(
      'INVALID_COMMAND',
      'Plan changes terrain scope, lattice, validity or samples outside its approved region',
    );
  const old = current.value.scene ?? emptyScene(),
    scene = snapshot.value.scene ?? emptyScene();
  if (JSON.stringify(scene.generation) !== JSON.stringify(old.generation))
    return failure('INVALID_COMMAND', 'Provider may not rewrite accepted generation provenance');
  const expected = replacementIds(current.value, request);
  if (JSON.stringify([...replaced].sort()) !== JSON.stringify(expected))
    return failure(
      'INVALID_COMMAND',
      'Plan replacement scope differs from explicit confirmed selection',
    );
  const removed = new Set(replaced),
    created = new Set(generated),
    oldObjects = new Map(old.objects.map((o) => [o.id, o]));
  if (
    scene.objects.some((o) => !oldObjects.has(o.id) && !created.has(o.id)) ||
    generated.some((id) => oldObjects.has(id) || !scene.objects.some((o) => o.id === id))
  )
    return failure(
      'INVALID_COMMAND',
      'Plan object IDs do not match independently editable additions',
    );
  for (const o of old.objects) {
    if (removed.has(o.id)) {
      if (old.layers.some((l) => l.id === o.layerId && l.locked))
        return failure('INVALID_COMMAND', 'Cannot replace locked scene content');
      if (scene.objects.some((p) => p.id === o.id))
        return failure('INVALID_COMMAND', 'Replaced object still present');
    } else if (JSON.stringify(scene.objects.find((p) => p.id === o.id)) !== JSON.stringify(o))
      return failure('INVALID_COMMAND', 'Plan overwrites existing unselected objects');
  }
  for (const l of old.layers)
    if (JSON.stringify(scene.layers.find((p) => p.id === l.id)) !== JSON.stringify(l))
      return failure('INVALID_COMMAND', 'Plan overwrites existing semantic layers');
  const newLayers = scene.layers.filter((l) => !old.layers.some((o) => o.id === l.id));
  if (
    newLayers.length > request.budgets.maxLayers ||
    newLayers.some((l) => l.locked) ||
    scene.displayUnit !== old.displayUnit ||
    scene.abstractUnitsPerMeter !== old.abstractUnitsPerMeter
  )
    return failure(
      'INVALID_COMMAND',
      'Plan changes display units or creates locked/over-budget layers',
    );
  if (
    scene.assets.length !== old.assets.length ||
    old.assets.some((a) => {
      const next = scene.assets.find((p) => p.versionId === a.versionId);
      return (
        !next ||
        next.format !== a.format ||
        next.bytes.length !== a.bytes.length ||
        next.bytes.some((v, i) => v !== a.bytes[i])
      );
    })
  )
    return failure(
      'INVALID_COMMAND',
      'Generation may reference existing pinned assets; importing/replacing asset bytes requires the separate model import boundary',
    );
  const terrain = restoreTerrain(snapshot.value);
  if (!terrain.ok) return terrain;
  const r = request.targetRegion,
    c = snapshot.value.terrain.coordinates,
    minE = c.originEast + r.minX * c.spacingEast,
    maxE = c.originEast + r.maxX * c.spacingEast,
    minN = c.originNorth + r.minY * c.spacingNorth,
    maxN = c.originNorth + r.maxY * c.spacingNorth;
  for (const o of scene.objects.filter((o) => created.has(o.id))) {
    if (
      !request.allowedElements.includes(o.kind) ||
      Math.abs(o.transform.rotation) > 360 ||
      o.transform.scale < 0.0001 ||
      o.transform.scale > 10000 ||
      scene.layers.some((l) => l.id === o.layerId && l.locked)
    )
      return failure(
        'INVALID_COMMAND',
        'Generated object uses disallowed kind, unsafe transform or locked layer',
      );
    const resolved = resolveObject(scene, o, terrain.value);
    if (resolved.status !== 'VALID') return failure('NO_DATA', 'Generated anchor is unresolved');
    const points = o.geometry.points.length
      ? pathPoints(o)
      : [
          { east: -o.geometry.width / 2, north: -o.geometry.depth / 2 },
          { east: o.geometry.width / 2, north: -o.geometry.depth / 2 },
          { east: o.geometry.width / 2, north: o.geometry.depth / 2 },
          { east: -o.geometry.width / 2, north: o.geometry.depth / 2 },
        ];
    const margin =
      o.geometry.type === 'PATH' ? (o.geometry.width * resolved.transform.scale) / 2 : 0;
    if (
      points.some((p) => {
        const world = transformPoint(p, resolved.transform);
        return (
          world.east - margin < minE ||
          world.east + margin > maxE ||
          world.north - margin < minN ||
          world.north + margin > maxN
        );
      })
    )
      return failure('OUTSIDE', 'Generated geometry exceeds selected region');
  }
  const plan: ScenePlan = {
    schemaVersion: '2.5.0',
    requestId: request.requestId,
    scope: { ...token },
    targetRegion: { ...request.targetRegion },
    unit: 'METER',
    mode: request.mode,
    snapshot: snapshot.value,
    generatedObjectIds: [...generated],
    replacedObjectIds: [...replaced],
    provenance: {
      provider: 'OFFLINE_DETERMINISTIC',
      model: 'offline-scene-v1',
      seed: request.seed,
      prompt: request.prompt,
      liveProviderStatus: 'NOT_CONFIGURED',
    },
  };
  const metadata = {
    ...plan,
    snapshot: {
      ...snapshot.value,
      samples: undefined,
      scene: snapshot.value.scene
        ? {
            ...snapshot.value.scene,
            assets: snapshot.value.scene.assets.map((a) => ({ ...a, bytes: undefined })),
          }
        : undefined,
    },
  };
  const bytes =
    new globalThis.TextEncoder().encode(JSON.stringify(metadata)).length +
    snapshot.value.samples.length +
    scene.assets.reduce((n, a) => n + a.bytes.length, 0);
  return bytes <= request.budgets.maxPlanBytes
    ? { ok: true, value: plan }
    : failure('ALLOCATION_LIMIT', 'ScenePlan exceeds byte budget');
}

import {
  TERRAIN_V2_LIMITS,
  type ScenePoint,
  type TerrainHeightResult,
  type TerrainReader,
  type TerrainSessionToken,
  type WorldMapScene,
} from '@hairuibo/shared-types';
import {
  pathPoints,
  resolveObject,
  sampleOwner,
  transformPoint,
  type AsyncPagedTerrain,
} from '@hairuibo/world-map-core';

/** Read-only derived scene samples; authoritative owner pages remain bounded by the document. */
export async function prepareSceneReader(
  document: AsyncPagedTerrain,
  scene: WorldMapScene,
  token: TerrainSessionToken,
  signal?: AbortSignal,
): Promise<TerrainReader> {
  const expected = { ...token };
  const check = (): void => {
    if (signal?.aborted) throw new Error('SCENE_READER_ABORTED');
    const d = document.describe(),
      scope = document.scope();
    if (
      String(expected.schemaVersion) !== d.schemaVersion ||
      expected.projectId !== d.identity.projectId ||
      expected.worldMapId !== d.identity.worldMapId ||
      expected.documentId !== d.identity.documentId ||
      expected.sessionEpoch !== scope.sessionEpoch
    )
      throw new Error('SCENE_READER_SCOPE_MISMATCH');
    if (
      !Number.isSafeInteger(expected.expectedRevision) ||
      expected.expectedRevision !== d.draftRevision
    )
      throw new Error('SCENE_READER_REVISION_CONFLICT');
  };
  check();
  if (scene.objects.length > 4096 || scene.objects.some((o) => o.geometry.points.length > 1024))
    throw new Error('SCENE_READER_OBJECT_BUDGET');
  // Geometry and transforms are detached before the first asynchronous page load.
  // Model bytes are not needed to resolve terrain anchors or path edges.
  const view = { ...scene, objects: structuredClone(scene.objects), assets: [] };
  const byId = new Map(view.objects.map((o) => [o.id, o]));
  if (byId.size !== view.objects.length) throw new Error('SCENE_READER_HIERARCHY');
  for (const object of view.objects) {
    const visited = new Set<string>();
    let current = object;
    for (;;) {
      if (visited.has(current.id) || visited.size >= 16) throw new Error('SCENE_READER_HIERARCHY');
      visited.add(current.id);
      if (current.parentId === null) break;
      const parent = byId.get(current.parentId);
      if (!parent) throw new Error('SCENE_READER_HIERARCHY');
      current = parent;
    }
  }
  const descriptor = document.describe(),
    b = descriptor.bounds,
    c = descriptor.coordinates;
  const values = new Map<string, TerrainHeightResult>();
  const requests = new Map<string, { key: string; x: number; y: number }[]>();
  const pending = new Set<string>();
  const add = (x: number, y: number): void => {
    const key = `${x},${y}`;
    if (values.has(key) || pending.has(key)) return;
    if (values.size + pending.size >= 65536) throw new Error('SCENE_READER_SAMPLE_BUDGET');
    pending.add(key);
    const id = sampleOwner(x, y).tileId;
    const page = requests.get(id) ?? [];
    page.push({ key, x, y });
    requests.set(id, page);
  };
  const addHeight = (point: ScenePoint): void => {
    if (!Number.isFinite(point.east) || !Number.isFinite(point.north)) return;
    // Match sampleHeight's exact lattice snap and inclusive maximum-boundary cell.
    const lattice = (world: number, origin: number, spacing: number): number => {
      const value = (world - origin) / spacing,
        nearest = Math.round(value);
      return origin + nearest * spacing === world ? nearest : value;
    };
    const x = lattice(point.east, c.originEast, c.spacingEast);
    const y = lattice(point.north, c.originNorth, c.spacingNorth);
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return;
    const ix = Math.min(Math.floor(x), b.maxX - 1),
      iy = Math.min(Math.floor(y), b.maxY - 1);
    for (const sx of [ix, ix + 1]) for (const sy of [iy, iy + 1]) add(sx, sy);
  };
  const stream = async (): Promise<void> => {
    for (const [id, samples] of requests) {
      check();
      await document.ensurePages([id], signal);
      check();
      for (const { key, x, y } of samples) values.set(key, { ...document.readSample(x, y) });
    }
    requests.clear();
    pending.clear();
    check();
  };
  const reader: TerrainReader = Object.freeze({
    describe: () => structuredClone(descriptor),
    readSample: (x: number, y: number): TerrainHeightResult => {
      if (
        !Number.isSafeInteger(x) ||
        !Number.isSafeInteger(y) ||
        Math.abs(x) > TERRAIN_V2_LIMITS.maxAbsIndex ||
        Math.abs(y) > TERRAIN_V2_LIMITS.maxAbsIndex
      )
        return { status: 'INVALID_COORDINATE' };
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { status: 'OUTSIDE' };
      const value = values.get(`${x},${y}`);
      return value ? { ...value } : { status: 'PENDING', pageId: sampleOwner(x, y).tileId };
    },
  });
  for (const object of view.objects)
    if (object.parentId === null && object.anchor === 'FOLLOW_TERRAIN') addHeight(object.transform);
  await stream();
  for (const object of view.objects) {
    if (object.geometry.type !== 'PATH') continue;
    const resolved = resolveObject(view, object, reader);
    if (resolved.status !== 'VALID') continue;
    const path = pathPoints(object).map((p) => transformPoint(p, resolved.transform));
    // Keep the edge samples identical to sceneObjectGeometry, including parent scale/rotation.
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        a = path[Math.max(0, i - 1)],
        z = path[Math.min(path.length - 1, i + 1)];
      if (!p || !a || !z) continue;
      const length = Math.hypot(z.east - a.east, z.north - a.north) || 1;
      const dx =
        ((-(z.north - a.north) / length) * object.geometry.width * resolved.transform.scale) / 2;
      const dy =
        (((z.east - a.east) / length) * object.geometry.width * resolved.transform.scale) / 2;
      for (const side of [-1, 1])
        addHeight({ east: p.east + dx * side, north: p.north + dy * side });
    }
  }
  await stream();
  return reader;
}

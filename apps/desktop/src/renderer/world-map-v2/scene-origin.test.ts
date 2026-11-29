import { describe, it, expect } from 'vitest';
import { Box3, LineSegments, Mesh, Raycaster, Vector3 } from 'three';
import { fixtureInput } from './fixtures';
import { WorldMapDocumentSession } from './document-session';
import { SceneEditor } from './scene-editor';
import { buildSemanticRoot, disposeSemanticRoot, pickBatchedObjectId } from './scene-geometry';
describe('semantic projection derives the same rebased East/North origin as terrain', () => {
  it('rebases before Float32 allocation so fractional far-origin placements remain distinct', () => {
    const base = fixtureInput(),
      created = WorldMapDocumentSession.create(
        {
          ...base,
          coordinates: {
            ...base.coordinates,
            originEast: 9e7,
            originNorth: 9e7,
            spacingEast: 0.25,
            spacingNorth: 0.25,
          },
        },
        crypto.randomUUID(),
      );
    if (!created.ok) throw new Error(created.error.message);
    const s = created.value,
      editor = new SceneEditor(s, () => {});
    editor.initialize();
    expect(editor.create('BUILDING', { east: 9e7 + 0.5, north: 9e7 + 0.25 }, 'NONE', 0, 1).ok).toBe(
      true,
    );
    const scene = s.snapshot().scene;
    if (!scene) throw new Error('scene');
    const before = s.snapshot(),
      root = buildSemanticRoot(scene, s.terrain),
      center = new Box3().setFromObject(root).getCenter(new Vector3());
    expect(center.x).toBeCloseTo(0.5, 6);
    expect(center.z).toBeCloseTo(-0.25, 6);
    expect(s.snapshot()).toEqual(before);
    disposeSemanticRoot(root);
    expect(root.parent).toBeNull();
  });

  it('builds finite non-NaN 3D visuals for street props, skyscrapers, and room furniture', () => {
    const base = fixtureInput();
    const created = WorldMapDocumentSession.create(base, crypto.randomUUID());
    if (!created.ok) throw new Error(created.error.message);
    const s = created.value;
    const editor = new SceneEditor(s, () => {});
    editor.initialize();

    const snap = s.snapshot();
    const layerOf = (cat: string) => snap.scene!.layers.find((l) => l.category === cat)!.id;
    const obsLayer = layerOf('OBSTACLES');
    const treeLayer = layerOf('VEGETATION');
    const bldLayer = layerOf('BUILDINGS');
    const furnLayer = layerOf('FURNITURE');

    const buildingId = crypto.randomUUID();
    const floorId = crypto.randomUUID();
    const roomId = crypto.randomUUID();
    const objects = [
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '分类垃圾桶',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 2, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 1.1, depth: 0.65, height: 1.1, curved: false },
        color: '#334155',
      },
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '滨江公园座椅',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 4, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 2.2, depth: 0.8, height: 0.9, curved: false },
        color: '#92400e',
      },
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '栖霞里公交站亭',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 6, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 4.4, depth: 1.8, height: 2.8, curved: false },
        color: '#475569',
      },
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '防风炉灶三轮馄饨车',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 8, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 2.2, depth: 3.6, height: 2.1, curved: false },
        color: '#b45309',
      },
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '赵小满外卖电动车',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 10, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 0.9, depth: 2.1, height: 1.3, curved: false },
        color: '#eab308',
      },
      {
        id: crypto.randomUUID(),
        layerId: obsLayer,
        kind: 'OBSTACLE' as const,
        name: '老街巡逻汽车',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 12, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 2.2, depth: 4.6, height: 1.6, curved: false },
        color: '#475569',
      },
      {
        id: crypto.randomUUID(),
        layerId: treeLayer,
        kind: 'TREE' as const,
        name: '临江垂柳',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 14, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 5, depth: 5, height: 6.8, curved: false },
        color: '#5a8f52',
      },
      {
        id: crypto.randomUUID(),
        layerId: treeLayer,
        kind: 'TREE' as const,
        name: '街边花坛',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 16, north: 2, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 3.6, depth: 1.8, height: 1.1, curved: false },
        color: '#4d7c4f',
      },
      {
        id: crypto.randomUUID(),
        layerId: bldLayer,
        kind: 'BUILDING' as const,
        name: '远景金融中心摩天楼',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 50, north: 50, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -12, north: -12 },
            { east: 12, north: -12 },
            { east: 12, north: 12 },
            { east: -12, north: 12 },
          ],
          width: 24,
          depth: 24,
          height: 120,
          curved: false,
        },
        color: '#60a5fa',
      },
      {
        id: buildingId,
        layerId: bldLayer,
        kind: 'BUILDING' as const,
        name: '栖霞里主楼',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 25, north: 25, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -6, north: -4 },
            { east: 6, north: -4 },
            { east: 6, north: 4 },
            { east: -6, north: 4 },
          ],
          width: 12,
          depth: 8,
          height: 4,
          curved: false,
        },
        color: '#5b6472',
      },
      {
        id: floorId,
        layerId: bldLayer,
        kind: 'FLOOR' as const,
        name: '1F',
        parentId: buildingId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: 0, north: 0, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -6, north: -4 },
            { east: 6, north: -4 },
            { east: 6, north: 4 },
            { east: -6, north: 4 },
          ],
          width: 12,
          depth: 8,
          height: 0.2,
          curved: false,
        },
        color: '#5b6472',
      },
      {
        id: roomId,
        layerId: bldLayer,
        kind: 'ROOM' as const,
        name: '公共大厨房',
        parentId: floorId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: 0, north: 0, up: 0.2, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -5, north: -3 },
            { east: 5, north: -3 },
            { east: 5, north: 3 },
            { east: -5, north: 3 },
          ],
          width: 10,
          depth: 6,
          height: 3.4,
          curved: false,
        },
        color: '#e2e8f0',
      },
      {
        id: crypto.randomUUID(),
        layerId: furnLayer,
        kind: 'FURNITURE' as const,
        name: '水泥双头大灶台',
        parentId: roomId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: -2, north: 0, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 2.4, depth: 0.9, height: 0.9, curved: false },
        color: '#cbd5e1',
      },
      {
        id: crypto.randomUUID(),
        layerId: furnLayer,
        kind: 'FURNITURE' as const,
        name: '古籍书架',
        parentId: roomId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: 1, north: 1.5, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 1.6, depth: 0.5, height: 2.0, curved: false },
        color: '#713f12',
      },
      {
        id: crypto.randomUUID(),
        layerId: furnLayer,
        kind: 'FURNITURE' as const,
        name: '丙烯画架',
        parentId: roomId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: 3, north: -1, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 0.9, depth: 0.9, height: 1.7, curved: false },
        color: '#92400e',
      },
      {
        id: crypto.randomUUID(),
        layerId: furnLayer,
        kind: 'FURNITURE' as const,
        name: '木楼梯',
        parentId: roomId,
        anchor: 'FIXED_WORLD' as const,
        transform: { east: -3.5, north: -1, up: 0, rotation: 0, scale: 1 },
        geometry: { type: 'BOX' as const, points: [], width: 1.4, depth: 2.4, height: 2.2, curved: false },
        color: '#78350f',
      },
    ];
    const scene = { ...snap.scene!, objects };
    const root = buildSemanticRoot(scene, s.terrain, buildingId, floorId, null);
    let hasNaN = false;
    let meshes = 0;
    root.traverse((obj) => {
      if (obj instanceof Mesh) {
        meshes++;
        const pos = obj.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
            hasNaN = true;
          }
        }
      }
    });
    expect(meshes).toBeGreaterThan(25);
    expect(hasNaN).toBe(false);
    disposeSemanticRoot(root);
  });

  it('builds finite storefront signboards and glass skyscrapers while preserving exact footprint centers', () => {
    const base = fixtureInput();
    const created = WorldMapDocumentSession.create(
      {
        ...base,
        bounds: { minX: 0, minY: 0, maxX: 63, maxY: 63 },
        coordinates: { ...base.coordinates, spacingEast: 4, spacingNorth: 4 },
      },
      crypto.randomUUID(),
    );
    if (!created.ok) throw new Error(created.error.message);
    const s = created.value;
    const editor = new SceneEditor(s, () => {});
    editor.initialize();

    const snap = s.snapshot();
    const bldLayer = snap.scene!.layers.find((l) => l.category === 'BUILDINGS')!.id;
    const roadLayer = snap.scene!.layers.find((l) => l.category === 'ROADS')!.id;

    const objects = [
      {
        id: crypto.randomUUID(),
        layerId: bldLayer,
        kind: 'BUILDING' as const,
        name: '栖霞街·光阴钟表铺',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 20, north: 20, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -6, north: -5 },
            { east: 6, north: -5 },
            { east: 6, north: 5 },
            { east: -6, north: 5 },
          ],
          width: 12,
          depth: 10,
          height: 7.4,
          curved: false,
        },
        color: '#7c2d12',
      },
      {
        id: crypto.randomUUID(),
        layerId: bldLayer,
        kind: 'BUILDING' as const,
        name: '江南环球贸易广场',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 90, north: 90, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'POLYGON' as const,
          points: [
            { east: -20, north: -18 },
            { east: 20, north: -18 },
            { east: 20, north: 18 },
            { east: -20, north: 18 },
          ],
          width: 40,
          depth: 36,
          height: 185,
          curved: false,
        },
        color: '#2563eb',
      },
      {
        id: crypto.randomUUID(),
        layerId: roadLayer,
        kind: 'ROAD' as const,
        name: '新城大道',
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east: 10, north: 50, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'PATH' as const,
          points: [
            { east: 0, north: 0 },
            { east: 140, north: 0 },
          ],
          width: 18,
          depth: 18,
          height: 0.25,
          curved: false,
        },
        color: '#334155',
      },
    ];
    const shopRoot = buildSemanticRoot({ ...snap.scene!, objects: [objects[0]!] }, s.terrain);
    const shopCenter = new Box3().setFromObject(shopRoot).getCenter(new Vector3());
    expect(shopCenter.x).toBeCloseTo(20, 6);
    expect(shopCenter.z).toBeCloseTo(-20, 6);

    const towerRoot = buildSemanticRoot({ ...snap.scene!, objects: [objects[1]!] }, s.terrain);
    const towerCenter = new Box3().setFromObject(towerRoot).getCenter(new Vector3());
    expect(towerCenter.x).toBeCloseTo(90, 6);
    expect(towerCenter.z).toBeCloseTo(-90, 6);

    const fullRoot = buildSemanticRoot({ ...snap.scene!, objects }, s.terrain);
    let meshes = 0;
    let hasNaN = false;
    fullRoot.traverse((obj) => {
      if (obj instanceof Mesh) {
        meshes++;
        const pos = obj.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
            hasNaN = true;
          }
        }
      }
    });
    expect(meshes).toBeGreaterThanOrEqual(8);
    expect(hasNaN).toBe(false);

    disposeSemanticRoot(shopRoot);
    disposeSemanticRoot(towerRoot);
    disposeSemanticRoot(fullRoot);
  });

  it('batches 60+ static objects into minimal draw calls with exact bounds and triangle picking', () => {
    const base = fixtureInput();
    const created = WorldMapDocumentSession.create(
      {
        ...base,
        coordinates: {
          ...base.coordinates,
          spacingEast: 4,
          spacingNorth: 4,
        },
      },
      crypto.randomUUID(),
    );
    if (!created.ok) throw new Error(created.error.message);
    const s = created.value;
    const editor = new SceneEditor(s, () => {});
    editor.initialize();

    const snap = s.snapshot();
    const layerOf = (cat: string) => snap.scene!.layers.find((l) => l.category === cat)!.id;
    const bldLayer = layerOf('BUILDINGS');
    const treeLayer = layerOf('VEGETATION');
    const furnLayer = layerOf('FURNITURE');

    const objects = Array.from({ length: 60 }, (_, idx) => {
      const col = idx % 8;
      const row = Math.floor(idx / 8);
      const east = -52 + col * 15;
      const north = -52 + row * 15;
      const kind = idx % 3 === 0 ? ('BUILDING' as const) : idx % 3 === 1 ? ('TREE' as const) : ('FURNITURE' as const);
      return {
        id: crypto.randomUUID(),
        name:
          kind === 'BUILDING'
            ? `街边商铺#${idx}`
            : kind === 'TREE'
              ? `行道树#${idx}`
              : `路灯长椅#${idx}`,
        kind,
        layerId: kind === 'BUILDING' ? bldLayer : kind === 'TREE' ? treeLayer : furnLayer,
        parentId: null,
        anchor: 'FOLLOW_TERRAIN' as const,
        transform: { east, north, up: 0, rotation: 0, scale: 1 },
        geometry: {
          type: 'BOX' as const,
          points: [],
          width: kind === 'BUILDING' ? 8 : 3,
          depth: kind === 'BUILDING' ? 6 : 3,
          height: kind === 'BUILDING' ? 7.5 : 4.2,
          curved: false,
        },
        color: idx % 2 === 0 ? '#d97706' : '#2563eb',
      };
    });

    const batchedScene = { ...snap.scene!, objects };
    const selectedTarget = objects[15]!;
    const batched = buildSemanticRoot(batchedScene, s.terrain, null, null, selectedTarget.id);
    const unbatched = buildSemanticRoot(batchedScene, s.terrain, null, null, selectedTarget.id, {
      batch: false,
    });

    let meshCount = 0;
    let lineCount = 0;
    let hasNaN = false;
    batched.traverse((obj) => {
      if (obj instanceof Mesh) {
        meshCount++;
        const pos = obj.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
            hasNaN = true;
          }
        }
      } else if (obj instanceof LineSegments && !obj.userData['selectionBoxFor']) {
        lineCount++;
      }
    });

    expect(hasNaN).toBe(false);
    expect(meshCount + lineCount).toBeLessThanOrEqual(30);

    batched.updateMatrixWorld(true);
    unbatched.updateMatrixWorld(true);
    const batchedBox = new Box3().setFromObject(batched);
    const unbatchedBox = new Box3().setFromObject(unbatched);
    expect(batchedBox.min.distanceTo(unbatchedBox.min)).toBeLessThan(1e-4);
    expect(batchedBox.max.distanceTo(unbatchedBox.max)).toBeLessThan(1e-4);

    const boundsMap = batched.userData['objectBounds'] as Map<string, Box3> | undefined;
    expect(boundsMap?.size).toBe(60);

    for (const probe of [objects[0]!, objects[10]!, objects[33]!]) {
      const box = boundsMap?.get(probe.id);
      expect(box).toBeDefined();
      const center = box!.getCenter(new Vector3());
      const raycaster = new Raycaster(new Vector3(center.x, 120, center.z), new Vector3(0, -1, 0));
      const hits = raycaster
        .intersectObjects(batched.children, true)
        .filter((h) => !h.object.userData['skipPick']);
      expect(hits.length).toBeGreaterThan(0);
      expect(pickBatchedObjectId(hits[0]!)).toBe(probe.id);
    }

    disposeSemanticRoot(batched);
    disposeSemanticRoot(unbatched);
  });
});

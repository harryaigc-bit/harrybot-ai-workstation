// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { Box3, BufferGeometry, Float32BufferAttribute, Mesh } from 'three';
import { createFixture, fixtureInput } from './fixtures';
import { WorldMapDocumentSession } from './document-session';
import { sampleHeight } from '@hairuibo/world-map-core';
import { SceneEditor } from './scene-editor';
import { exportSceneGeometry, type GeometryExportOptions } from './scene-export';
import { clipGeometry } from './export-clipping';
const options: GeometryExportOptions = {
  format: 'GLB',
  coordinates: 'LOCAL',
  merged: false,
  geometryOnly: false,
  selection: null,
};
describe('actual 3D export formats and geometric selection', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['ROAD', 'RIVER'] as const)(
    'geometrically clips %s width and centerline at the selected boundary',
    async (kind) => {
      const s = createFixture('flat'),
        editor = new SceneEditor(s, () => {});
      editor.initialize();
      expect(editor.create(kind, { east: -10, north: 0 }, 'NONE', 0, 1).ok).toBe(true);
      const output = await exportSceneGeometry(s.snapshot(), {
          ...options,
          format: 'OBJ',
          coordinates: 'GLOBAL',
          selection: [
            { east: -2, north: -1 },
            { east: 2, north: -1 },
            { east: 2, north: 1 },
            { east: -2, north: 1 },
          ],
        }),
        root = new OBJLoader().parse(new TextDecoder().decode(output.files.get('scene.obj')));
      const mesh = root.getObjectByName(kind);
      expect(mesh).toBeDefined();
      if (!mesh) throw new Error('path missing');
      const box = new Box3().setFromObject(mesh);
      expect(box.min.x).toBe(-2);
      expect(box.max.x).toBe(2);
      expect(box.min.z).toBe(-1);
      expect(box.max.z).toBe(1);
    },
  );
  it('clips local exports against the same translated polygon coordinates', async () => {
    const s = createFixture('flat'),
      selection = [
        { east: 7, north: 9 },
        { east: 12, north: 9 },
        { east: 12, north: 14 },
        { east: 7, north: 14 },
      ];
    const result = await exportSceneGeometry(s.snapshot(), {
        ...options,
        format: 'OBJ',
        selection,
      }),
      root = new OBJLoader().parse(new TextDecoder().decode(result.files.get('scene.obj'))),
      box = new Box3().setFromObject(root);
    expect(box.min.x).toBe(0);
    expect(box.max.x).toBe(5);
    expect(box.min.z).toBe(-5);
    expect(box.max.z).toBe(0);
    expect(result.sourceToExport).toMatchObject({ east: -7, north: -9 });
  });
  it('preserves triangulated elevations and NoData holes in geometrically clipped terrain', async () => {
    const s = createFixture('boundaries'),
      selection = [
        { east: -3.5, north: -3.5 },
        { east: 3.5, north: -3.5 },
        { east: 3.5, north: 3.5 },
        { east: -3.5, north: 3.5 },
      ];
    const result = await exportSceneGeometry(s.snapshot(), {
      ...options,
      format: 'OBJ',
      coordinates: 'GLOBAL',
      selection,
    });
    const root = new OBJLoader().parse(new TextDecoder().decode(result.files.get('scene.obj')));
    let faces = 0;
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const geometry = node.geometry as BufferGeometry,
        p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i += 3) {
        const east = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3,
          north = -(p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3,
          elevation = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3,
          h = sampleHeight(s.terrain, east, north);
        expect(h.status).toBe('VALID');
        if (h.status === 'VALID') expect(elevation).toBeCloseTo(h.elevation, 5);
        faces++;
      }
    });
    expect(faces).toBeGreaterThan(0);
  });
  it('rebases coordinates before Float32 allocation and cancels an in-progress export without changing the draft', async () => {
    const base = fixtureInput(),
      input = {
        ...base,
        coordinates: {
          ...base.coordinates,
          originEast: 1e8,
          originNorth: 1e8,
          spacingEast: 0.25,
          spacingNorth: 0.25,
        },
      };
    const created = WorldMapDocumentSession.create(input, crypto.randomUUID());
    if (!created.ok) throw new Error(created.error.message);
    const s = created.value,
      before = s.snapshot(),
      out = await exportSceneGeometry(before, { ...options, format: 'OBJ' }),
      root = new OBJLoader().parse(new TextDecoder().decode(out.files.get('scene.obj'))),
      box = new Box3().setFromObject(root);
    expect(box.min.x).toBe(0);
    expect(box.max.x).toBe(16);
    expect(box.min.z).toBe(-16);
    expect(box.max.z).toBe(0);
    const cancellation = new AbortController();
    await expect(
      exportSceneGeometry(before, {
        ...options,
        signal: cancellation.signal,
        onProgress: () => cancellation.abort(),
      }),
    ).rejects.toThrow('CANCELLED');
    expect(s.snapshot()).toEqual(before);
  });
  it.each(['GLB', 'GLTF', 'OBJ'] as const)(
    'produces actual %s geometry accepted by independent loader',
    async (format) => {
      // jsdom's AbortSignal is from a different realm than Node's native Request.
      // This loader test uses immutable embedded data and no network cancellation.
      if (format === 'GLTF')
        vi.stubGlobal(
          'Request',
          class extends Request {
            constructor(input: RequestInfo | URL, init?: RequestInit) {
              super(input, { ...init, signal: undefined });
            }
          },
        );
      const s = createFixture('flat'),
        editor = new SceneEditor(s, () => {});
      editor.initialize();
      editor.create('BUILDING', { east: 2, north: 3 }, 'NONE', 0, 2);
      const output = await exportSceneGeometry(s.snapshot(), { ...options, format });
      expect(output.files.size).toBeGreaterThanOrEqual(2);
      let root;
      if (format === 'OBJ') {
        const text = new TextDecoder().decode(output.files.get('scene.obj'));
        expect(text).toContain('\nf ');
        root = new OBJLoader().parse(text);
        expect(output.files.has('scene.mtl')).toBe(true);
      } else {
        const bytes = output.files.get(format === 'GLB' ? 'scene.glb' : 'scene.gltf');
        if (!bytes) throw new Error('output');
        const input =
          format === 'GLB' ? new Uint8Array(bytes).buffer : new TextDecoder().decode(bytes);
        root = (await new GLTFLoader().parseAsync(input, '')).scene;
      }
      expect(new Box3().setFromObject(root).isEmpty()).toBe(false);
      expect(output.objectIds).toContain(
        s.snapshot().scene?.objects.find((o) => o.kind === 'BUILDING')?.id,
      );
    },
  );
  it('clips terrain/continuous paths but retains whole intersecting buildings and descendants', async () => {
    const s = createFixture('flat'),
      editor = new SceneEditor(s, () => {});
    editor.initialize();
    editor.create('BUILDING', { east: 4, north: 0 }, 'NONE', 0, 2);
    editor.create('ROAD', { east: -12, north: 0 }, 'NONE', 0, 1);
    const selection = [
      { east: -2, north: -2 },
      { east: 2, north: -2 },
      { east: 2, north: 2 },
      { east: -2, north: 2 },
    ];
    const out = await exportSceneGeometry(s.snapshot(), {
      ...options,
      format: 'OBJ',
      coordinates: 'GLOBAL',
      selection,
    });
    const obj = new OBJLoader().parse(new TextDecoder().decode(out.files.get('scene.obj')));
    expect(new Box3().setFromObject(obj).max.x).toBeGreaterThan(2);
    expect(out.warnings.join()).toContain('retained whole');
    expect(
      out.objectIds.filter((id) => s.snapshot().scene?.objects.some((o) => o.id === id)),
    ).toHaveLength(6); // building+2floors+2rooms+road
  });
  it('clips triangles against a concave polygon with all generated vertices inside its extent', () => {
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new Float32BufferAttribute(
        [-10, 0, 10, 10, 0, 10, 10, 0, -10, -10, 0, 10, 10, 0, -10, -10, 0, -10],
        3,
      ),
    );
    const out = clipGeometry(g, [
        { east: 0, north: 0 },
        { east: 4, north: 0 },
        { east: 4, north: 1 },
        { east: 1, north: 1 },
        { east: 1, north: 4 },
        { east: 0, north: 4 },
      ]),
      b = out.getAttribute('position');
    expect(b.count).toBeGreaterThan(0);
    for (let i = 0; i < b.count; i++) {
      expect(b.getX(i)).toBeGreaterThanOrEqual(0);
      expect(b.getX(i)).toBeLessThanOrEqual(4);
      expect(-b.getZ(i)).toBeGreaterThanOrEqual(0);
      expect(-b.getZ(i)).toBeLessThanOrEqual(4);
    }
  });
  it('records reversible local origin and supports merged geometry-only output and cancellation', async () => {
    const s = createFixture('flat'),
      before = s.snapshot(),
      out = await exportSceneGeometry(before, {
        ...options,
        format: 'OBJ',
        merged: true,
        geometryOnly: true,
      });
    expect(out.sourceToExport).toMatchObject({ east: 32, north: 32 });
    expect(out.files.has('scene.mtl')).toBe(false);
    expect(s.snapshot()).toEqual(before);
    const cancel = new AbortController();
    cancel.abort();
    await expect(
      exportSceneGeometry(before, { ...options, signal: cancel.signal }),
    ).rejects.toThrow('CANCELLED');
  });
});

import { describe, it, expect, vi } from 'vitest';
import { Scene, Mesh, Vector3, MeshStandardMaterial } from 'three';
import type { TerrainPlacement } from '@hairuibo/shared-types';
import {
  mapPointToTerrain,
  terrainPointToMap,
} from '../../../tests/world-map-3d/coordinate-reference.mjs';
import { TerrainPlacementDisplayAdapter } from './terrain-placement-display-adapter';
import { TerrainDisplay } from './terrain-display';
const base: TerrainPlacement = {
  contractVersion: '1.0.0',
  origin: { x: 100, y: 200, elevation: 50 },
  scale: 1,
  rotationDegrees: 0,
};
const rebasing = { east: 96, north: 204, elevation: 52 };
const close = (actual: number | null, expected: number | null) =>
  expected === null ? expect(actual).toBeNull() : expect(actual).toBeCloseTo(expected, 9);
describe('terrain-only placement display adapter', () => {
  it('rebases billion-unit origins before display and repeats from serialized authoritative inputs without drift', () => {
    const config = {
      placement: {
        ...base,
        origin: { x: 1e9, y: -1e9, elevation: 12345.125 },
        scale: 0.25,
        rotationDegrees: 37.5,
      },
      displayOrigin: { east: 1e9 - 1, north: -1e9 + 2, elevation: 12340 },
    };
    const local = { x: 0.125, y: -2.25, z: 11.5 },
      a = new TerrainPlacementDisplayAdapter(config),
      expected = a.terrainToDisplay(local);
    for (let i = 0; i < 25; i++) {
      const next = new TerrainPlacementDisplayAdapter(JSON.parse(JSON.stringify(config)));
      expect(next.terrainToDisplay(local)).toEqual(expected);
      const back = next.displayToTerrain(expected);
      close(back.x, local.x);
      close(back.y, local.y);
      close(back.z, local.z);
    }
    expect(Math.hypot(expected.x, expected.y!, expected.z)).toBeLessThan(10);
  });
  for (const scale of [0.25, 1, 2])
    for (const rotationDegrees of [0, 90, -90, 37.5])
      it(`matches formal point math, scale ${scale} rotation ${rotationDegrees}`, () => {
        const placement = { ...base, scale, rotationDegrees };
        const adapter = new TerrainPlacementDisplayAdapter({ placement, displayOrigin: rebasing });
        for (const elevation of [-17, 0, 58, null]) {
          const map = { x: 110.1234567, y: 206.8765432, elevation };
          const terrain = mapPointToTerrain(map, placement);
          const display = adapter.terrainToDisplay(terrain);
          close(display.x, map.x - rebasing.east);
          close(display.z, rebasing.north - map.y);
          close(display.y, elevation === null ? null : elevation - rebasing.elevation);
          const recovered = adapter.displayToTerrain(display);
          close(recovered.x, terrain.x);
          close(recovered.y, terrain.y);
          close(recovered.z, terrain.z);
          const returned = terrainPointToMap(recovered, placement);
          close(returned.x, map.x);
          close(returned.y, map.y);
          close(returned.elevation, map.elevation);
          expect(adapter.mapToDisplay(map)).toEqual({
            x: map.x - rebasing.east,
            y: elevation === null ? null : elevation - rebasing.elevation,
            z: rebasing.north - map.y,
          });
          expect(adapter.displayToMap(adapter.mapToDisplay(map))).toEqual(map);
        }
      });
  it('identity and explicit rebasing, snapshots input and rejects invalid or unknown values', () => {
    const input = { placement: structuredClone(base), displayOrigin: { ...rebasing } };
    const adapter = new TerrainPlacementDisplayAdapter(input);
    (input.placement as { scale: number }).scale = 2;
    expect(adapter.transform.scale).toBe(1);
    const identity = new TerrainPlacementDisplayAdapter({
      placement: { ...base, origin: { x: 0, y: 0, elevation: 0 } },
      displayOrigin: { east: 0, north: 0, elevation: 0 },
    });
    expect(identity.terrainToDisplay({ x: 2, y: -3, z: 7 })).toEqual({ x: 2, y: -3, z: 7 });
    for (const scale of [0, -1, Infinity, 1e7])
      expect(
        () =>
          new TerrainPlacementDisplayAdapter({
            placement: { ...base, scale },
            displayOrigin: rebasing,
          }),
      ).toThrow(/PLACEMENT/);
    expect(
      () =>
        new TerrainPlacementDisplayAdapter({
          placement: base,
          displayOrigin: { ...rebasing, east: NaN },
        }),
    ).toThrow(/PLACEMENT/);
    expect(() => adapter.displayToTerrain({ x: Infinity, y: 0, z: 0 })).toThrow(/PLACEMENT/);
    expect(() =>
      adapter.mapToDisplay({ x: 0, y: 0, elevation: undefined as unknown as null }),
    ).toThrow(/PLACEMENT/);
  });
  it('places a parent, computes actual world vertex bounds, focuses without mutating local vertices, preserves model ownership and releases once', () => {
    const scene = new Scene(),
      foreign = new Mesh();
    scene.add(foreign);
    const foreignDispose = vi.spyOn(foreign.geometry, 'dispose');
    const display = new TerrainDisplay((root) => scene.add(root));
    const input = {
      width: 3,
      height: 2,
      spacingX: 2,
      spacingZ: 3,
      origin: [1, 2, -1] as const,
      unit: 'local-display-unit' as const,
      samples: new Float32Array([-2, 0, 3, 1, 4, -1]),
    };
    const original = input.samples.slice();
    const options = {
      placement: { ...base, scale: 2, rotationDegrees: 37.5 },
      displayOrigin: rebasing,
    };
    let previous: ReturnType<typeof display.snapshot> | undefined;
    for (let n = 0; n < 4; n++) {
      const status = display.set(input, options);
      expect(status.state).toBe('ready');
      if (previous) expect(status).toEqual(previous);
      previous = status;
      const parent = scene.children.find((child) => child !== foreign)!;
      expect(parent.type).toBe('Group');
      const mesh = parent.children[0] as Mesh;
      expect(mesh.position.toArray()).toEqual([0, 0, 0]);
      const positions = mesh.geometry.getAttribute('position');
      expect(positions.getY(0)).toBe(0);
      expect(positions.getY(2)).toBe(5);
      const points = Array.from({ length: positions.count }, (_, i) =>
        new Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld),
      );
      for (let axis = 0; axis < 3; axis++) {
        const coords = points.map((p) => p.toArray()[axis]!);
        expect(status.bounds!.min[axis]).toBeCloseTo(Math.min(...coords), 10);
        expect(status.bounds!.max[axis]).toBeCloseTo(Math.max(...coords), 10);
      }
    }
    expect(input.samples).toEqual(original);
    expect(scene.children.length).toBe(2);
    const parent = scene.children.find((child) => child !== foreign)!,
      mesh = parent.children[0] as Mesh;
    const geometry = vi.spyOn(mesh.geometry, 'dispose'),
      material = vi.spyOn(mesh.material as MeshStandardMaterial, 'dispose');
    expect(display.set(input, { ...options, placement: { ...base, scale: 0 } }).state).toBe(
      'failed',
    );
    expect(parent.parent).toBe(scene);
    expect(geometry).not.toHaveBeenCalled();
    display.unload();
    display.unload();
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    expect(parent.parent).toBeNull();
    expect(foreignDispose).not.toHaveBeenCalled();
    expect(scene.children).toEqual([foreign]);
    foreign.geometry.dispose();
  });
});

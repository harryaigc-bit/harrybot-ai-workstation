/** TEST_ONLY display units. Not Terrain, GIS, imported assets or a production map. */
import {
  BoxGeometry,
  DataTexture,
  GridHelper,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RGBAFormat,
  SphereGeometry,
} from 'three';
import type { DisplayScene } from '../scene-adapter';

export function createTestOnlyScene(): DisplayScene {
  const root = new Group();
  root.name = 'TEST_ONLY_DISPLAY_SCENE';
  const box = new BoxGeometry(2, 2, 2);
  const sphere = new SphereGeometry(1.3, 24, 16);
  const plane = new PlaneGeometry(24, 24);
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.name = 'TEST_ONLY_WHITE_PIXEL';
  texture.needsUpdate = true;
  const blue = new MeshStandardMaterial({ color: 0x389ce8, roughness: 0.55, map: texture });
  const orange = new MeshStandardMaterial({ color: 0xf3a344, roughness: 0.6 });
  const floor = new MeshStandardMaterial({ color: 0x25384d, roughness: 1 });
  const cube = new Mesh(box, blue);
  cube.position.set(-2, 1, 0);
  cube.name = 'TEST_ONLY_CUBE';
  const ball = new Mesh(sphere, orange);
  ball.position.set(2, 1.3, -2);
  ball.name = 'TEST_ONLY_SPHERE';
  const ground = new Mesh(plane, floor);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.name = 'TEST_ONLY_PLANE_NOT_TERRAIN';
  const grid = new GridHelper(24, 24, 0x6686a5, 0x40556c);
  grid.name = 'TEST_ONLY_GRID';
  root.add(ground, grid, cube, ball);
  return {
    root,
    resources: {
      geometries: [box, sphere, plane, grid.geometry],
      materials: [
        blue,
        orange,
        floor,
        ...(Array.isArray(grid.material) ? grid.material : [grid.material]),
      ],
      textures: [texture],
    },
  };
}

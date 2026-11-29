import { describe, it, expect } from 'vitest';
import { Ray, Vector3 } from 'three';
import { createFixture } from './fixtures';
import { TerrainEditController } from './edit-controller';
import { authoritativeRayHit } from './terrain-ray';
describe('authoritative vertex picking numerical stability', () => {
  it('hits an edited spike vertex from multiple oblique orbit positions', () => {
    const s = createFixture('flat'),
      edit = new TerrainEditController(s, () => {});
    edit.numeric({ east: 0, north: 0 }, 7);
    for (const origin of [
      new Vector3(54.4, 70.4, 70.4),
      new Vector3(54.4, 70.4, -70.4),
      new Vector3(-54.4, 70.4, 70.4),
      new Vector3(48, 64, 64),
    ]) {
      const ray = new Ray(origin, new Vector3(0, 7, 0).sub(origin).normalize()),
        hit = authoritativeRayHit(s.terrain, ray);
      expect(hit?.east).toBeCloseTo(0, 6);
      expect(hit?.north).toBeCloseTo(0, 6);
    }
  });
});

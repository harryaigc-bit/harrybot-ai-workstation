/**
 * @hairuibo/blocking-preview �?Viewport Transform Tests (M08-A24)
 */

import { describe, it, expect } from 'vitest';
import {
  computeBounds,
  computeBoundsFromDimensions,
  fitToViewport,
  worldToScreen,
  screenToWorld,
} from '../viewport';
import type { SpatialPosition, PreviewBounds } from '../types';

describe('computeBounds', () => {
  it('returns zero-origin bounds for empty array', () => {
    const bounds = computeBounds([]);
    expect(bounds.minX).toBe(0);
    expect(bounds.maxX).toBe(0);
    expect(bounds.minZ).toBe(0);
    expect(bounds.maxZ).toBe(0);
    expect(bounds.derived).toBe(true);
  });

  it('computes AABB from multiple points', () => {
    const points: SpatialPosition[] = [
      { x: 1, y: 0, z: 2 },
      { x: 5, y: 3, z: -1 },
      { x: -2, y: 1, z: 4 },
    ];
    const bounds = computeBounds(points);
    expect(bounds.minX).toBe(-2);
    expect(bounds.maxX).toBe(5);
    expect(bounds.minZ).toBe(-1);
    expect(bounds.maxZ).toBe(4);
    expect(bounds.derived).toBe(true);
  });

  it('handles single point', () => {
    const points: SpatialPosition[] = [{ x: 3, y: 0, z: 7 }];
    const bounds = computeBounds(points);
    expect(bounds.minX).toBe(3);
    expect(bounds.maxX).toBe(3);
    expect(bounds.minZ).toBe(7);
    expect(bounds.maxZ).toBe(7);
  });

  it('ignores undefined z (treats as 0)', () => {
    const points: SpatialPosition[] = [
      { x: 1, y: 0 },
      { x: 5, y: 0, z: 3 },
    ];
    const bounds = computeBounds(points);
    expect(bounds.minZ).toBe(0);
    expect(bounds.maxZ).toBe(3);
  });
});

describe('computeBoundsFromDimensions', () => {
  it('computes bounds from location dimensions', () => {
    const bounds = computeBoundsFromDimensions({ width: 10, height: 3, depth: 8 });
    expect(bounds.minX).toBe(0);
    expect(bounds.maxX).toBe(10);
    expect(bounds.minZ).toBe(0);
    expect(bounds.maxZ).toBe(8);
    expect(bounds.derived).toBe(false);
  });

  it('handles zero dimensions', () => {
    const bounds = computeBoundsFromDimensions({ width: 0, height: 0, depth: 0 });
    expect(bounds.minX).toBe(0);
    expect(bounds.maxX).toBe(0);
    expect(bounds.minZ).toBe(0);
    expect(bounds.maxZ).toBe(0);
    expect(bounds.derived).toBe(false);
  });
});

describe('fitToViewport', () => {
  it('computes transform to fit bounds in viewport', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 40 });

    // Available space: 720 x 520
    // scaleX = 720 / 10 = 72, scaleZ = 520 / 5 = 104
    // scale = min(72, 104) = 72
    expect(transform.scale).toBe(72);
    expect(transform.screenWidth).toBe(800);
    expect(transform.screenHeight).toBe(600);
  });

  it('centers content when aspect ratios differ', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 0 });

    // scale = min(80, 120) = 80
    // Content: 800 x 400, viewport: 800 x 600
    // offsetY = (600 - 400) / 2 = 100
    expect(transform.offsetX).toBe(0);
    expect(transform.offsetY).toBe(100);
  });

  it('uses default padding of 40 when not specified', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 40 });

    // Available: 720 x 520 (default padding=40)
    // scaleX = 72, scaleZ = 104, scale = 72
    expect(transform.scale).toBe(72);
  });

  it('falls back to DEFAULT_SCALE for zero-size bounds', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, derived: true };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 40 });

    expect(transform.scale).toBe(50); // DEFAULT_SCALE
    expect(transform.offsetX).toBe(400); // centered
    expect(transform.offsetY).toBe(300);
  });

  it('handles non-origin bounds correctly', () => {
    const bounds: PreviewBounds = { minX: -5, maxX: 5, minZ: -3, maxZ: 3, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 400, screenHeight: 400, padding: 0 });

    // scaleX = 400/10 = 40, scaleZ = 400/6 = 66.67, scale = 40
    expect(transform.scale).toBe(40);
  });
});

describe('worldToScreen', () => {
  it('projects world X to screen X and world Z to screen Y', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 0 });

    // scale = 80, offsetX = 0, offsetY = 100
    const screen = worldToScreen({ x: 5, y: 0, z: 2.5 }, transform, bounds);
    expect(screen.x).toBeCloseTo(5 * 80 + 0); // 400
    expect(screen.y).toBeCloseTo(2.5 * 80 + 100); // 300
  });

  it('handles origin point', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 0 });

    const screen = worldToScreen({ x: 0, y: 0, z: 0 }, transform, bounds);
    expect(screen.x).toBeCloseTo(0);
    expect(screen.y).toBeCloseTo(100); // offsetY
  });

  it('treats undefined z as 0', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 0 });

    const screen = worldToScreen({ x: 5, y: 0 }, transform, bounds);
    expect(screen.y).toBeCloseTo(0 * 80 + 100); // 100
  });
});

describe('screenToWorld', () => {
  it('is the inverse of worldToScreen', () => {
    const bounds: PreviewBounds = { minX: -3, maxX: 7, minZ: -2, maxZ: 8, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 600, screenHeight: 400, padding: 20 });

    const worldPos: SpatialPosition = { x: 2, y: 5, z: 3 };
    const screen = worldToScreen(worldPos, transform, bounds);
    const backWorld = screenToWorld(screen, transform, bounds);

    expect(backWorld.x).toBeCloseTo(worldPos.x);
    const z = backWorld.z as number;
    expect(z).toBeCloseTo(worldPos.z!);
    expect(backWorld.y).toBe(0); // Y is always 0 in inverse (height is ignored)
  });

  it('returns y=0 always (height is lost in top-down projection)', () => {
    const bounds: PreviewBounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 5, derived: false };
    const transform = fitToViewport(bounds, { screenWidth: 800, screenHeight: 600, padding: 0 });

    const screen = worldToScreen({ x: 5, y: 100, z: 2.5 }, transform, bounds);
    const backWorld = screenToWorld(screen, transform, bounds);

    expect(backWorld.y).toBe(0);
  });
});

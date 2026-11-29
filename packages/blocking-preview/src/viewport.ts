/**
 * @hairuibo/blocking-preview — Viewport Transform (M08-A24)
 *
 * Pure functions for world-to-screen coordinate projection.
 * Top-down projection: X-Z ground plane → screen (Y is up, ignored for 2D).
 *
 * Coordinate Contract (A22):
 * - World: (x, y, z) where Y is up, X-Z is ground plane
 * - Screen: (px, py) where X→screen-x, Z→screen-y
 * - Unit: world=meters, screen=pixels
 */

import type { SpatialPosition } from '@hairuibo/shared-types';
import type { PreviewBounds, ViewportOptions, ViewportTransform, ScreenPoint } from './types';

/** Default fallback scale when bounds are degenerate or zero-size */
const DEFAULT_SCALE = 50; // pixels per meter

/** Default viewport options */
const DEFAULT_VIEWPORT: ViewportOptions = {
  screenWidth: 800,
  screenHeight: 600,
  padding: 40,
};

/**
 * Merge user-provided viewport options with defaults.
 */
export function resolveViewportOptions(options?: ViewportOptions): ViewportOptions {
  return {
    screenWidth: options?.screenWidth ?? DEFAULT_VIEWPORT.screenWidth,
    screenHeight: options?.screenHeight ?? DEFAULT_VIEWPORT.screenHeight,
    padding: options?.padding ?? DEFAULT_VIEWPORT.padding,
    minScale: options?.minScale,
    maxScale: options?.maxScale,
  };
}

/**
 * Compute world-space AABB (axis-aligned bounding box) from spatial positions.
 * Top-down: uses X and Z coordinates; Y (height) is ignored.
 *
 * Returns zero-origin bounds for empty input.
 * For a single point, min=max=that point.
 */
export function computeBounds(points: readonly SpatialPosition[]): PreviewBounds {
  if (points.length === 0) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0, derived: true };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z ?? 0)) {
      continue;
    }
    const z = p.z ?? 0;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  // All points were non-finite
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0, derived: true };
  }

  return { minX, maxX, minZ, maxZ, derived: true };
}

/**
 * Compute bounds from LocationDimensions.
 * LocationDimensions: { width, height, depth }
 * In top-down: width→X range, depth→Z range, origin at (0,0).
 */
export function computeBoundsFromDimensions(dims: {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}): PreviewBounds {
  const w = Number.isFinite(dims.width) && dims.width >= 0 ? dims.width : 0;
  const d = Number.isFinite(dims.depth) && dims.depth >= 0 ? dims.depth : 0;
  return {
    minX: 0,
    maxX: w,
    minZ: 0,
    maxZ: d,
    derived: false,
  };
}

/**
 * Create a ViewportTransform that maps world coordinates to screen coordinates.
 *
 * Strategy: fit world content into the viewport with padding, maintaining aspect ratio.
 * Uses min(scaleX, scaleZ) to ensure content fits both dimensions.
 * Centers content in the viewport.
 *
 * Degenerate/zero-size bounds: falls back to DEFAULT_SCALE.
 */
export function fitToViewport(bounds: PreviewBounds, options?: ViewportOptions): ViewportTransform {
  const opts = resolveViewportOptions(options);
  const padX = opts.padding;
  const padY = opts.padding;

  const availW = opts.screenWidth - 2 * padX;
  const availH = opts.screenHeight - 2 * padY;

  // Guard against non-positive available area
  const effectiveW = availW > 0 ? availW : opts.screenWidth;
  const effectiveH = availH > 0 ? availH : opts.screenHeight;

  const worldW = bounds.maxX - bounds.minX;
  const worldH = bounds.maxZ - bounds.minZ;

  let scale: number;

  if (worldW <= 0 || worldH <= 0 || !Number.isFinite(worldW) || !Number.isFinite(worldH)) {
    // Degenerate or zero-size bounds: use default scale
    scale = DEFAULT_SCALE;
  } else {
    const scaleX = effectiveW / worldW;
    const scaleZ = effectiveH / worldH;
    scale = Math.min(scaleX, scaleZ);
  }

  // Clamp scale to [minScale, maxScale] if specified
  if (opts.minScale !== undefined && Number.isFinite(opts.minScale) && scale < opts.minScale) {
    scale = opts.minScale;
  }
  if (opts.maxScale !== undefined && Number.isFinite(opts.maxScale) && scale > opts.maxScale) {
    scale = opts.maxScale;
  }

  // Center the content
  const contentW = worldW > 0 ? worldW * scale : 0;
  const contentH = worldH > 0 ? worldH * scale : 0;

  const offsetX = padX + (effectiveW - contentW) / 2;
  const offsetY = padY + (effectiveH - contentH) / 2;

  return {
    worldWidth: worldW > 0 ? worldW : 0,
    worldHeight: worldH > 0 ? worldH : 0,
    screenWidth: opts.screenWidth,
    screenHeight: opts.screenHeight,
    offsetX,
    offsetY,
    scale,
  };
}

/**
 * Project a world position to screen coordinates.
 * Top-down: X→screen-x, Z→screen-y, Y (height) ignored.
 *
 * Formula:
 *   screenX = (worldX - bounds.minX) * scale + offsetX
 *   screenY = (worldZ - bounds.minZ) * scale + offsetY
 */
export function worldToScreen(
  pos: SpatialPosition,
  transform: ViewportTransform,
  bounds: PreviewBounds,
): ScreenPoint {
  const x = (pos.x - bounds.minX) * transform.scale + transform.offsetX;
  const z = pos.z ?? 0;
  const y = (z - bounds.minZ) * transform.scale + transform.offsetY;
  return { x, y };
}

/**
 * Inverse projection: screen coordinates back to world position.
 * Y (height) is always 0 since top-down projection discards it.
 *
 * Formula:
 *   worldX = (screenX - offsetX) / scale + minX
 *   worldZ = (screenY - offsetY) / scale + minZ
 *   worldY = 0
 */
export function screenToWorld(
  screen: ScreenPoint,
  transform: ViewportTransform,
  bounds: PreviewBounds,
): SpatialPosition {
  const safeScale = transform.scale !== 0 ? transform.scale : DEFAULT_SCALE;
  const x = (screen.x - transform.offsetX) / safeScale + bounds.minX;
  const z = (screen.y - transform.offsetY) / safeScale + bounds.minZ;
  return { x, y: 0, z };
}

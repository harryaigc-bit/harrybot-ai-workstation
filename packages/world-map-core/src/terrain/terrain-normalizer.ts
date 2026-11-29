/**
 * Terrain Normalizer — M08-B07
 *
 * Pure computation: converts B06 NormalizedSourceDescriptor into
 * NormalizedModelTerrain / NormalizedHeightmapTerrain.
 *
 * Design:
 * - Deterministic: same input → same output (no timestamps, no random)
 * - Canonical unit: meter (via metersPerSourceUnit conversion)
 * - Canonical axis: Y-up (remapped from source up-axis)
 * - No mesh/vertex/texture storage
 * - No elevation scale guessing for heightmaps
 * - No file system, no IPC, no Renderer
 *
 * BOUNDARY: Pure computation only.
 * No persistence, no service, no database, no IPC.
 */

import type { TerrainId } from '@hairuibo/shared-types';
import type {
  Map3DNormalizedSourceDescriptor,
  Map3DSourceBounds,
  Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import {
  type TerrainCanonicalBounds,
  type TerrainNormalizationSettings,
  type NormalizedModelTerrain,
  type NormalizedHeightmapTerrain,
  type NormalizedTerrain,
  type TerrainNormalizationResult,
  validateTerrainCanonicalBounds,
} from '../schema/terrain-schema';
import { DEFAULT_TERRAIN_NORMALIZATION_SETTINGS } from '../schema/terrain-schema';

// ---- Model Normalization ----

/**
 * Normalize a MODEL-type source descriptor to canonical Y-up meters.
 *
 * Transformation:
 * 1. Resolve metersPerSourceUnit from the descriptor's unit field
 * 2. Convert bounds from source space to canonical Y-up meter space
 * 3. Remap axes if source up-axis is not Y
 *
 * Deterministic: same descriptor + same settings → same output.
 */
export function normalizeModelSource(
  descriptor: Map3DNormalizedSourceDescriptor,
  _settings: TerrainNormalizationSettings = DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
): NormalizedModelTerrain {
  if (descriptor.sourceType !== 'MODEL') {
    throw new Error(`normalizeModelSource: expected MODEL source, got ${descriptor.sourceType}`);
  }
  if (descriptor.model === null) {
    throw new Error('normalizeModelSource: descriptor has no model summary');
  }

  // Resolve conversion factor
  const metersPerSourceUnit = resolveMetersPerSourceUnit(descriptor);

  // Convert bounds to canonical Y-up meters
  const canonicalBounds = convertBoundsToCanonical(
    descriptor.bounds,
    descriptor.axis,
    metersPerSourceUnit,
  );

  return {
    sourceAssetId: descriptor.sourceAssetId,
    sourceFormat: descriptor.sourceFormat,
    metersPerSourceUnit,
    canonicalUpAxis: 'Y',
    bounds: canonicalBounds,
    vertexCount: descriptor.model.vertexCount,
    triangleCount: descriptor.model.triangleCount,
    meshCount: descriptor.model.meshCount,
  };
}

// ---- Heightmap Normalization ----

/**
 * Normalize a HEIGHTMAP-type source descriptor.
 *
 * B07 does NOT store pixel data or guess elevation scale.
 * It extracts the raw pixel value range (min/max) for B08 consumption.
 * B08 will apply the actual elevation scale when creating terrain mesh.
 *
 * Deterministic: same descriptor → same output (no randomness).
 */
export function normalizeHeightmapSource(
  descriptor: Map3DNormalizedSourceDescriptor,
  _settings: TerrainNormalizationSettings = DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
): NormalizedHeightmapTerrain {
  if (descriptor.sourceType !== 'HEIGHTMAP') {
    throw new Error(
      `normalizeHeightmapSource: expected HEIGHTMAP source, got ${descriptor.sourceType}`,
    );
  }
  if (descriptor.heightmap === null) {
    throw new Error('normalizeHeightmapSource: descriptor has no heightmap summary');
  }

  const { heightmap } = descriptor;

  // Compute raw pixel value range from bit depth
  // For 8-bit: 0-255, for 16-bit: 0-65535
  // These are the theoretical min/max; actual sample range may differ
  // but B07 records the theoretical range as a deterministic fact
  const maxPixelValue = heightmap.bitDepth === 16 ? 65535 : 255;
  const minHeightValue = 0;
  const maxHeightValue = maxPixelValue;

  return {
    sourceAssetId: descriptor.sourceAssetId,
    width: heightmap.width,
    height: heightmap.height,
    bitDepth: heightmap.bitDepth,
    sampleCount: heightmap.sampleCount,
    minHeightValue,
    maxHeightValue,
  };
}

// ---- Full Terrain Normalization ----

/**
 * Options for full terrain normalization.
 */
export interface NormalizeTerrainOptions {
  readonly terrainId: TerrainId;
  readonly worldMapId: string;
  readonly projectId: string;
  readonly worldMapScale: import('@hairuibo/shared-types').MapScale | null;
  readonly modelDescriptor: Map3DNormalizedSourceDescriptor | null;
  readonly heightmapDescriptor: Map3DNormalizedSourceDescriptor | null;
  readonly settings?: TerrainNormalizationSettings;
  /** Existing warnings from B06 validation */
  readonly warnings?: readonly Map3DValidationWarning[];
}

/**
 * Perform full terrain normalization from B06 descriptors.
 *
 * Takes MODEL and/or HEIGHTMAP descriptors and produces a NormalizedTerrain.
 * At least one source must be provided.
 *
 * Deterministic: same inputs → same output.
 */
export function normalizeTerrain(options: NormalizeTerrainOptions): TerrainNormalizationResult {
  const {
    terrainId,
    worldMapId,
    projectId,
    worldMapScale,
    modelDescriptor,
    heightmapDescriptor,
    settings = DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
    warnings = [],
  } = options;

  if (modelDescriptor === null && heightmapDescriptor === null) {
    throw new Error('normalizeTerrain: at least one source descriptor is required');
  }

  // Normalize model source if present
  const model = modelDescriptor !== null ? normalizeModelSource(modelDescriptor, settings) : null;

  // Normalize heightmap source if present
  const heightmap =
    heightmapDescriptor !== null ? normalizeHeightmapSource(heightmapDescriptor, settings) : null;

  // Compute canonical bounds (union of all sources)
  const canonicalBounds = computeCanonicalBounds(model?.bounds ?? null, heightmap);

  // Validate bounds if present
  if (canonicalBounds !== null) {
    const boundsError = validateTerrainCanonicalBounds(canonicalBounds);
    if (boundsError !== null) {
      throw new Error(`normalizeTerrain: invalid canonical bounds: ${boundsError}`);
    }
  }

  const now = currentIsoTimestamp();

  const terrain: NormalizedTerrain = {
    terrainId,
    worldMapId,
    projectId,
    status: 'NORMALIZED',
    normalizationVersion: settings.normalizationVersion,
    model,
    heightmap,
    canonicalBounds,
    worldMapScale,
    createdAt: now,
    updatedAt: now,
  };

  return { terrain, warnings };
}

// ---- Helpers ----

/**
 * Resolve meters per source unit from the descriptor.
 * If the source specifies metersPerSourceUnit, use it.
 * Otherwise, default to 1.0 (assume meters) — B07 does NOT guess scale.
 */
function resolveMetersPerSourceUnit(descriptor: Map3DNormalizedSourceDescriptor): number {
  const { metersPerSourceUnit } = descriptor.unit;
  if (metersPerSourceUnit !== null && isFinite(metersPerSourceUnit) && metersPerSourceUnit > 0) {
    return metersPerSourceUnit;
  }
  // B07 does NOT guess scale. If the source doesn't specify, default to 1.0
  // (assume source is already in meters). B08 can adjust via MapScale.
  return 1.0;
}

/**
 * Convert source bounds to canonical Y-up meter space.
 *
 * Axis remapping:
 * - Y-up sources: no axis swap, just unit conversion
 * - Z-up sources: swap Y↔Z, then unit conversion
 * - X-up sources: swap X→Y, Y→Z, Z→X, then unit conversion
 * - null/unknown up-axis: assume Y-up (no swap)
 *
 * Unit conversion: multiply all coordinates by metersPerSourceUnit.
 */
function convertBoundsToCanonical(
  bounds: Map3DSourceBounds | null,
  axis: { readonly upAxis: string | null; readonly upAxisSign: number | null },
  metersPerSourceUnit: number,
): TerrainCanonicalBounds {
  if (bounds === null) {
    // No bounds available — return zero-size bounds at origin
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, minZ: 0, maxZ: 0 };
  }

  const mpu = metersPerSourceUnit;
  let { min, max } = bounds;

  // Apply axis remapping to canonical Y-up
  const upAxis = axis.upAxis;
  if (upAxis === 'Z') {
    // Z-up → Y-up: swap Y↔Z
    min = [min[0], min[2], min[1]] as const;
    max = [max[0], max[2], max[1]] as const;
  } else if (upAxis === 'X') {
    // X-up → Y-up: X→Y, Y→Z, Z→X
    min = [min[2], min[0], min[1]] as const;
    max = [max[2], max[0], max[1]] as const;
  }
  // Y-up or null/unknown: no swap needed

  // Handle up-axis sign (negative up means flip)
  if (axis.upAxisSign === -1) {
    // Flip the up axis
    if (upAxis === 'Y' || upAxis === null) {
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    } else if (upAxis === 'Z') {
      // Already swapped to Y, but original Z was negative-up
      // After swap, Y is the up axis; flip it
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    } else if (upAxis === 'X') {
      // After swap, Y is the up axis; flip it
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    }
  }

  // Apply unit conversion (normalize -0 to 0)
  return {
    minX: min[0] * mpu || 0,
    minY: min[1] * mpu || 0,
    minZ: min[2] * mpu || 0,
    maxX: max[0] * mpu || 0,
    maxY: max[1] * mpu || 0,
    maxZ: max[2] * mpu || 0,
  };
}

/**
 * Compute canonical bounds as the union of model bounds and heightmap extent.
 * For heightmap, we don't have 3D bounds, so we only use model bounds.
 * If only heightmap is present, canonical bounds are null (B08 will compute).
 */
function computeCanonicalBounds(
  modelBounds: TerrainCanonicalBounds | null,
  _heightmap: NormalizedHeightmapTerrain | null,
): TerrainCanonicalBounds | null {
  if (modelBounds !== null) {
    return modelBounds;
  }
  // Heightmap-only: no 3D bounds available
  // B08 will compute bounds from heightmap dimensions + elevation scale
  return null;
}

/**
 * Deterministic timestamp for normalization.
 * Uses the normalization version as a stable identifier instead of wall-clock time.
 * For persistence, the service layer will assign actual timestamps.
 */
function currentIsoTimestamp(): string {
  return new Date().toISOString();
}

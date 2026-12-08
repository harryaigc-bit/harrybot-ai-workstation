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
  const metersPerSourceUnit = resolveMetersPerSourceUnit(descriptor);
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
export interface NormalizeTerrainOptions {
  readonly terrainId: TerrainId;
  readonly worldMapId: string;
  readonly projectId: string;
  readonly worldMapScale: import('@hairuibo/shared-types').MapScale | null;
  readonly modelDescriptor: Map3DNormalizedSourceDescriptor | null;
  readonly heightmapDescriptor: Map3DNormalizedSourceDescriptor | null;
  readonly settings?: TerrainNormalizationSettings;
  readonly warnings?: readonly Map3DValidationWarning[];
}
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
  const model = modelDescriptor !== null ? normalizeModelSource(modelDescriptor, settings) : null;
  const heightmap =
    heightmapDescriptor !== null ? normalizeHeightmapSource(heightmapDescriptor, settings) : null;
  const canonicalBounds = computeCanonicalBounds(model?.bounds ?? null, heightmap);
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
function resolveMetersPerSourceUnit(descriptor: Map3DNormalizedSourceDescriptor): number {
  const { metersPerSourceUnit } = descriptor.unit;
  if (metersPerSourceUnit !== null && isFinite(metersPerSourceUnit) && metersPerSourceUnit > 0) {
    return metersPerSourceUnit;
  }
  return 1.0;
}
function convertBoundsToCanonical(
  bounds: Map3DSourceBounds | null,
  axis: { readonly upAxis: string | null; readonly upAxisSign: number | null },
  metersPerSourceUnit: number,
): TerrainCanonicalBounds {
  if (bounds === null) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, minZ: 0, maxZ: 0 };
  }
  const mpu = metersPerSourceUnit;
  let { min, max } = bounds;
  const upAxis = axis.upAxis;
  if (upAxis === 'Z') {
    min = [min[0], min[2], min[1]] as const;
    max = [max[0], max[2], max[1]] as const;
  } else if (upAxis === 'X') {
    min = [min[2], min[0], min[1]] as const;
    max = [max[2], max[0], max[1]] as const;
  }
  if (axis.upAxisSign === -1) {
    if (upAxis === 'Y' || upAxis === null) {
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    } else if (upAxis === 'Z') {
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    } else if (upAxis === 'X') {
      const newMinY = -max[1];
      const newMaxY = -min[1];
      min = [min[0], newMinY, min[2]] as const;
      max = [max[0], newMaxY, max[2]] as const;
    }
  }
  return {
    minX: min[0] * mpu || 0,
    minY: min[1] * mpu || 0,
    minZ: min[2] * mpu || 0,
    maxX: max[0] * mpu || 0,
    maxY: max[1] * mpu || 0,
    maxZ: max[2] * mpu || 0,
  };
}
function computeCanonicalBounds(
  modelBounds: TerrainCanonicalBounds | null,
  _heightmap: NormalizedHeightmapTerrain | null,
): TerrainCanonicalBounds | null {
  if (modelBounds !== null) {
    return modelBounds;
  }
  return null;
}
function currentIsoTimestamp(): string {
  return new Date().toISOString();
}

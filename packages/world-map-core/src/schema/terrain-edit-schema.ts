/**
 * Terrain Edit Schema — M08-B08 Terrain Editing
 *
 * Pure schema/contract definitions for Terrain Edit Region, Edit Operations,
 * and Region Semantics. B08 builds on B07 Normalized Terrain (immutable base)
 * by adding declarative edit operations and semantic layers.
 *
 * Design Principles:
 * - B07 base terrain (model_json, heightmap_json, canonical_bounds_json) is IMMUTABLE
 * - Edit operations are declarative intent, NOT physical mesh mutation
 * - For model terrain (GLB/GLTF): operations describe desired changes, not vertex edits
 * - For heightmap terrain: ElevationMapping required before meter-based operations
 * - sort_order determines deterministic application order
 * - No Undo/Redo history (B13), no event sourcing
 * - No renderer, no 3D, no UI, no GIS
 *
 * BOUNDARY: Schema/Contract ONLY.
 * No repository, no service, no IPC, no Renderer, no file system.
 * No terrain mesh generation, no LOD/chunking, no pathfinding.
 */

import type {
  TerrainId,
  TerrainEditRegionType,
  TerrainSemanticType,
  WaterType,
  VegetationCategory,
  InfrastructureType,
  TerrainEditOperationType,
  ElevationMapping,
  TerrainEditRegionExtent,
  TerrainEditRegion,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput,
  TerrainEditOperation,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput,
  TerrainRegionSemantics,
  CreateTerrainRegionSemanticsInput,
  UpdateTerrainRegionSemanticsInput,
  ElevationOffsetParameters,
  SetElevationParameters,
  FlattenParameters,
  SlopeParameters,
} from '@hairuibo/shared-types';

// Re-export for convenience
export type {
  TerrainEditRegionType,
  TerrainSemanticType,
  WaterType,
  VegetationCategory,
  InfrastructureType,
  TerrainEditOperationType,
  ElevationMapping,
  TerrainEditRegionExtent,
  TerrainEditRegion,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput,
  TerrainEditOperation,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput,
  TerrainRegionSemantics,
  CreateTerrainRegionSemanticsInput,
  UpdateTerrainRegionSemanticsInput,
  ElevationOffsetParameters,
  SetElevationParameters,
  FlattenParameters,
  SlopeParameters,
};

// ---- Built-in type constants (re-export from shared-types) ----

import {
  TERRAIN_EDIT_REGION_TYPES,
  TERRAIN_SEMANTIC_TYPES,
  WATER_TYPES,
  VEGETATION_CATEGORIES,
  INFRASTRUCTURE_TYPES,
  TERRAIN_EDIT_OPERATION_TYPES,
} from '@hairuibo/shared-types';

export {
  TERRAIN_EDIT_REGION_TYPES,
  TERRAIN_SEMANTIC_TYPES,
  WATER_TYPES,
  VEGETATION_CATEGORIES,
  INFRASTRUCTURE_TYPES,
  TERRAIN_EDIT_OPERATION_TYPES,
};

/** Check if a value is a built-in terrain edit region type */
export function isBuiltInTerrainEditRegionType(value: string): value is TerrainEditRegionType {
  return (TERRAIN_EDIT_REGION_TYPES as readonly string[]).includes(value);
}

/** Check if a value is a built-in terrain semantic type */
export function isBuiltInTerrainSemanticType(value: string): value is TerrainSemanticType {
  return (TERRAIN_SEMANTIC_TYPES as readonly string[]).includes(value);
}

/** Check if a value is a built-in water type */
export function isBuiltInWaterType(value: string): value is WaterType {
  return (WATER_TYPES as readonly string[]).includes(value);
}

/** Check if a value is a built-in vegetation category */
export function isBuiltInVegetationCategory(value: string): value is VegetationCategory {
  return (VEGETATION_CATEGORIES as readonly string[]).includes(value);
}

/** Check if a value is a built-in infrastructure type */
export function isBuiltInInfrastructureType(value: string): value is InfrastructureType {
  return (INFRASTRUCTURE_TYPES as readonly string[]).includes(value);
}

/** Check if a value is a built-in terrain edit operation type */
export function isBuiltInTerrainEditOperationType(
  value: string,
): value is TerrainEditOperationType {
  return (TERRAIN_EDIT_OPERATION_TYPES as readonly string[]).includes(value);
}

// ---- Defaults ----

/** Default values for CreateTerrainEditRegionInput */
export const DEFAULT_CREATE_TERRAIN_EDIT_REGION: Readonly<Required<CreateTerrainEditRegionInput>> =
  {
    projectId: '',
    terrainId: '',
    name: '',
    type: 'ZONE',
    extent: null,
    description: null,
    metadata: null,
    sortOrder: 0,
  };

/** Default values for CreateTerrainEditOperationInput */
export const DEFAULT_CREATE_TERRAIN_EDIT_OPERATION: Readonly<
  Required<CreateTerrainEditOperationInput>
> = {
  projectId: '',
  terrainId: '',
  regionId: null,
  operationType: 'ELEVATION_OFFSET',
  parametersJson: '{}',
  sortOrder: 0,
  enabled: true,
};

/** Default values for CreateTerrainRegionSemanticsInput */
export const DEFAULT_CREATE_TERRAIN_REGION_SEMANTICS: Readonly<
  Required<CreateTerrainRegionSemanticsInput>
> = {
  projectId: '',
  terrainId: '',
  regionId: '',
  waterType: null,
  waterSurfaceElevationMeters: null,
  waterMetadata: null,
  vegetationCategory: null,
  vegetationDensity: null,
  vegetationMetadata: null,
  infrastructureType: null,
  infrastructureMetadata: null,
  passability: null,
  semanticType: null,
};

// ---- Editable Terrain State ----

/**
 * EditableTerrainState — the complete editable view of a terrain.
 *
 * Composed of:
 * - B07 base terrain (immutable)
 * - B08 elevation mapping (optional, required for meter-based ops on heightmap)
 * - B08 edit regions
 * - B08 edit operations (ordered, enabled)
 * - B08 region semantics
 *
 * This is a READ MODEL — no mesh generation, no derived data.
 * B09+ can consume this for Place/Landmark/Route features.
 */
export interface EditableTerrainState {
  /** B07 base terrain ID */
  readonly terrainId: TerrainId;
  readonly projectId: string;
  readonly worldMapId: string;
  /** B07 normalization status */
  readonly normalizationStatus: string;
  /** B08 elevation mapping (null = not configured, meter-based ops rejected) */
  readonly elevationMapping: ElevationMapping | null;
  /** B08 edit regions */
  readonly regions: readonly TerrainEditRegion[];
  /** B08 edit operations (ordered by sortOrder, filtered by enabled) */
  readonly editOperations: readonly TerrainEditOperation[];
  /** B08 region semantics (keyed by regionId) */
  readonly regionSemantics: readonly TerrainRegionSemantics[];
}

// ---- Operation Parameter Validation ----

/**
 * Validate ElevationOffsetParameters.
 * deltaMeters must be a finite number (can be negative for subtraction).
 */
export function validateElevationOffsetParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null)
    return 'ElevationOffsetParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['deltaMeters'] !== 'number' || !isFinite(p['deltaMeters'])) {
    return 'deltaMeters must be a finite number';
  }
  return null;
}

/**
 * Validate SetElevationParameters.
 * elevationMeters must be a finite number.
 */
export function validateSetElevationParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null)
    return 'SetElevationParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['elevationMeters'] !== 'number' || !isFinite(p['elevationMeters'])) {
    return 'elevationMeters must be a finite number';
  }
  return null;
}

/**
 * Validate FlattenParameters.
 * targetElevationMeters must be finite.
 * falloffMeters if provided must be >= 0.
 */
export function validateFlattenParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return 'FlattenParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['targetElevationMeters'] !== 'number' || !isFinite(p['targetElevationMeters'])) {
    return 'targetElevationMeters must be a finite number';
  }
  if (p['falloffMeters'] !== undefined && p['falloffMeters'] !== null) {
    if (
      typeof p['falloffMeters'] !== 'number' ||
      !isFinite(p['falloffMeters']) ||
      p['falloffMeters'] < 0
    ) {
      return 'falloffMeters must be a non-negative finite number';
    }
  }
  return null;
}

/**
 * Validate SlopeParameters.
 * startElevationMeters and endElevationMeters must be finite.
 * directionDegrees must be 0-359.999.
 */
export function validateSlopeParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return 'SlopeParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['startElevationMeters'] !== 'number' || !isFinite(p['startElevationMeters'])) {
    return 'startElevationMeters must be a finite number';
  }
  if (typeof p['endElevationMeters'] !== 'number' || !isFinite(p['endElevationMeters'])) {
    return 'endElevationMeters must be a finite number';
  }
  if (
    typeof p['directionDegrees'] !== 'number' ||
    !isFinite(p['directionDegrees']) ||
    p['directionDegrees'] < 0 ||
    p['directionDegrees'] >= 360
  ) {
    return 'directionDegrees must be a finite number in [0, 360)';
  }
  return null;
}

/**
 * Validate operation parameters by type.
 * Returns null if valid, or an error message if invalid.
 */
export function validateOperationParameters(
  operationType: TerrainEditOperationType,
  parametersJson: string,
): string | null {
  let params: unknown;
  try {
    params = JSON.parse(parametersJson);
  } catch {
    return 'parametersJson must be valid JSON';
  }

  switch (operationType) {
    case 'ELEVATION_OFFSET':
      return validateElevationOffsetParameters(params);
    case 'SET_ELEVATION':
      return validateSetElevationParameters(params);
    case 'FLATTEN':
      return validateFlattenParameters(params);
    case 'SLOPE':
      return validateSlopeParameters(params);
    default:
      return `Unknown operation type: ${operationType}`;
  }
}

/**
 * Check if an operation type requires elevation mapping.
 * SET_ELEVATION, FLATTEN, and SLOPE require meter semantics.
 * ELEVATION_OFFSET can work without mapping (relative offset).
 */
export function operationRequiresElevationMapping(
  operationType: TerrainEditOperationType,
): boolean {
  return (
    operationType === 'SET_ELEVATION' || operationType === 'FLATTEN' || operationType === 'SLOPE'
  );
}

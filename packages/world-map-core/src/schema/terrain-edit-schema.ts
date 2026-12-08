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
export function isBuiltInTerrainEditRegionType(value: string): value is TerrainEditRegionType {
  return (TERRAIN_EDIT_REGION_TYPES as readonly string[]).includes(value);
}
export function isBuiltInTerrainSemanticType(value: string): value is TerrainSemanticType {
  return (TERRAIN_SEMANTIC_TYPES as readonly string[]).includes(value);
}
export function isBuiltInWaterType(value: string): value is WaterType {
  return (WATER_TYPES as readonly string[]).includes(value);
}
export function isBuiltInVegetationCategory(value: string): value is VegetationCategory {
  return (VEGETATION_CATEGORIES as readonly string[]).includes(value);
}
export function isBuiltInInfrastructureType(value: string): value is InfrastructureType {
  return (INFRASTRUCTURE_TYPES as readonly string[]).includes(value);
}
export function isBuiltInTerrainEditOperationType(
  value: string,
): value is TerrainEditOperationType {
  return (TERRAIN_EDIT_OPERATION_TYPES as readonly string[]).includes(value);
}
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
export interface EditableTerrainState {
  readonly terrainId: TerrainId;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly normalizationStatus: string;
  readonly elevationMapping: ElevationMapping | null;
  readonly regions: readonly TerrainEditRegion[];
  readonly editOperations: readonly TerrainEditOperation[];
  readonly regionSemantics: readonly TerrainRegionSemantics[];
}
export function validateElevationOffsetParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null)
    return 'ElevationOffsetParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['deltaMeters'] !== 'number' || !isFinite(p['deltaMeters'])) {
    return 'deltaMeters must be a finite number';
  }
  return null;
}
export function validateSetElevationParameters(params: unknown): string | null {
  if (typeof params !== 'object' || params === null)
    return 'SetElevationParameters must be an object';
  const p = params as Record<string, unknown>;
  if (typeof p['elevationMeters'] !== 'number' || !isFinite(p['elevationMeters'])) {
    return 'elevationMeters must be a finite number';
  }
  return null;
}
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
export function operationRequiresElevationMapping(
  operationType: TerrainEditOperationType,
): boolean {
  return (
    operationType === 'SET_ELEVATION' || operationType === 'FLATTEN' || operationType === 'SLOPE'
  );
}

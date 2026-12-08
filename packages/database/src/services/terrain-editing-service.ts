import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { ElevationMapping } from '@hairuibo/shared-types';
import {
  validateElevationMapping,
  validateCreateTerrainEditRegionInput,
  validateCreateTerrainEditOperationInput,
  validateCreateTerrainRegionSemanticsInput,
} from '@hairuibo/shared-types';
import {
  validateOperationParameters,
  operationRequiresElevationMapping,
  type EditableTerrainState,
} from '@hairuibo/world-map-core';
import { TerrainRepository, type TerrainRow } from '../repositories/terrain-repository';
import {
  TerrainEditRegionRepository,
  type TerrainEditRegionRow,
  type CreateTerrainEditRegionInput,
  type UpdateTerrainEditRegionInput,
} from '../repositories/terrain-edit-region-repository';
import {
  TerrainEditOperationRepository,
  type TerrainEditOperationRow,
  type CreateTerrainEditOperationInput,
  type UpdateTerrainEditOperationInput,
} from '../repositories/terrain-edit-operation-repository';
import {
  TerrainRegionSemanticsRepository,
  type TerrainRegionSemanticsRow,
  type CreateTerrainRegionSemanticsInput,
  type UpdateTerrainRegionSemanticsInput,
} from '../repositories/terrain-region-semantics-repository';
export class TerrainEditingService {
  private readonly db: Database.Database;
  private readonly terrainRepo: TerrainRepository;
  private readonly regionRepo: TerrainEditRegionRepository;
  private readonly operationRepo: TerrainEditOperationRepository;
  private readonly semanticsRepo: TerrainRegionSemanticsRepository;
  constructor(db: Database.Database) {
    this.db = db;
    this.terrainRepo = new TerrainRepository(db);
    this.regionRepo = new TerrainEditRegionRepository(db);
    this.operationRepo = new TerrainEditOperationRepository(db);
    this.semanticsRepo = new TerrainRegionSemanticsRepository(db);
  }
  private requireNormalizedTerrain(terrainId: string, projectId: string): TerrainRow {
    const terrain = this.terrainRepo.findById(terrainId);
    if (terrain === null || terrain.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND,
        `Terrain ${terrainId} not found in project ${projectId}`,
        { terrainId, projectId },
      );
    }
    if (terrain.status !== 'NORMALIZED') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NORMALIZATION_FAILED,
        `Terrain ${terrainId} is not NORMALIZED (status: ${terrain.status})`,
        { terrainId, projectId, status: terrain.status },
      );
    }
    return terrain;
  }
  getElevationMapping(terrainId: string, projectId: string): ElevationMapping | null {
    const terrain = this.requireNormalizedTerrain(terrainId, projectId);
    return terrain.elevationMapping;
  }
  setElevationMapping(terrainId: string, projectId: string, mapping: ElevationMapping): TerrainRow {
    this.requireNormalizedTerrain(terrainId, projectId);
    const result = validateElevationMapping(mapping);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_INVALID,
        `Invalid elevation mapping: ${result.errors.map((e) => e.message).join('; ')}`,
        { terrainId, projectId, errors: result.errors },
      );
    }
    return this.terrainRepo.update(terrainId, {
      elevationMappingJson: JSON.stringify(mapping),
    });
  }
  removeElevationMapping(terrainId: string, projectId: string): TerrainRow {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.terrainRepo.update(terrainId, {
      elevationMappingJson: null,
    });
  }
  createEditRegion(input: CreateTerrainEditRegionInput): TerrainEditRegionRow {
    this.requireNormalizedTerrain(input.terrainId, input.projectId);
    const result = validateCreateTerrainEditRegionInput(input);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_INVALID,
        `Invalid edit region input: ${result.errors.map((e) => e.message).join('; ')}`,
        { errors: result.errors },
      );
    }
    return this.regionRepo.create(input);
  }
  getEditRegion(regionId: string, projectId: string): TerrainEditRegionRow | null {
    return this.regionRepo.findByIdAndProject(regionId, projectId);
  }
  listEditRegions(terrainId: string, projectId: string): readonly TerrainEditRegionRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.regionRepo.findByTerrainId(terrainId, projectId);
  }
  updateEditRegion(
    regionId: string,
    projectId: string,
    input: UpdateTerrainEditRegionInput,
  ): TerrainEditRegionRow {
    const region = this.regionRepo.findByIdAndProject(regionId, projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_NOT_FOUND,
        `Edit region ${regionId} not found in project ${projectId}`,
        { regionId, projectId },
      );
    }
    return this.regionRepo.update(regionId, input);
  }
  deleteEditRegion(regionId: string, projectId: string): void {
    const region = this.regionRepo.findByIdAndProject(regionId, projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_NOT_FOUND,
        `Edit region ${regionId} not found in project ${projectId}`,
        { regionId, projectId },
      );
    }
    this.db.transaction(() => {
      this.operationRepo.deleteByRegionId(regionId);
      this.semanticsRepo.deleteByRegionId(regionId);
      this.regionRepo.softDelete(regionId);
    })();
  }
  restoreEditRegion(regionId: string, projectId: string): TerrainEditRegionRow {
    const region = this.regionRepo.findById(regionId, true);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_NOT_FOUND,
        `Edit region ${regionId} not found`,
        { regionId, projectId },
      );
    }
    if (region.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_PROJECT_MISMATCH,
        `Edit region ${regionId} does not belong to project ${projectId}`,
        { regionId, projectId },
      );
    }
    if (region.deletedAt === null) return region;
    this.regionRepo.restore(regionId);
    return this.regionRepo.findById(regionId) as TerrainEditRegionRow;
  }
  createEditOperation(input: CreateTerrainEditOperationInput): TerrainEditOperationRow {
    const { projectId, terrainId, regionId, operationType, parametersJson } = input;
    this.requireNormalizedTerrain(terrainId, projectId);
    if (regionId !== null) {
      const region = this.regionRepo.findByIdAndProject(regionId, projectId);
      if (region === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_REGION_MISMATCH,
          `Edit region ${regionId} not found in project ${projectId}`,
          { regionId, projectId },
        );
      }
      if (region.terrainId !== terrainId) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_REGION_MISMATCH,
          `Edit region ${regionId} does not belong to terrain ${terrainId}`,
          { regionId, terrainId },
        );
      }
    }
    if (
      !Object.values(['ELEVATION_OFFSET', 'SET_ELEVATION', 'FLATTEN', 'SLOPE']).includes(
        operationType,
      )
    ) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_TYPE_INVALID,
        `Invalid operation type: ${operationType}`,
        { operationType },
      );
    }
    const paramError = validateOperationParameters(operationType, parametersJson);
    if (paramError !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID,
        `Invalid parameters for ${operationType}: ${paramError}`,
        { operationType, error: paramError },
      );
    }
    if (operationRequiresElevationMapping(operationType)) {
      const terrain = this.terrainRepo.findById(terrainId);
      if (terrain !== null && terrain.elevationMapping === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_REQUIRED,
          `Operation ${operationType} requires elevation mapping on terrain ${terrainId}`,
          { terrainId, operationType },
        );
      }
    }
    const result = validateCreateTerrainEditOperationInput(input);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_INVALID,
        `Invalid edit operation input: ${result.errors.map((e) => e.message).join('; ')}`,
        { errors: result.errors },
      );
    }
    return this.operationRepo.create(input);
  }
  getEditOperation(operationId: string, projectId: string): TerrainEditOperationRow | null {
    return this.operationRepo.findByIdAndProject(operationId, projectId);
  }
  listEditOperations(terrainId: string, projectId: string): readonly TerrainEditOperationRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.operationRepo.findByTerrainId(terrainId, projectId);
  }
  listEnabledEditOperations(
    terrainId: string,
    projectId: string,
  ): readonly TerrainEditOperationRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.operationRepo.findEnabledByTerrainId(terrainId, projectId);
  }
  updateEditOperation(
    operationId: string,
    projectId: string,
    input: UpdateTerrainEditOperationInput,
  ): TerrainEditOperationRow {
    const existing = this.operationRepo.findByIdAndProject(operationId, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_NOT_FOUND,
        `Edit operation ${operationId} not found in project ${projectId}`,
        { operationId, projectId },
      );
    }
    const newType = input.operationType ?? existing.operationType;
    const newParams = input.parametersJson ?? existing.parametersJson;
    const paramError = validateOperationParameters(newType, newParams);
    if (paramError !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID,
        `Invalid parameters for ${newType}: ${paramError}`,
        { operationType: newType, error: paramError },
      );
    }
    if (
      input.operationType !== undefined &&
      operationRequiresElevationMapping(input.operationType)
    ) {
      const terrain = this.terrainRepo.findById(existing.terrainId);
      if (terrain !== null && terrain.elevationMapping === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_REQUIRED,
          `Operation ${input.operationType} requires elevation mapping on terrain ${existing.terrainId}`,
          { terrainId: existing.terrainId, operationType: input.operationType },
        );
      }
    }
    if (input.regionId !== undefined && input.regionId !== null) {
      const region = this.regionRepo.findByIdAndProject(input.regionId, projectId);
      if (region === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_REGION_MISMATCH,
          `Edit region ${input.regionId} not found in project ${projectId}`,
          { regionId: input.regionId, projectId },
        );
      }
      if (region.terrainId !== existing.terrainId) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_REGION_MISMATCH,
          `Edit region ${input.regionId} does not belong to terrain ${existing.terrainId}`,
          { regionId: input.regionId, terrainId: existing.terrainId },
        );
      }
    }
    const updated = this.operationRepo.update(operationId, input);
    return updated;
  }
  deleteEditOperation(operationId: string, projectId: string): void {
    const existing = this.operationRepo.findByIdAndProject(operationId, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_NOT_FOUND,
        `Edit operation ${operationId} not found in project ${projectId}`,
        { operationId, projectId },
      );
    }
    this.operationRepo.softDelete(operationId);
  }
  createRegionSemantics(input: CreateTerrainRegionSemanticsInput): TerrainRegionSemanticsRow {
    const { projectId, terrainId, regionId } = input;
    this.requireNormalizedTerrain(terrainId, projectId);
    const region = this.regionRepo.findByIdAndProject(regionId, projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_REGION_MISMATCH,
        `Edit region ${regionId} not found in project ${projectId}`,
        { regionId, projectId },
      );
    }
    if (region.terrainId !== terrainId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_REGION_MISMATCH,
        `Edit region ${regionId} does not belong to terrain ${terrainId}`,
        { regionId, terrainId },
      );
    }
    const existing = this.semanticsRepo.findByRegionId(regionId);
    if (existing !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_INVALID,
        `Semantics already exist for region ${regionId}. Use updateRegionSemantics instead.`,
        { regionId },
      );
    }
    const result = validateCreateTerrainRegionSemanticsInput(input);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_INVALID,
        `Invalid region semantics input: ${result.errors.map((e) => e.message).join('; ')}`,
        { errors: result.errors },
      );
    }
    return this.semanticsRepo.create(input);
  }
  getRegionSemantics(regionId: string, projectId: string): TerrainRegionSemanticsRow | null {
    return this.semanticsRepo.findByRegionIdAndProject(regionId, projectId);
  }
  listRegionSemantics(terrainId: string, projectId: string): readonly TerrainRegionSemanticsRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.semanticsRepo.findByTerrainId(terrainId, projectId);
  }
  updateRegionSemantics(
    semanticsId: string,
    projectId: string,
    input: UpdateTerrainRegionSemanticsInput,
  ): TerrainRegionSemanticsRow | null {
    const existing = this.semanticsRepo.findById(semanticsId);
    if (existing === null || existing.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_NOT_FOUND,
        `Region semantics ${semanticsId} not found in project ${projectId}`,
        { semanticsId, projectId },
      );
    }
    return this.semanticsRepo.update(semanticsId, input);
  }
  deleteRegionSemantics(regionId: string, projectId: string): void {
    const existing = this.semanticsRepo.findByRegionIdAndProject(regionId, projectId);
    if (existing === null) {
      return;
    }
    this.semanticsRepo.deleteByRegionId(regionId);
  }
  getEditableTerrainState(terrainId: string, projectId: string): EditableTerrainState | null {
    const terrain = this.terrainRepo.findById(terrainId);
    if (terrain === null || terrain.projectId !== projectId) {
      return null;
    }
    const regions = this.regionRepo.findByTerrainId(terrainId, projectId);
    const editOperations = this.operationRepo.findEnabledByTerrainId(terrainId, projectId);
    const regionSemantics = this.semanticsRepo.findByTerrainId(terrainId, projectId);
    return {
      terrainId: terrain.id,
      projectId: terrain.projectId,
      worldMapId: terrain.worldMapId,
      normalizationStatus: terrain.status,
      elevationMapping: terrain.elevationMapping,
      regions,
      editOperations,
      regionSemantics,
    };
  }
  deleteTerrainEditData(terrainId: string, projectId: string): void {
    this.db.transaction(() => {
      const regions = this.regionRepo.findByTerrainId(terrainId, projectId);
      for (const region of regions) {
        this.semanticsRepo.deleteByRegionId(region.id);
      }
      this.operationRepo.deleteByTerrainId(terrainId);
      for (const region of regions) {
        this.regionRepo.softDelete(region.id);
      }
    })();
  }
}

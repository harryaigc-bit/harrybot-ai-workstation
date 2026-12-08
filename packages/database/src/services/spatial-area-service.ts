import {
  SpatialAreaRepository,
  type SpatialAreaRow,
} from '../repositories/spatial-area-repository';
import { RegionRepository } from '../repositories/region-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import { LocationRepository } from '../repositories/location-repository';
import type { CreateSpatialAreaInput, UpdateSpatialAreaInput } from '@hairuibo/shared-types';
import {
  validateSpatialAreaCreateInput,
  validateSpatialAreaUpdateInput,
} from '@hairuibo/shared-types';
import {
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field === 'position' || field.startsWith('position.'))
    return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
  if (field === 'extent' || field.startsWith('extent.'))
    return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_EXTENT_INVALID;
  if (field === 'type') return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_TYPE_INVALID;
  return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
}
export interface SpatialAreaServiceDeps {
  readonly worldMapRepo: WorldMapRepository;
  readonly regionRepo: RegionRepository;
  readonly spatialAreaRepo: SpatialAreaRepository;
  readonly locationRepo: LocationRepository;
}
export class SpatialAreaService {
  private readonly spatialAreaRepo: SpatialAreaRepository;
  private readonly regionRepo: RegionRepository;
  private readonly worldMapRepo: WorldMapRepository;
  private readonly locationRepo: LocationRepository;
  constructor(deps: SpatialAreaServiceDeps) {
    this.worldMapRepo = deps.worldMapRepo;
    this.regionRepo = deps.regionRepo;
    this.spatialAreaRepo = deps.spatialAreaRepo;
    this.locationRepo = deps.locationRepo;
  }
  createSpatialArea(input: CreateSpatialAreaInput): SpatialAreaRow {
    const { projectId, regionId, worldMapId } = input;
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_WORLD_MAP_MISMATCH,
        `WorldMap not found or does not belong to project: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    const region = this.regionRepo.findByIdAndProject(regionId, projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_REGION_MISMATCH,
        `Region not found or does not belong to project: ${regionId}`,
        { regionId, projectId },
      );
    }
    if (region.worldMapId !== worldMapId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_REGION_MISMATCH,
        `Region ${regionId} does not belong to WorldMap ${worldMapId}`,
        { regionId, worldMapId },
      );
    }
    const validationResult = validateSpatialAreaCreateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialArea input: ${messages}`, {
        errors: validationResult.errors,
      });
    }
    return this.spatialAreaRepo.create(input);
  }
  getSpatialArea(id: string, projectId: string): SpatialAreaRow {
    const area = this.spatialAreaRepo.findByIdAndProject(id, projectId);
    if (area === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${id}`,
        { id, projectId },
      );
    }
    return area;
  }
  listSpatialAreasByRegion(regionId: string, projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByRegionId(regionId, projectId);
  }
  listSpatialAreasByWorldMap(worldMapId: string, projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByWorldMapId(worldMapId, projectId);
  }
  listSpatialAreasByProject(projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByProjectId(projectId);
  }
  updateSpatialArea(id: string, projectId: string, input: UpdateSpatialAreaInput): SpatialAreaRow {
    const existing = this.spatialAreaRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${id}`,
        { id, projectId },
      );
    }
    const validationResult = validateSpatialAreaUpdateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialArea update: ${messages}`, {
        errors: validationResult.errors,
      });
    }
    return this.spatialAreaRepo.update(id, input);
  }
  deleteSpatialArea(id: string, projectId: string): void {
    const existing = this.spatialAreaRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${id}`,
        { id, projectId },
      );
    }
    const relationCount = this.spatialAreaRepo.countRelationsByAreaId(id);
    if (relationCount > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_RELATIONS,
        `SpatialArea has ${relationCount} relation(s) and cannot be deleted`,
        { id, relationCount },
      );
    }
    const locationCount = this.locationRepo.countBySpatialAreaIdIncludeDeleted(id);
    if (locationCount > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_LOCATIONS,
        `SpatialArea has ${locationCount} bound Location(s) and cannot be deleted`,
        { id, locationCount },
      );
    }
    this.spatialAreaRepo.softDelete(id);
  }
  restoreSpatialArea(id: string, projectId: string): void {
    const existing = this.spatialAreaRepo.findById(id, true);
    if (existing === null || existing.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.deletedAt === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_ALREADY_DELETED,
        `SpatialArea is not deleted: ${id}`,
        { id },
      );
    }
    this.spatialAreaRepo.restore(id);
  }
}

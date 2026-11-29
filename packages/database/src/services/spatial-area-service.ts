/**
 * SpatialArea Service — M08-B01/B02
 *
 * Business logic layer for SpatialArea CRUD operations.
 * Wraps SpatialAreaRepository with project-scoped access control,
 * Region/WorldMap FK validation, and hierarchy guard (has-relations check).
 *
 * B02: Added Location reference guard — cannot delete area with bound Locations.
 *
 * All methods require projectId for FK safety:
 * - Create: validates regionId and worldMapId exist and belong to same project
 * - Read: projectId scope check
 * - Update/Delete: projectId scope check
 * - Delete: hierarchy guard — cannot delete area with spatial relations or bound Locations
 */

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

/** Map validation field path to field-specific error code */
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field === 'position' || field.startsWith('position.'))
    return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
  if (field === 'extent' || field.startsWith('extent.'))
    return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_EXTENT_INVALID;
  if (field === 'type') return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_TYPE_INVALID;
  return WORLD_MAP_ERROR_CODES.SPATIAL_AREA_POSITION_INVALID;
}

/** Dependencies for SpatialAreaService (DI for tests and composition root) */
export interface SpatialAreaServiceDeps {
  readonly worldMapRepo: WorldMapRepository;
  readonly regionRepo: RegionRepository;
  readonly spatialAreaRepo: SpatialAreaRepository;
  /** B02: LocationRepository for Location reference guard on delete */
  readonly locationRepo: LocationRepository;
}

/**
 * SpatialArea Service
 *
 * Provides project-scoped business operations for SpatialArea entities.
 * Enforces project boundaries, Region/WorldMap FK validation, and hierarchy guards.
 */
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

  // ---- CRUD ----

  /** Create a new spatial area with validation and FK checks */
  createSpatialArea(input: CreateSpatialAreaInput): SpatialAreaRow {
    const { projectId, regionId, worldMapId } = input;

    // Validate WorldMap exists and belongs to the same project
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_WORLD_MAP_MISMATCH,
        `WorldMap not found or does not belong to project: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }

    // Validate Region exists and belongs to the same project
    const region = this.regionRepo.findByIdAndProject(regionId, projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_REGION_MISMATCH,
        `Region not found or does not belong to project: ${regionId}`,
        { regionId, projectId },
      );
    }

    // Validate Region belongs to the specified WorldMap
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

  /** Get a spatial area by ID, verifying project ownership */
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

  /** List spatial areas for a region within a project */
  listSpatialAreasByRegion(regionId: string, projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByRegionId(regionId, projectId);
  }

  /** List spatial areas for a world map within a project */
  listSpatialAreasByWorldMap(worldMapId: string, projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByWorldMapId(worldMapId, projectId);
  }

  /** List all spatial areas for a project */
  listSpatialAreasByProject(projectId: string): SpatialAreaRow[] {
    return this.spatialAreaRepo.findByProjectId(projectId);
  }

  /** Update a spatial area, verifying project ownership */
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

  /** Soft-delete a spatial area, verifying project ownership and no remaining relations or bound Locations */
  deleteSpatialArea(id: string, projectId: string): void {
    const existing = this.spatialAreaRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${id}`,
        { id, projectId },
      );
    }
    // Hierarchy guard: cannot delete an area that still has spatial relations
    const relationCount = this.spatialAreaRepo.countRelationsByAreaId(id);
    if (relationCount > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_AREA_HAS_RELATIONS,
        `SpatialArea has ${relationCount} relation(s) and cannot be deleted`,
        { id, relationCount },
      );
    }
    // B02: Location reference guard — cannot delete an area that has bound Locations (including soft-deleted)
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

  /** Restore a soft-deleted spatial area */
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

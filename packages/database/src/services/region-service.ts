/**
 * Region Service — M08-B01
 *
 * Business logic layer for Region CRUD operations.
 * Wraps RegionRepository with project-scoped access control,
 * WorldMap FK validation, and hierarchy guard (has-areas check).
 *
 * All methods require projectId for FK safety:
 * - Create: validates worldMapId exists and belongs to same project
 * - Read: projectId scope check
 * - Update/Delete: projectId scope check
 * - Delete: hierarchy guard — cannot delete region with spatial areas
 */

import { RegionRepository, type RegionRow } from '../repositories/region-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import type { CreateRegionInput, UpdateRegionInput } from '@hairuibo/shared-types';
import { validateRegionCreateInput, validateRegionUpdateInput } from '@hairuibo/shared-types';
import {
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';

/** Map validation field path to field-specific error code */
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field === 'extent' || field.startsWith('extent.'))
    return WORLD_MAP_ERROR_CODES.REGION_EXTENT_INVALID;
  if (field === 'type') return WORLD_MAP_ERROR_CODES.REGION_TYPE_INVALID;
  return WORLD_MAP_ERROR_CODES.REGION_EXTENT_INVALID;
}

/** Dependencies for RegionService (DI for tests and composition root) */
export interface RegionServiceDeps {
  readonly worldMapRepo: WorldMapRepository;
  readonly regionRepo: RegionRepository;
}

/**
 * Region Service
 *
 * Provides project-scoped business operations for Region entities.
 * Enforces project boundaries, WorldMap FK validation, and hierarchy guards.
 */
export class RegionService {
  private readonly regionRepo: RegionRepository;
  private readonly worldMapRepo: WorldMapRepository;

  constructor(deps: RegionServiceDeps) {
    this.worldMapRepo = deps.worldMapRepo;
    this.regionRepo = deps.regionRepo;
  }

  // ---- CRUD ----

  /** Create a new region with validation and WorldMap FK check */
  createRegion(input: CreateRegionInput): RegionRow {
    const { projectId, worldMapId } = input;

    // Validate WorldMap exists and belongs to the same project
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.REGION_WORLD_MAP_MISMATCH,
        `WorldMap not found or does not belong to project: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }

    const validationResult = validateRegionCreateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.REGION_EXTENT_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid Region input: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    return this.regionRepo.create(input);
  }

  /** Get a region by ID, verifying project ownership */
  getRegion(id: string, projectId: string): RegionRow {
    const region = this.regionRepo.findByIdAndProject(id, projectId);
    if (region === null) {
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.REGION_NOT_FOUND, `Region not found: ${id}`, {
        id,
        projectId,
      });
    }
    return region;
  }

  /** List regions for a world map within a project */
  listRegionsByWorldMap(worldMapId: string, projectId: string): RegionRow[] {
    return this.regionRepo.findByWorldMapId(worldMapId, projectId);
  }

  /** List all regions for a project */
  listRegionsByProject(projectId: string): RegionRow[] {
    return this.regionRepo.findByProjectId(projectId);
  }

  /** Update a region, verifying project ownership */
  updateRegion(id: string, projectId: string, input: UpdateRegionInput): RegionRow {
    const existing = this.regionRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.REGION_NOT_FOUND, `Region not found: ${id}`, {
        id,
        projectId,
      });
    }

    const validationResult = validateRegionUpdateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.REGION_EXTENT_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid Region update: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    return this.regionRepo.update(id, input);
  }

  /** Soft-delete a region, verifying project ownership and no remaining spatial areas */
  deleteRegion(id: string, projectId: string): void {
    const existing = this.regionRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.REGION_NOT_FOUND, `Region not found: ${id}`, {
        id,
        projectId,
      });
    }
    // Hierarchy guard: cannot delete a region that still has spatial areas
    const areaCount = this.regionRepo.countSpatialAreasByRegionId(id);
    if (areaCount > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.REGION_HAS_SPATIAL_AREAS,
        `Region has ${areaCount} spatial area(s) and cannot be deleted`,
        { id, areaCount },
      );
    }
    this.regionRepo.softDelete(id);
  }

  /** Restore a soft-deleted region */
  restoreRegion(id: string, projectId: string): void {
    const existing = this.regionRepo.findById(id, true);
    if (existing === null || existing.projectId !== projectId) {
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.REGION_NOT_FOUND, `Region not found: ${id}`, {
        id,
        projectId,
      });
    }
    if (existing.deletedAt === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.REGION_ALREADY_DELETED,
        `Region is not deleted: ${id}`,
        { id },
      );
    }
    this.regionRepo.restore(id);
  }
}

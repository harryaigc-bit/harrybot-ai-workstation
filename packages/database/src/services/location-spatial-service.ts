/**
 * Location Spatial Service — M08-B02
 *
 * Cross-domain service for Location↔SpatialArea binding operations.
 * Bridges the Location domain (A18) and World Spatial domain (B01).
 *
 * Operations:
 * - bindLocationToArea: bind a Location to a SpatialArea
 * - moveLocationToArea: move a Location from one SpatialArea to another
 * - removeLocationFromArea: unbind a Location from its SpatialArea
 * - getLocationSpatialContext: get full spatial context (Location + SpatialArea + Region + WorldMap)
 *
 * Domain boundary: Location stays in Location domain, world-map-core does NOT own Location.
 * This service lives in @hairuibo/database because it needs both LocationRepository
 * and SpatialAreaRepository/RegionRepository/WorldMapRepository.
 */

import { LocationRepository, type LocationRow } from '../repositories/location-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { RegionRepository } from '../repositories/region-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import type { LocationSpatialContext } from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

/** Dependencies for LocationSpatialService (DI for tests and composition root) */
export interface LocationSpatialServiceDeps {
  readonly locationRepo: LocationRepository;
  readonly spatialAreaRepo: SpatialAreaRepository;
  readonly regionRepo: RegionRepository;
  readonly worldMapRepo: WorldMapRepository;
}

/**
 * Location Spatial Service
 *
 * Provides cross-domain operations for Location↔SpatialArea binding.
 * Enforces project boundaries, FK validation, and spatial area lifecycle guards.
 */
export class LocationSpatialService {
  private readonly locationRepo: LocationRepository;
  private readonly spatialAreaRepo: SpatialAreaRepository;
  private readonly regionRepo: RegionRepository;
  private readonly worldMapRepo: WorldMapRepository;

  constructor(deps: LocationSpatialServiceDeps) {
    this.locationRepo = deps.locationRepo;
    this.spatialAreaRepo = deps.spatialAreaRepo;
    this.regionRepo = deps.regionRepo;
    this.worldMapRepo = deps.worldMapRepo;
  }

  // ---- Binding Operations ----

  /**
   * Bind a Location to a SpatialArea.
   *
   * Validates:
   * - Location exists and belongs to the specified project
   * - SpatialArea exists and belongs to the same project
   * - Location is not already bound to the same SpatialArea
   * - Location is not already bound to a different SpatialArea (use moveLocationToArea instead)
   *
   * Returns the updated LocationRow.
   */
  bindLocationToArea(locationId: string, projectId: string, spatialAreaId: string): LocationRow {
    // Validate Location exists and belongs to project
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }

    // Validate SpatialArea exists and belongs to project
    const spatialArea = this.spatialAreaRepo.findByIdAndProject(spatialAreaId, projectId);
    if (spatialArea === null) {
      // Check if the SpatialArea is soft-deleted — provide specific error code
      const deletedArea = this.spatialAreaRepo.findById(spatialAreaId, true);
      if (deletedArea !== null && deletedArea.deletedAt !== null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_DELETED,
          `SpatialArea is deleted: ${spatialAreaId}`,
          { spatialAreaId, projectId },
        );
      }
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${spatialAreaId}`,
        { spatialAreaId, projectId },
      );
    }
    if (location.spatialAreaId === spatialAreaId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_SAME_AREA,
        `Location is already bound to SpatialArea: ${spatialAreaId}`,
        { locationId, spatialAreaId },
      );
    }

    // Check if already bound to a different SpatialArea
    if (location.spatialAreaId !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_ALREADY_BOUND,
        `Location is already bound to SpatialArea: ${location.spatialAreaId}. Use moveLocationToArea to rebind.`,
        {
          locationId,
          currentSpatialAreaId: location.spatialAreaId,
          targetSpatialAreaId: spatialAreaId,
        },
      );
    }

    // Perform the binding
    this.locationRepo.bindSpatialArea(locationId, spatialAreaId);

    // Return the updated location
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }

  /**
   * Move a Location from one SpatialArea to another (or bind if currently unbound).
   *
   * Validates:
   * - Location exists and belongs to the specified project
   * - New SpatialArea exists and belongs to the same project
   * - New SpatialArea is different from current binding
   *
   * Returns the updated LocationRow.
   */
  moveLocationToArea(locationId: string, projectId: string, newSpatialAreaId: string): LocationRow {
    // Validate Location exists and belongs to project
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }

    // Validate new SpatialArea exists and belongs to project
    const spatialArea = this.spatialAreaRepo.findByIdAndProject(newSpatialAreaId, projectId);
    if (spatialArea === null) {
      // Check if the SpatialArea is soft-deleted — provide specific error code
      const deletedArea = this.spatialAreaRepo.findById(newSpatialAreaId, true);
      if (deletedArea !== null && deletedArea.deletedAt !== null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_DELETED,
          `SpatialArea is deleted: ${newSpatialAreaId}`,
          { spatialAreaId: newSpatialAreaId, projectId },
        );
      }
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_AREA_NOT_FOUND,
        `SpatialArea not found: ${newSpatialAreaId}`,
        { spatialAreaId: newSpatialAreaId, projectId },
      );
    }

    // Check if already bound to the same SpatialArea
    if (location.spatialAreaId === newSpatialAreaId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_SAME_AREA,
        `Location is already bound to SpatialArea: ${newSpatialAreaId}`,
        { locationId, spatialAreaId: newSpatialAreaId },
      );
    }

    // Perform the move (bind to new area, replacing any existing binding)
    this.locationRepo.bindSpatialArea(locationId, newSpatialAreaId);

    // Return the updated location
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }

  /**
   * Remove a Location from its SpatialArea (unbind).
   *
   * Validates:
   * - Location exists and belongs to the specified project
   * - Location is currently bound to a SpatialArea
   *
   * Returns the updated LocationRow.
   */
  removeLocationFromArea(locationId: string, projectId: string): LocationRow {
    // Validate Location exists and belongs to project
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }

    // Check if currently bound
    if (location.spatialAreaId === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_NOT_BOUND,
        `Location is not bound to any SpatialArea: ${locationId}`,
        { locationId },
      );
    }

    // Perform the unbinding
    this.locationRepo.unbindSpatialArea(locationId);

    // Return the updated location
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }

  // ---- Spatial Context Query ----

  /**
   * Get the full spatial context for a Location.
   *
   * Returns LocationSpatialContext containing:
   * - location: the Location itself
   * - spatialArea: the SpatialArea the Location is bound to (or null)
   * - region: the Region of the SpatialArea (or null)
   * - worldMap: the WorldMap of the Region (or null)
   *
   * If the Location is not bound to any SpatialArea, spatialArea/region/worldMap are all null.
   * If the Location is bound but the SpatialArea/Region/WorldMap is soft-deleted,
   * the chain stops at the first null (e.g., if SpatialArea is deleted, region and worldMap are null).
   */
  getLocationSpatialContext(locationId: string, projectId: string): LocationSpatialContext {
    // Validate Location exists and belongs to project
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }

    // If not bound to any SpatialArea, return with null spatial context
    if (location.spatialAreaId === null) {
      return { location, spatialArea: null, region: null, worldMap: null };
    }

    // Look up the SpatialArea (include deleted to check existence)
    const spatialArea = this.spatialAreaRepo.findById(location.spatialAreaId);
    if (spatialArea === null || spatialArea.deletedAt !== null) {
      // SpatialArea not found or soft-deleted — return null chain
      return { location, spatialArea: null, region: null, worldMap: null };
    }

    // Verify project ownership of SpatialArea
    if (spatialArea.projectId !== projectId) {
      return { location, spatialArea: null, region: null, worldMap: null };
    }

    // Look up the Region
    const region = this.regionRepo.findById(spatialArea.regionId);
    if (region === null || region.deletedAt !== null) {
      return { location, spatialArea, region: null, worldMap: null };
    }

    // Look up the WorldMap
    const worldMap = this.worldMapRepo.findById(spatialArea.worldMapId);
    if (worldMap === null || worldMap.deletedAt !== null) {
      return { location, spatialArea, region, worldMap: null };
    }

    return { location, spatialArea, region, worldMap };
  }

  // ---- Query Helpers ----

  /**
   * List all Locations bound to a SpatialArea within a project.
   */
  listLocationsBySpatialArea(spatialAreaId: string, projectId: string): LocationRow[] {
    return this.locationRepo.findBySpatialAreaId(spatialAreaId, projectId);
  }

  /**
   * Count Locations bound to a SpatialArea (for delete guard).
   */
  countLocationsBySpatialArea(spatialAreaId: string): number {
    return this.locationRepo.countBySpatialAreaId(spatialAreaId);
  }
}

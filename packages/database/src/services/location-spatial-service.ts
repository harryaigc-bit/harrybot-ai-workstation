import { LocationRepository, type LocationRow } from '../repositories/location-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { RegionRepository } from '../repositories/region-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import type { LocationSpatialContext } from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
export interface LocationSpatialServiceDeps {
  readonly locationRepo: LocationRepository;
  readonly spatialAreaRepo: SpatialAreaRepository;
  readonly regionRepo: RegionRepository;
  readonly worldMapRepo: WorldMapRepository;
}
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
  bindLocationToArea(locationId: string, projectId: string, spatialAreaId: string): LocationRow {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }
    const spatialArea = this.spatialAreaRepo.findByIdAndProject(spatialAreaId, projectId);
    if (spatialArea === null) {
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
    this.locationRepo.bindSpatialArea(locationId, spatialAreaId);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }
  moveLocationToArea(locationId: string, projectId: string, newSpatialAreaId: string): LocationRow {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }
    const spatialArea = this.spatialAreaRepo.findByIdAndProject(newSpatialAreaId, projectId);
    if (spatialArea === null) {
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
    if (location.spatialAreaId === newSpatialAreaId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_SAME_AREA,
        `Location is already bound to SpatialArea: ${newSpatialAreaId}`,
        { locationId, spatialAreaId: newSpatialAreaId },
      );
    }
    this.locationRepo.bindSpatialArea(locationId, newSpatialAreaId);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }
  removeLocationFromArea(locationId: string, projectId: string): LocationRow {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }
    if (location.spatialAreaId === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.LOCATION_SPATIAL_NOT_BOUND,
        `Location is not bound to any SpatialArea: ${locationId}`,
        { locationId },
      );
    }
    this.locationRepo.unbindSpatialArea(locationId);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.locationRepo.findByIdAndProject(locationId, projectId)!;
  }
  getLocationSpatialContext(locationId: string, projectId: string): LocationSpatialContext {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }
    if (location.spatialAreaId === null) {
      return { location, spatialArea: null, region: null, worldMap: null };
    }
    const spatialArea = this.spatialAreaRepo.findById(location.spatialAreaId);
    if (spatialArea === null || spatialArea.deletedAt !== null) {
      return { location, spatialArea: null, region: null, worldMap: null };
    }
    if (spatialArea.projectId !== projectId) {
      return { location, spatialArea: null, region: null, worldMap: null };
    }
    const region = this.regionRepo.findById(spatialArea.regionId);
    if (region === null || region.deletedAt !== null) {
      return { location, spatialArea, region: null, worldMap: null };
    }
    const worldMap = this.worldMapRepo.findById(spatialArea.worldMapId);
    if (worldMap === null || worldMap.deletedAt !== null) {
      return { location, spatialArea, region, worldMap: null };
    }
    return { location, spatialArea, region, worldMap };
  }
  listLocationsBySpatialArea(spatialAreaId: string, projectId: string): LocationRow[] {
    return this.locationRepo.findBySpatialAreaId(spatialAreaId, projectId);
  }
  countLocationsBySpatialArea(spatialAreaId: string): number {
    return this.locationRepo.countBySpatialAreaId(spatialAreaId);
  }
}

/**
 * Place Service — M08-B13 (introduced for the Map Edit Session and later stages)
 *
 * Business logic over PlaceRepository (B09): validated, project/map-scoped
 * create / read / list / update / soft-delete / restore. It is the first
 * production user of the B09 PLACE_* error codes.
 *
 * Invariants:
 * - Project scoped: cross-project ids are rejected (PLACE_PROJECT_MISMATCH).
 * - Relations are validated on write: region and terrain must belong to the same
 *   WorldMap, terrainRegion must belong to the given terrain, location must exist
 *   in the same Project. Place never copies Location/Terrain truth.
 * - Position (meters, LOGICAL_2D) must be finite and inside the WorldMap extent.
 * - Duplicate guard: one active Place per (name case-insensitive, type) per WorldMap.
 * - Soft delete only (restorable).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  PLACE_TYPES,
  LOCATION_PROVENANCES,
  validateRoutePosition,
  type CreatePlaceInput,
  type UpdatePlaceInput,
  type SpatialPosition,
  type WorldMapExtent,
} from '@hairuibo/shared-types';
import { PlaceRepository, type PlaceRow } from '../repositories/place-repository';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { RegionRepository } from '../repositories/region-repository';
import { LocationRepository } from '../repositories/location-repository';
import { TerrainRepository } from '../repositories/terrain-repository';
import { TerrainEditRegionRepository } from '../repositories/terrain-edit-region-repository';

export class PlaceService {
  private readonly places: PlaceRepository;
  private readonly worldMaps: WorldMapRepository;
  private readonly regions: RegionRepository;
  private readonly locations: LocationRepository;
  private readonly terrains: TerrainRepository;
  private readonly terrainRegions: TerrainEditRegionRepository;

  constructor(db: Database.Database) {
    this.places = new PlaceRepository(db);
    this.worldMaps = new WorldMapRepository(db);
    this.regions = new RegionRepository(db);
    this.locations = new LocationRepository(db);
    this.terrains = new TerrainRepository(db);
    this.terrainRegions = new TerrainEditRegionRepository(db);
  }

  // ---- Guards -------------------------------------------------------------

  private requireWorldMap(worldMapId: string, projectId: string): WorldMapRow {
    const map = this.worldMaps.findById(worldMapId);
    if (map === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    if (map.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
        `WorldMap ${worldMapId} does not belong to project ${projectId}`,
        { worldMapId, projectId },
      );
    }
    return map;
  }

  private requirePlaceRow(id: string, projectId: string, includeDeleted = false): PlaceRow {
    const place = this.places.findById(id, true);
    if (place === null) {
      throw new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND, `Place not found: ${id}`, {
        id,
        projectId,
      });
    }
    if (place.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
        `Place ${id} does not belong to project ${projectId}`,
        { id, projectId },
      );
    }
    if (!includeDeleted && place.deletedAt !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED,
        `Place ${id} is deleted`,
        { id, projectId },
      );
    }
    return place;
  }

  private validateName(name: unknown): string {
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_NAME_EMPTY,
        'Place name must not be empty',
        {
          name,
        },
      );
    }
    return name.trim();
  }

  private validatePosition(position: SpatialPosition | null, extent: WorldMapExtent | null): void {
    if (position === null) return;
    const shape = validateRoutePosition(position, 'position');
    if (!shape.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
        `Invalid place position: ${shape.errors.map((e) => e.message).join('; ')}`,
        { errors: shape.errors },
      );
    }
    if (
      extent !== null &&
      (position.x < extent.minX ||
        position.x > extent.maxX ||
        position.y < extent.minY ||
        position.y > extent.maxY)
    ) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
        `Place position (${position.x}, ${position.y}) is outside the WorldMap extent`,
        { position, extent },
      );
    }
  }

  /** Validate the relation fields of a (merged) place state against its project/map. */
  private validateRelations(
    state: {
      readonly regionId: string | null;
      readonly locationId: string | null;
      readonly locationProvenance: string | null;
      readonly terrainId: string | null;
      readonly terrainRegionId: string | null;
    },
    projectId: string,
    worldMapId: string,
  ): void {
    if (state.regionId !== null) {
      const region = this.regions.findById(state.regionId);
      if (region === null || region.projectId !== projectId || region.worldMapId !== worldMapId) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_REGION_MISMATCH,
          `Region ${state.regionId} is not on WorldMap ${worldMapId} of project ${projectId}`,
          { regionId: state.regionId, worldMapId },
        );
      }
    }
    if (state.locationId !== null) {
      const location = this.locations.findById(state.locationId);
      if (location === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_LOCATION_NOT_FOUND,
          `Location not found: ${state.locationId}`,
          { locationId: state.locationId },
        );
      }
      if (location.projectId !== projectId) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
          `Location ${state.locationId} does not belong to project ${projectId}`,
          { locationId: state.locationId, projectId },
        );
      }
    }
    if (state.locationProvenance !== null) {
      if (!(LOCATION_PROVENANCES as readonly string[]).includes(state.locationProvenance)) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_LOCATION_PROVENANCE_INVALID,
          `Invalid location provenance: ${state.locationProvenance}`,
          { locationProvenance: state.locationProvenance },
        );
      }
      if (state.locationId === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_LOCATION_PROVENANCE_INVALID,
          'A location provenance requires a linked location',
          { locationProvenance: state.locationProvenance },
        );
      }
    }
    if (state.terrainId !== null) {
      const terrain = this.terrains.findById(state.terrainId);
      if (
        terrain === null ||
        terrain.projectId !== projectId ||
        terrain.worldMapId !== worldMapId
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_MISMATCH,
          `Terrain ${state.terrainId} is not on WorldMap ${worldMapId} of project ${projectId}`,
          { terrainId: state.terrainId, worldMapId },
        );
      }
    }
    if (state.terrainRegionId !== null) {
      const region = this.terrainRegions.findById(state.terrainRegionId);
      if (
        region === null ||
        region.projectId !== projectId ||
        state.terrainId === null ||
        region.terrainId !== state.terrainId
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_REGION_MISMATCH,
          `Terrain region ${state.terrainRegionId} does not belong to terrain ${String(state.terrainId)}`,
          { terrainRegionId: state.terrainRegionId, terrainId: state.terrainId },
        );
      }
    }
  }

  private requireNoDuplicate(
    worldMapId: string,
    projectId: string,
    name: string,
    type: string,
    exceptId: string | null,
  ): void {
    const wanted = name.toLowerCase();
    const clash = this.places
      .findByWorldMapId(worldMapId, projectId)
      .find((p) => p.id !== exceptId && p.type === type && p.name.toLowerCase() === wanted);
    if (clash !== undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP,
        `A ${type} named "${name}" already exists on this WorldMap`,
        { worldMapId, name, type, existingId: clash.id },
      );
    }
  }

  private requireType(type: unknown): void {
    if (!(typeof type === 'string' && (PLACE_TYPES as readonly string[]).includes(type))) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_TYPE_INVALID,
        `Invalid place type: ${String(type)}`,
        { type },
      );
    }
  }

  // ---- Reads --------------------------------------------------------------

  getPlace(id: string, projectId: string): PlaceRow {
    return this.requirePlaceRow(id, projectId);
  }

  listPlaces(worldMapId: string, projectId: string): PlaceRow[] {
    this.requireWorldMap(worldMapId, projectId);
    return this.places.findByWorldMapId(worldMapId, projectId);
  }

  // ---- Writes -------------------------------------------------------------

  /** Validate a create and return the normalised repository input (no writes). */
  private prepareCreate(input: CreatePlaceInput): CreatePlaceInput {
    const worldMap = this.requireWorldMap(input.worldMapId, input.projectId);
    const name = this.validateName(input.name);
    const type = input.type ?? 'CUSTOM';
    this.requireType(type);
    this.validatePosition(input.position ?? null, worldMap.extent);
    const locationId = input.locationId ?? null;
    const provenance = input.locationProvenance ?? (locationId !== null ? 'MANUAL' : null);
    this.validateRelations(
      {
        regionId: input.regionId ?? null,
        locationId,
        locationProvenance: provenance,
        terrainId: input.terrainId ?? null,
        terrainRegionId: input.terrainRegionId ?? null,
      },
      input.projectId,
      input.worldMapId,
    );
    this.requireNoDuplicate(input.worldMapId, input.projectId, name, type, null);
    return { ...input, name, type, locationProvenance: provenance };
  }

  /**
   * Validate that a create WOULD succeed, writing nothing. Used by workflows that span
   * databases (e.g. Global template → Place) so they can fail before any side effect.
   */
  assertCanCreate(input: CreatePlaceInput): void {
    this.prepareCreate(input);
  }

  createPlace(input: CreatePlaceInput): PlaceRow {
    return this.places.create(this.prepareCreate(input));
  }

  /** Validate an update and return the normalised repository patch (no writes). */
  private prepareUpdate(
    id: string,
    projectId: string,
    patch: UpdatePlaceInput,
  ): { readonly update: UpdatePlaceInput; readonly current: PlaceRow } {
    const current = this.requirePlaceRow(id, projectId);
    const worldMap = this.requireWorldMap(current.worldMapId, projectId);

    const name = patch.name !== undefined ? this.validateName(patch.name) : current.name;
    const type = patch.type ?? current.type;
    if (patch.type !== undefined) this.requireType(patch.type);
    if (patch.position !== undefined) this.validatePosition(patch.position, worldMap.extent);

    const locationId = patch.locationId !== undefined ? patch.locationId : current.locationId;
    let provenance =
      patch.locationProvenance !== undefined
        ? patch.locationProvenance
        : current.locationProvenance;
    if (
      locationId === null &&
      patch.locationId === null &&
      patch.locationProvenance === undefined
    ) {
      provenance = null; // unlinking the location clears its provenance
    }
    if (locationId !== null && provenance === null) provenance = 'MANUAL';

    const merged = {
      regionId: patch.regionId !== undefined ? patch.regionId : current.regionId,
      locationId,
      locationProvenance: provenance,
      terrainId: patch.terrainId !== undefined ? patch.terrainId : current.terrainId,
      terrainRegionId:
        patch.terrainRegionId !== undefined ? patch.terrainRegionId : current.terrainRegionId,
    };
    this.validateRelations(merged, projectId, current.worldMapId);
    if (patch.name !== undefined || patch.type !== undefined) {
      this.requireNoDuplicate(current.worldMapId, projectId, name, type, id);
    }

    return {
      current,
      update: {
        ...patch,
        ...(patch.name !== undefined ? { name } : {}),
        locationProvenance: provenance,
      },
    };
  }

  /** Validate that an update WOULD succeed, writing nothing. Returns the place as it is now. */
  assertCanUpdate(id: string, projectId: string, patch: UpdatePlaceInput): PlaceRow {
    return this.prepareUpdate(id, projectId, patch).current;
  }

  updatePlace(id: string, projectId: string, patch: UpdatePlaceInput): PlaceRow {
    return this.places.update(id, this.prepareUpdate(id, projectId, patch).update);
  }

  /** Soft-delete a place. */
  deletePlace(id: string, projectId: string): void {
    this.requirePlaceRow(id, projectId);
    this.places.softDelete(id);
  }

  /** Restore a soft-deleted place (same id); refuses if it would now duplicate an active place. */
  restorePlace(id: string, projectId: string): PlaceRow {
    const place = this.requirePlaceRow(id, projectId, true);
    if (place.deletedAt === null) return place;
    this.requireNoDuplicate(place.worldMapId, projectId, place.name, place.type, id);
    this.places.restore(id);
    return this.requirePlaceRow(id, projectId);
  }
}

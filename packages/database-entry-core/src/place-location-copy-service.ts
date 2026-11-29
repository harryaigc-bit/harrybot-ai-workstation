/**
 * Place <-> Global Location Template Copy Adapter (M08-B15)
 *
 * Connects World Map Places to the Global scene-template system through the
 * EXISTING explicit copy services — it adds no second copy engine:
 *
 *   Place -> Global : Place.locationId (Project Location) --A27 ProjectLocationSaveService-->
 *                     new Global scene template (new global identity)
 *   Global -> Place : GlobalSceneTemplate --A26 SceneTemplateCopyService--> new Project
 *                     Location, attached to a Place with provenance COPIED
 *
 * Frozen semantics:
 * - ONE-TIME, user-triggered copy. No automatic sync in either direction. After a copy
 *   the two sides are independent: editing or even deleting one never changes the other.
 * - No second Project Location truth: a Place only POINTS at a Project Location
 *   (Place.locationId + provenance). The Location comes from the A26 copy (it is the
 *   Project's own row with its own id, provenance in its metadata).
 * - No cross-database foreign key. The Global database is written ONLY by Place -> Global
 *   (through A27); the Project database is written ONLY by Global -> Place.
 * - Failure rollback: Global -> Place validates the Place side BEFORE copying, and if the
 *   Place write still fails after the Location copy, the freshly copied Location (and its
 *   cascaded anchors/presets) is removed again — no orphan Location is left behind.
 *   (The two databases cannot share a transaction; the Place -> Global side is atomic
 *   inside A27 and never touches the Project database.)
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { LocationRepository, PlaceService } from '@hairuibo/database';
import type {
  CopyGlobalToPlaceInput,
  CopyGlobalToPlaceResult,
  CopyPlaceToGlobalInput,
  CopyPlaceToGlobalResult,
} from '@hairuibo/shared-types';
import { ProjectLocationSaveService } from './project-location-save-service';
import { SceneTemplateCopyService } from './scene-template-copy-service';

export interface PlaceLocationCopyServiceDeps {
  /** Global database (template source / destination). */
  readonly globalDb: Database.Database;
  /** Project database (Places and Locations). */
  readonly projectDb: Database.Database;
}

export class PlaceLocationCopyService {
  private readonly projectDb: Database.Database;
  private readonly places: PlaceService;
  private readonly locations: LocationRepository;
  private readonly toGlobal: ProjectLocationSaveService;
  private readonly fromGlobal: SceneTemplateCopyService;

  constructor(deps: PlaceLocationCopyServiceDeps) {
    this.projectDb = deps.projectDb;
    this.places = new PlaceService(deps.projectDb);
    this.locations = new LocationRepository(deps.projectDb);
    this.toGlobal = new ProjectLocationSaveService({
      globalDb: deps.globalDb,
      projectDb: deps.projectDb,
    });
    this.fromGlobal = new SceneTemplateCopyService({
      globalDb: deps.globalDb,
      projectDb: deps.projectDb,
    });
  }

  // ==========================================================================
  // Place -> Global
  // ==========================================================================

  /**
   * Copy the Project Location linked to a Place into the Global database as a new
   * scene template. Reads the Project database only; nothing in the Project changes.
   */
  copyPlaceToGlobal(input: CopyPlaceToGlobalInput): CopyPlaceToGlobalResult {
    const place = this.places.getPlace(input.placeId, input.projectId);
    if (place.locationId === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_COPY_NO_LOCATION,
        `Place ${input.placeId} has no linked Location to copy`,
        { placeId: input.placeId },
      );
    }
    const location = this.locations.findById(place.locationId);
    if (location === null || location.projectId !== input.projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_LOCATION_NOT_FOUND,
        `Location ${place.locationId} of Place ${input.placeId} was not found in project ${input.projectId}`,
        { placeId: input.placeId, locationId: place.locationId },
      );
    }

    const saved = this.toGlobal.saveAsTemplate({
      projectId: input.projectId,
      locationId: place.locationId,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
    });

    return {
      placeId: place.id,
      locationId: place.locationId,
      globalEntryId: saved.entryId,
      templateId: saved.templateId,
      provenance: saved.provenance,
      anchorCount: saved.anchorCount,
      presetCount: saved.presetCount,
    };
  }

  // ==========================================================================
  // Global -> Place
  // ==========================================================================

  /**
   * Copy a Global scene template into the Project as a NEW Location and attach it to a
   * Place (a new Place, or an existing Place that has no Location yet). Reads the Global
   * database only; the Global template is never modified.
   */
  copyGlobalToPlace(input: CopyGlobalToPlaceInput): CopyGlobalToPlaceResult {
    const { projectId, worldMapId, templateId, target } = input;

    // 1. Validate the Place side first: fail before any side effect.
    let existingPlaceId: string | null = null;
    if (target.kind === 'EXISTING_PLACE') {
      const current = this.places.assertCanUpdate(target.placeId, projectId, {});
      if (current.worldMapId !== worldMapId) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_WORLD_MAP_MISMATCH,
          `Place ${target.placeId} is not on WorldMap ${worldMapId}`,
          { placeId: target.placeId, worldMapId },
        );
      }
      if (current.locationId !== null && target.replaceLink !== true) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.PLACE_COPY_ALREADY_LINKED,
          `Place ${target.placeId} already has a Location; pass replaceLink to re-point it`,
          { placeId: target.placeId, locationId: current.locationId },
        );
      }
      existingPlaceId = current.id;
    } else if (target.name !== undefined) {
      this.places.assertCanCreate({
        projectId,
        worldMapId,
        name: target.name,
        ...(target.type !== undefined ? { type: target.type } : {}),
        ...(target.position !== undefined ? { position: target.position } : {}),
        ...(target.regionId !== undefined ? { regionId: target.regionId } : {}),
        ...(target.description !== undefined ? { description: target.description } : {}),
      });
    } else {
      this.places.listPlaces(worldMapId, projectId); // at least: the map exists in this project
    }

    // 2. Copy the template into a NEW Project Location (A26, atomic on its own).
    const copy = this.fromGlobal.copyToProject(templateId, projectId);

    // 3. Attach it to the Place; on failure remove the new Location again.
    try {
      let placeId: string;
      let placeCreated = false;
      if (existingPlaceId !== null) {
        placeId = this.places.updatePlace(existingPlaceId, projectId, {
          locationId: copy.locationId,
          locationProvenance: 'COPIED',
        }).id;
      } else {
        const t = target as Extract<typeof target, { kind: 'NEW_PLACE' }>;
        const location = this.locations.findById(copy.locationId);
        placeId = this.places.createPlace({
          projectId,
          worldMapId,
          name: t.name ?? location?.name ?? 'Copied location',
          ...(t.type !== undefined ? { type: t.type } : {}),
          ...(t.position !== undefined ? { position: t.position } : {}),
          ...(t.regionId !== undefined ? { regionId: t.regionId } : {}),
          ...(t.description !== undefined ? { description: t.description } : {}),
          locationId: copy.locationId,
          locationProvenance: 'COPIED',
        }).id;
        placeCreated = true;
      }
      return {
        placeId,
        placeCreated,
        locationId: copy.locationId,
        provenance: copy.provenance,
        anchorCount: copy.anchorCount,
        presetCount: copy.presetCount,
        ...(copy.referenceAssetCount !== undefined
          ? { referenceAssetCount: copy.referenceAssetCount }
          : {}),
        ...(copy.unresolvedReferenceAssetCount !== undefined
          ? { unresolvedReferenceAssetCount: copy.unresolvedReferenceAssetCount }
          : {}),
      };
    } catch (error) {
      this.discardLocation(copy.locationId, projectId);
      if (error instanceof HairuiboError) throw error;
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.PLACE_COPY_FAILED,
        `Attaching the copied Location to the Place failed and the copy was removed: ${error instanceof Error ? error.message : String(error)}`,
        { templateId, worldMapId },
      );
    }
  }

  /** Remove a freshly copied Location (anchors/presets cascade). Compensation for a failed attach. */
  private discardLocation(locationId: string, projectId: string): void {
    this.projectDb
      .prepare('DELETE FROM t_location WHERE id = ? AND project_id = ?')
      .run(locationId, projectId);
  }
}

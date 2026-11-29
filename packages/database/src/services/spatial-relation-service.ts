/**
 * SpatialRelation Service — M08-B01
 *
 * Business logic layer for SpatialRelation CRUD operations.
 * Wraps SpatialRelationRepository with project-scoped access control,
 * WorldMap FK validation, source/target area validation, and self-reference guard.
 *
 * All methods require projectId for FK safety:
 * - Create: validates worldMapId, sourceAreaId, targetAreaId exist and belong to same project
 * - Create: prevents self-reference (sourceAreaId !== targetAreaId)
 * - Read: projectId scope check
 * - Update/Delete: projectId scope check
 */

import {
  SpatialRelationRepository,
  type SpatialRelationRow,
} from '../repositories/spatial-relation-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import type {
  CreateSpatialRelationInput,
  UpdateSpatialRelationInput,
} from '@hairuibo/shared-types';
import {
  validateSpatialRelationCreateInput,
  validateSpatialRelationUpdateInput,
} from '@hairuibo/shared-types';
import {
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';

/** Map validation field path to field-specific error code */
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field === 'direction') return WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_DIRECTION_INVALID;
  if (field === 'distance') return WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_DISTANCE_INVALID;
  return WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_DIRECTION_INVALID;
}

/** Dependencies for SpatialRelationService (DI for tests and composition root) */
export interface SpatialRelationServiceDeps {
  readonly worldMapRepo: WorldMapRepository;
  readonly spatialAreaRepo: SpatialAreaRepository;
  readonly spatialRelationRepo: SpatialRelationRepository;
}

/**
 * SpatialRelation Service
 *
 * Provides project-scoped business operations for SpatialRelation entities.
 * Enforces project boundaries, WorldMap/Area FK validation, and self-reference guard.
 */
export class SpatialRelationService {
  private readonly spatialRelationRepo: SpatialRelationRepository;
  private readonly spatialAreaRepo: SpatialAreaRepository;
  private readonly worldMapRepo: WorldMapRepository;

  constructor(deps: SpatialRelationServiceDeps) {
    this.worldMapRepo = deps.worldMapRepo;
    this.spatialAreaRepo = deps.spatialAreaRepo;
    this.spatialRelationRepo = deps.spatialRelationRepo;
  }

  // ---- CRUD ----

  /** Create a new spatial relation with validation, FK checks, and self-reference guard */
  createSpatialRelation(input: CreateSpatialRelationInput): SpatialRelationRow {
    const { projectId, worldMapId, sourceAreaId, targetAreaId } = input;

    // Self-reference guard: sourceAreaId !== targetAreaId
    if (sourceAreaId === targetAreaId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_SELF_REFERENCE,
        `SpatialRelation cannot reference itself: sourceAreaId and targetAreaId are the same (${sourceAreaId})`,
        { sourceAreaId, targetAreaId },
      );
    }

    // Validate WorldMap exists and belongs to the same project
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_WORLD_MAP_MISMATCH,
        `WorldMap not found or does not belong to project: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }

    // Validate source area exists and belongs to the same project
    const sourceArea = this.spatialAreaRepo.findByIdAndProject(sourceAreaId, projectId);
    if (sourceArea === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_SOURCE_NOT_FOUND,
        `Source SpatialArea not found: ${sourceAreaId}`,
        { sourceAreaId, projectId },
      );
    }

    // Validate target area exists and belongs to the same project
    const targetArea = this.spatialAreaRepo.findByIdAndProject(targetAreaId, projectId);
    if (targetArea === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_TARGET_NOT_FOUND,
        `Target SpatialArea not found: ${targetAreaId}`,
        { targetAreaId, projectId },
      );
    }

    // Validate both areas belong to the same WorldMap
    if (sourceArea.worldMapId !== worldMapId || targetArea.worldMapId !== worldMapId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_WORLD_MAP_MISMATCH,
        `Source or target area does not belong to WorldMap ${worldMapId}`,
        { sourceAreaId, targetAreaId, worldMapId },
      );
    }

    const validationResult = validateSpatialRelationCreateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_DIRECTION_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialRelation input: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    return this.spatialRelationRepo.create(input);
  }

  /** Get a spatial relation by ID, verifying project ownership */
  getSpatialRelation(id: string, projectId: string): SpatialRelationRow {
    const relation = this.spatialRelationRepo.findByIdAndProject(id, projectId);
    if (relation === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_NOT_FOUND,
        `SpatialRelation not found: ${id}`,
        { id, projectId },
      );
    }
    return relation;
  }

  /** List spatial relations for a world map within a project */
  listSpatialRelationsByWorldMap(worldMapId: string, projectId: string): SpatialRelationRow[] {
    return this.spatialRelationRepo.findByWorldMapId(worldMapId, projectId);
  }

  /** List relations where the given area is the source */
  listRelationsBySourceArea(sourceAreaId: string, projectId: string): SpatialRelationRow[] {
    return this.spatialRelationRepo.findBySourceAreaId(sourceAreaId, projectId);
  }

  /** List relations where the given area is the target */
  listRelationsByTargetArea(targetAreaId: string, projectId: string): SpatialRelationRow[] {
    return this.spatialRelationRepo.findByTargetAreaId(targetAreaId, projectId);
  }

  /** List all spatial relations for a project */
  listSpatialRelationsByProject(projectId: string): SpatialRelationRow[] {
    return this.spatialRelationRepo.findByProjectId(projectId);
  }

  /** Update a spatial relation, verifying project ownership */
  updateSpatialRelation(
    id: string,
    projectId: string,
    input: UpdateSpatialRelationInput,
  ): SpatialRelationRow {
    const existing = this.spatialRelationRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_NOT_FOUND,
        `SpatialRelation not found: ${id}`,
        { id, projectId },
      );
    }

    const validationResult = validateSpatialRelationUpdateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_DIRECTION_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialRelation update: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    return this.spatialRelationRepo.update(id, input);
  }

  /** Soft-delete a spatial relation, verifying project ownership */
  deleteSpatialRelation(id: string, projectId: string): void {
    const existing = this.spatialRelationRepo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_NOT_FOUND,
        `SpatialRelation not found: ${id}`,
        { id, projectId },
      );
    }
    this.spatialRelationRepo.softDelete(id);
  }

  /** Restore a soft-deleted spatial relation */
  restoreSpatialRelation(id: string, projectId: string): void {
    const existing = this.spatialRelationRepo.findById(id, true);
    if (existing === null || existing.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_NOT_FOUND,
        `SpatialRelation not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.deletedAt === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SPATIAL_RELATION_ALREADY_DELETED,
        `SpatialRelation is not deleted: ${id}`,
        { id },
      );
    }
    this.spatialRelationRepo.restore(id);
  }
}

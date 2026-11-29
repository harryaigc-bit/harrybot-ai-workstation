/**
 * Terrain Editing Service — M08-B08
 *
 * Business logic layer for Terrain Edit Region, Edit Operations,
 * Region Semantics, and Elevation Mapping.
 *
 * Operations:
 * - Edit Region CRUD (create/read/list/update/delete)
 * - Edit Operation CRUD with parameter validation
 * - Region Semantics CRUD with type validation
 * - Elevation Mapping get/set with validation
 * - Editable Terrain State query (B09 handoff)
 *
 * Design:
 * - Transactional: multi-table writes are atomic
 * - Project-scoped: all methods require projectId for FK safety
 * - B07 base terrain remains IMMUTABLE
 * - ElevationMapping required before meter-based ops on heightmap
 * - Deterministic: same base + same ordered ops = same result
 *
 * BOUNDARY: No mesh mutation, no renderer, no Undo/Redo, no B09 entities.
 */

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

// ---- Service ----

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

  // ---- Terrain Guard ----

  /** Require terrain exists in project and is NORMALIZED */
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

  // ---- Elevation Mapping ----

  /** Get elevation mapping for a terrain */
  getElevationMapping(terrainId: string, projectId: string): ElevationMapping | null {
    const terrain = this.requireNormalizedTerrain(terrainId, projectId);
    return terrain.elevationMapping;
  }

  /** Set elevation mapping for a terrain */
  setElevationMapping(terrainId: string, projectId: string, mapping: ElevationMapping): TerrainRow {
    this.requireNormalizedTerrain(terrainId, projectId);

    // Validate mapping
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

  /** Remove elevation mapping for a terrain */
  removeElevationMapping(terrainId: string, projectId: string): TerrainRow {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.terrainRepo.update(terrainId, {
      elevationMappingJson: null,
    });
  }

  // ---- Edit Region CRUD ----

  /** Create an edit region for a terrain */
  createEditRegion(input: CreateTerrainEditRegionInput): TerrainEditRegionRow {
    this.requireNormalizedTerrain(input.terrainId, input.projectId);

    // Validate input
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

  /** Get an edit region by ID within a project */
  getEditRegion(regionId: string, projectId: string): TerrainEditRegionRow | null {
    return this.regionRepo.findByIdAndProject(regionId, projectId);
  }

  /** List all edit regions for a terrain */
  listEditRegions(terrainId: string, projectId: string): readonly TerrainEditRegionRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.regionRepo.findByTerrainId(terrainId, projectId);
  }

  /** Update an edit region */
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

  /** Delete an edit region and its operations/semantics */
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
      // Delete operations for this region
      this.operationRepo.deleteByRegionId(regionId);
      // Delete semantics for this region
      this.semanticsRepo.deleteByRegionId(regionId);
      // Soft-delete the region
      this.regionRepo.softDelete(regionId);
    })();
  }

  /**
   * Restore a soft-deleted edit region (same id). Intended for Undo/Redo of a
   * region creation; operations/semantics removed by deleteEditRegion are NOT restored.
   */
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

  // ---- Edit Operation CRUD ----

  /** Create an edit operation */
  createEditOperation(input: CreateTerrainEditOperationInput): TerrainEditOperationRow {
    const { projectId, terrainId, regionId, operationType, parametersJson } = input;
    this.requireNormalizedTerrain(terrainId, projectId);

    // Validate region if specified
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

    // Validate operation type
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

    // Validate parameters
    const paramError = validateOperationParameters(operationType, parametersJson);
    if (paramError !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID,
        `Invalid parameters for ${operationType}: ${paramError}`,
        { operationType, error: paramError },
      );
    }

    // Check elevation mapping requirement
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

    // Validate input structure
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

  /** Get an edit operation by ID within a project */
  getEditOperation(operationId: string, projectId: string): TerrainEditOperationRow | null {
    return this.operationRepo.findByIdAndProject(operationId, projectId);
  }

  /** List all edit operations for a terrain */
  listEditOperations(terrainId: string, projectId: string): readonly TerrainEditOperationRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.operationRepo.findByTerrainId(terrainId, projectId);
  }

  /** List enabled edit operations for a terrain (for state computation) */
  listEnabledEditOperations(
    terrainId: string,
    projectId: string,
  ): readonly TerrainEditOperationRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.operationRepo.findEnabledByTerrainId(terrainId, projectId);
  }

  /** Update an edit operation */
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

    // If changing operation type or parameters, re-validate
    const newType = input.operationType ?? existing.operationType;
    const newParams = input.parametersJson ?? existing.parametersJson;

    // Validate parameters for new type
    const paramError = validateOperationParameters(newType, newParams);
    if (paramError !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_OPERATION_PARAMETERS_INVALID,
        `Invalid parameters for ${newType}: ${paramError}`,
        { operationType: newType, error: paramError },
      );
    }

    // Check elevation mapping if changing to a type that requires it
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

    // If changing region, validate it belongs to the same terrain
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

  /** Delete an edit operation (soft delete) */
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

  // ---- Region Semantics CRUD ----

  /** Create or replace semantics for a region */
  createRegionSemantics(input: CreateTerrainRegionSemanticsInput): TerrainRegionSemanticsRow {
    const { projectId, terrainId, regionId } = input;
    this.requireNormalizedTerrain(terrainId, projectId);

    // Validate region exists and belongs to terrain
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

    // Check if semantics already exist for this region
    const existing = this.semanticsRepo.findByRegionId(regionId);
    if (existing !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_REGION_SEMANTICS_INVALID,
        `Semantics already exist for region ${regionId}. Use updateRegionSemantics instead.`,
        { regionId },
      );
    }

    // Validate input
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

  /** Get semantics for a region */
  getRegionSemantics(regionId: string, projectId: string): TerrainRegionSemanticsRow | null {
    return this.semanticsRepo.findByRegionIdAndProject(regionId, projectId);
  }

  /** List all semantics for a terrain */
  listRegionSemantics(terrainId: string, projectId: string): readonly TerrainRegionSemanticsRow[] {
    this.requireNormalizedTerrain(terrainId, projectId);
    return this.semanticsRepo.findByTerrainId(terrainId, projectId);
  }

  /** Update semantics for a region */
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

  /** Delete semantics for a region */
  deleteRegionSemantics(regionId: string, projectId: string): void {
    const existing = this.semanticsRepo.findByRegionIdAndProject(regionId, projectId);
    if (existing === null) {
      return; // Idempotent
    }
    this.semanticsRepo.deleteByRegionId(regionId);
  }

  // ---- Editable Terrain State (B09 Handoff) ----

  /**
   * Get the complete editable terrain state.
   * This is the stable query interface for B09 consumption.
   *
   * Returns:
   * - B07 base terrain info (immutable)
   * - B08 elevation mapping
   * - B08 edit regions
   * - B08 edit operations (ordered, enabled only)
   * - B08 region semantics
   *
   * No mesh generation, no derived data.
   */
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

  // ---- Delete Semantics (B08 Lifecycle Support) ----

  /** Delete all B08 data for a terrain (for lifecycle contributors) */
  deleteTerrainEditData(terrainId: string, projectId: string): void {
    this.db.transaction(() => {
      // Delete semantics for all regions of this terrain
      const regions = this.regionRepo.findByTerrainId(terrainId, projectId);
      for (const region of regions) {
        this.semanticsRepo.deleteByRegionId(region.id);
      }
      // Delete operations for this terrain
      this.operationRepo.deleteByTerrainId(terrainId);
      // Soft-delete all regions
      for (const region of regions) {
        this.regionRepo.softDelete(region.id);
      }
    })();
  }
}

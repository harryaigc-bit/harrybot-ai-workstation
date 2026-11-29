/**
 * WorldMap Service — M08-B01
 *
 * Business logic layer for WorldMap CRUD operations.
 * Wraps WorldMapRepository with project-scoped access control,
 * status validation, and hierarchy guard (has-regions check).
 *
 * All methods require projectId for FK safety:
 * - Create: projectId from input
 * - Read: projectId scope check (WORLD_MAP_PROJECT_MISMATCH on cross-project access)
 * - Update/Delete: projectId scope check
 * - Status transitions: DRAFT → ACTIVE → ARCHIVED
 */

import type Database from 'better-sqlite3';
import {
  WorldMapRepository,
  type WorldMapRow,
  type FindWorldMapsByProjectOptions,
  type FindWorldMapsByProjectResult,
} from '../repositories/world-map-repository';
import type {
  CreateWorldMapInput,
  UpdateWorldMapInput,
  WorldMapStatus,
} from '@hairuibo/shared-types';
import { validateWorldMapCreateInput, validateWorldMapUpdateInput } from '@hairuibo/shared-types';
import {
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';

/** Map validation field path to field-specific error code */
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field === 'extent' || field.startsWith('extent.'))
    return WORLD_MAP_ERROR_CODES.WORLD_MAP_EXTENT_INVALID;
  if (field === 'coordSystem') return WORLD_MAP_ERROR_CODES.WORLD_MAP_COORD_SYSTEM_INVALID;
  if (field === 'status') return WORLD_MAP_ERROR_CODES.WORLD_MAP_STATUS_INVALID;
  if (
    field === 'scale' ||
    field.startsWith('scale.') ||
    field === 'metersPerUnit' ||
    field === 'unit'
  )
    return WORLD_MAP_ERROR_CODES.WORLD_MAP_SCALE_INVALID;
  return WORLD_MAP_ERROR_CODES.WORLD_MAP_EXTENT_INVALID;
}

/**
 * WorldMap Service
 *
 * Provides project-scoped business operations for WorldMap entities.
 * Enforces project boundaries, status validation, and hierarchy guards.
 */
export class WorldMapService {
  private readonly repo: WorldMapRepository;

  constructor(db: Database.Database) {
    this.repo = new WorldMapRepository(db);
  }

  // ---- CRUD ----

  /** Create a new world map with validation */
  createWorldMap(input: CreateWorldMapInput): WorldMapRow {
    const validationResult = validateWorldMapCreateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.WORLD_MAP_EXTENT_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid WorldMap input: ${messages}`, {
        errors: validationResult.errors,
      });
    }
    return this.repo.create(input);
  }

  /** Get a world map by ID, verifying project ownership */
  getWorldMap(id: string, projectId: string): WorldMapRow {
    const worldMap = this.repo.findByIdAndProject(id, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${id}`,
        { id, projectId },
      );
    }
    return worldMap;
  }

  /** List world maps for a project with optional filtering and pagination */
  listWorldMaps(
    projectId: string,
    options?: FindWorldMapsByProjectOptions,
  ): FindWorldMapsByProjectResult {
    return this.repo.findByProjectId(projectId, options);
  }

  /** Update a world map, verifying project ownership */
  updateWorldMap(id: string, projectId: string, input: UpdateWorldMapInput): WorldMapRow {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${id}`,
        { id, projectId },
      );
    }

    const validationResult = validateWorldMapUpdateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : WORLD_MAP_ERROR_CODES.WORLD_MAP_EXTENT_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid WorldMap update: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    return this.repo.update(id, input);
  }

  /** Soft-delete a world map, verifying project ownership and no remaining regions */
  deleteWorldMap(id: string, projectId: string): void {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${id}`,
        { id, projectId },
      );
    }
    // Hierarchy guard: cannot delete a world map that still has regions
    const regionCount = this.repo.countRegionsByWorldMapId(id);
    if (regionCount > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_HAS_REGIONS,
        `WorldMap has ${regionCount} region(s) and cannot be deleted`,
        { id, regionCount },
      );
    }
    this.repo.softDelete(id);
  }

  /** Restore a soft-deleted world map */
  restoreWorldMap(id: string, projectId: string): void {
    const existing = this.repo.findByIdAndProject(id, projectId, true);
    if (existing === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.deletedAt === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_ALREADY_DELETED,
        `WorldMap is not deleted: ${id}`,
        { id },
      );
    }
    this.repo.restore(id);
  }

  // ---- Queries ----

  /** Find world maps by status within a project */
  findByStatus(projectId: string, status: WorldMapStatus): WorldMapRow[] {
    return this.repo.findByStatus(projectId, status);
  }
}

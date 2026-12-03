/**
 * Location Service — M08-A20
 *
 * Business logic layer for Location CRUD operations.
 * Wraps LocationRepository with project-scoped access control,
 * status validation, and error mapping.
 *
 * All methods require projectId for FK safety:
 * - Create: projectId from input
 * - Read: projectId scope check (LOCATION_PROJECT_MISMATCH on cross-project access)
 * - Update/Delete: projectId scope check
 * - Archive/Restore: status transition validation
 * - Reorder: projectId-scoped batch operation
 */

import type Database from 'better-sqlite3';
import {
  LocationRepository,
  type LocationRow,
  type FindByProjectOptions,
  type FindByProjectResult,
} from '../repositories/location-repository';
import type {
  CreateLocationInput,
  UpdateLocationInput,
  LocationArchiveStatus,
} from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';

/**
 * Location Service
 *
 * Provides project-scoped business operations for Location entities.
 * Enforces project boundaries and lifecycle validation.
 */
export class LocationService {
  private readonly repo: LocationRepository;

  constructor(private readonly db: Database.Database) {
    this.repo = new LocationRepository(db);
  }

  // ---- CRUD ----

  /** Create a new location within a project */
  createLocation(input: CreateLocationInput): LocationRow {
    return this.repo.create(input);
  }

  /** Get a location by ID, verifying project ownership */
  getLocation(id: string, projectId: string): LocationRow {
    const location = this.repo.findByIdAndProject(id, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id, projectId },
      );
    }
    return location;
  }

  /** List locations for a project with optional filtering and pagination */
  listLocations(projectId: string, options?: FindByProjectOptions): FindByProjectResult {
    return this.repo.findByProjectId(projectId, options);
  }

  /** Update a location, verifying project ownership */
  updateLocation(id: string, projectId: string, input: UpdateLocationInput): LocationRow {
    // Verify project ownership before update
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id, projectId },
      );
    }
    return this.repo.update(id, input);
  }

  /** Soft-delete a location, verifying project ownership */
  deleteLocation(id: string, projectId: string): void {
    const references = this.getDeleteReferences(id, projectId);
    if (references.length) {
      throw new HairuiboError(LOCATION_ERROR_CODES.LOCATION_DELETE_GUARD_BLOCKED, '场景地点仍被使用，不能删除。');
    }
    this.repo.softDelete(id);
  }

  // ---- Lifecycle ----

  getDeleteReferences(id: string, projectId: string): { sourceId: string; description: string }[] {
    this.getLocation(id, projectId);
    return this.db.prepare(
      "SELECT id AS sourceId, COALESCE(title, '未命名场次') AS description FROM t_story_scene WHERE project_id = ? AND location_id = ? AND deleted_at IS NULL",
    ).all(projectId, id) as { sourceId: string; description: string }[];
  }

  /** Archive a location, verifying project ownership and current status */
  archiveLocation(id: string, projectId: string): LocationRow {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.archiveStatus === 'ARCHIVED') {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_ARCHIVE_STATUS_INVALID,
        `Location is already archived: ${id}`,
        { id, currentStatus: existing.archiveStatus },
      );
    }
    return this.repo.archive(id);
  }

  /** Restore a location from archive, verifying project ownership and current status */
  restoreLocation(id: string, projectId: string): LocationRow {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.archiveStatus === 'ACTIVE') {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_ARCHIVE_STATUS_INVALID,
        `Location is already active: ${id}`,
        { id, currentStatus: existing.archiveStatus },
      );
    }
    return this.repo.restoreFromArchive(id);
  }

  /** List locations by archive status within a project */
  listByArchiveStatus(projectId: string, archiveStatus: LocationArchiveStatus): LocationRow[] {
    return this.repo.findByArchiveStatus(projectId, archiveStatus);
  }

  // ---- Ordering ----

  /** Reorder locations within a project */
  reorderLocations(projectId: string, orderedIds: readonly string[]): void {
    this.repo.reorder(projectId, orderedIds);
  }
}

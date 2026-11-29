/**
 * SpatialAnchor Service — M08-A22
 *
 * Business logic layer for SpatialAnchor CRUD operations.
 * Wraps SpatialAnchorRepository with project-scoped access control,
 * location validation, and A22 schema validation.
 *
 * A22 Key Design:
 * - Location-centric: SpatialAnchor belongs to Location, NOT to Scene
 * - Location must exist and belong to the same project
 * - All operations are project-scoped (no cross-project access)
 * - A21 Port/Adapter architecture preserved: no direct SQL on Story tables
 * - Soft delete via deletedAt (BaseEntity convention)
 * - Validation delegated to shared-types validator (Single Validation Truth)
 *
 * A22 Integration Boundary:
 * - Uses LocationRepository (from database layer) for location validation
 * - Uses shared-types validator for input validation (Single Validation Truth)
 * - Uses AssetExistenceChecker port for M04 Asset existence (no second Asset truth)
 * - DI constructor: SpatialAnchorServiceDeps must be injected by composition root
 * - Tests inject mock dependencies
 */

import {
  SpatialAnchorRepository,
  type SpatialAnchorRow,
} from '../repositories/spatial-anchor-repository';
import { LocationRepository } from '../repositories/location-repository';
import type { CreateSpatialAnchorInput, UpdateSpatialAnchorInput } from '@hairuibo/shared-types';
import {
  validateSpatialAnchorCreateInput,
  validateSpatialAnchorUpdateInput,
} from '@hairuibo/shared-types';
// A22 FINAL SEAL: Validator moved to @hairuibo/shared-types to break
// database -> location-core -> database cycle.
// Both database and location-core import from shared-types = Single Validation Truth.

import { HairuiboError, LOCATION_ERROR_CODES, type HairuiboErrorCode } from '@hairuibo/error-codes';

/** Map validation field path to field-specific error code */
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field.startsWith('position.')) return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_POSITION_INVALID;
  if (field.startsWith('orientation.'))
    return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ORIENTATION_INVALID;
  if (field.startsWith('dimensions.'))
    return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_DIMENSIONS_INVALID;
  if (field === 'assetRef') return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID;
  return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_TYPE_INVALID;
}

/**
 * Port for M04 Asset existence verification.
 * Implemented by composition root via AssetRepository from @hairuibo/asset-core.
 * A22 does NOT create a second Asset truth — it reuses M04's existing lookup.
 *
 * A22 ABSOLUTE FINAL: This checker is MANDATORY when assetRef is present.
 * If assetRef is provided but checker is not configured, the operation is REJECTED.
 * No graceful bypass, no silent skip, no string-format-only validation.
 */
export interface AssetExistenceChecker {
  /**
   * Verify asset exists and is accessible in the project.
   * @returns null if valid, or a reason string if invalid ('NOT_FOUND' | 'DELETED' | 'UNRESOLVABLE')
   */
  verifyAssetRef(assetRef: string, projectId: string): string | null;
}

/** Dependencies for SpatialAnchorService (DI for tests and composition root) */
export interface SpatialAnchorServiceDeps {
  readonly locationRepo: LocationRepository;
  readonly repo: SpatialAnchorRepository;
  readonly assetChecker?: AssetExistenceChecker;
}

/**
 * SpatialAnchor Service
 *
 * Provides project-scoped business operations for SpatialAnchor entities.
 * Enforces project boundaries, location validation, and schema constraints.
 */
export class SpatialAnchorService {
  private readonly repo: SpatialAnchorRepository;
  private readonly locationRepo: LocationRepository;
  private readonly assetChecker?: AssetExistenceChecker;

  constructor(deps: SpatialAnchorServiceDeps) {
    this.locationRepo = deps.locationRepo;
    this.repo = deps.repo;
    this.assetChecker = deps.assetChecker;
  }

  // ---- CRUD ----

  /** Create a new SpatialAnchor with full validation */
  createAnchor(input: CreateSpatialAnchorInput): SpatialAnchorRow {
    const { projectId, locationId } = input;

    // Validate input schema
    const validationResult = validateSpatialAnchorCreateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : LOCATION_ERROR_CODES.SPATIAL_ANCHOR_TYPE_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialAnchor input: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    // Validate location exists and belongs to project
    this.validateLocationProject(locationId, projectId);

    // A22 ABSOLUTE FINAL: M04 Asset existence validation is MANDATORY when assetRef present
    // No graceful bypass — if assetRef is provided, checker MUST be configured
    if (input.assetRef) {
      if (!this.assetChecker) {
        throw new HairuiboError(
          LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID,
          `Asset reference provided but AssetExistenceChecker not configured: ${input.assetRef}`,
          { assetRef: input.assetRef, reason: 'CHECKER_NOT_CONFIGURED' },
        );
      }
      const reason = this.assetChecker.verifyAssetRef(input.assetRef, projectId);
      if (reason !== null) {
        throw new HairuiboError(
          LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID,
          `Asset reference invalid: ${input.assetRef} (${reason})`,
          { assetRef: input.assetRef, reason },
        );
      }
    }

    return this.repo.create(input);
  }

  /** Get a SpatialAnchor by ID, verifying project ownership */
  getAnchor(id: string, projectId: string): SpatialAnchorRow {
    const anchor = this.repo.findByIdAndProject(id, projectId);
    if (anchor === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_NOT_FOUND,
        `SpatialAnchor not found: ${id}`,
        { id, projectId },
      );
    }
    return anchor;
  }

  /** Get all anchors for a location within a project */
  listByLocation(locationId: string, projectId: string): SpatialAnchorRow[] {
    // Validate location exists and belongs to project
    this.validateLocationProject(locationId, projectId);
    return this.repo.findByLocationId(locationId, projectId);
  }

  /** Get all anchors for a project */
  listByProject(projectId: string): SpatialAnchorRow[] {
    return this.repo.findByProjectId(projectId);
  }

  /** Update a SpatialAnchor, verifying project ownership */
  updateAnchor(id: string, projectId: string, input: UpdateSpatialAnchorInput): SpatialAnchorRow {
    // Verify project ownership
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_NOT_FOUND,
        `SpatialAnchor not found: ${id}`,
        { id, projectId },
      );
    }

    // Validate update input schema
    const validationResult = validateSpatialAnchorUpdateInput(input);
    if (!validationResult.valid) {
      const firstError = validationResult.errors[0];
      const errorCode = firstError
        ? fieldToErrorCode(firstError.field)
        : LOCATION_ERROR_CODES.SPATIAL_ANCHOR_TYPE_INVALID;
      const messages = validationResult.errors.map((e) => `${e.field}: ${e.message}`).join('; ');
      throw new HairuiboError(errorCode, `Invalid SpatialAnchor update: ${messages}`, {
        errors: validationResult.errors,
      });
    }

    // A22 ABSOLUTE FINAL: M04 Asset existence validation is MANDATORY when assetRef present
    // No graceful bypass — if assetRef is provided, checker MUST be configured
    if (input.assetRef) {
      if (!this.assetChecker) {
        throw new HairuiboError(
          LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID,
          `Asset reference provided but AssetExistenceChecker not configured: ${input.assetRef}`,
          { assetRef: input.assetRef, reason: 'CHECKER_NOT_CONFIGURED' },
        );
      }
      const reason = this.assetChecker.verifyAssetRef(input.assetRef, projectId);
      if (reason !== null) {
        throw new HairuiboError(
          LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID,
          `Asset reference invalid: ${input.assetRef} (${reason})`,
          { assetRef: input.assetRef, reason },
        );
      }
    }

    return this.repo.update(id, input);
  }

  /** Soft-delete a SpatialAnchor, verifying project ownership */
  deleteAnchor(id: string, projectId: string): void {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_NOT_FOUND,
        `SpatialAnchor not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.deletedAt !== null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ALREADY_DELETED,
        `SpatialAnchor already deleted: ${id}`,
        { id, projectId },
      );
    }
    this.repo.softDelete(id);
  }

  /** Restore a soft-deleted SpatialAnchor, verifying project ownership */
  restoreAnchor(id: string, projectId: string): void {
    // Check including deleted records
    const existing = this.repo.findById(id, true);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_NOT_FOUND,
        `SpatialAnchor not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.projectId !== projectId) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_LOCATION_MISMATCH,
        `SpatialAnchor ${id} does not belong to project ${projectId}`,
        { id, expectedProjectId: projectId, actualProjectId: existing.projectId },
      );
    }
    this.repo.restore(id);
  }

  // ---- Validation helpers ----

  /** Validate that a Location exists and belongs to the specified project */
  validateLocationProject(locationId: string, projectId: string): void {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_LOCATION_MISMATCH,
        `Location not found or does not belong to project: ${locationId}`,
        { locationId, projectId },
      );
    }
  }
}

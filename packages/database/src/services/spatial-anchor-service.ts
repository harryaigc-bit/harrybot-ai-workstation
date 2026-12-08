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
import { HairuiboError, LOCATION_ERROR_CODES, type HairuiboErrorCode } from '@hairuibo/error-codes';
function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field.startsWith('position.')) return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_POSITION_INVALID;
  if (field.startsWith('orientation.'))
    return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ORIENTATION_INVALID;
  if (field.startsWith('dimensions.'))
    return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_DIMENSIONS_INVALID;
  if (field === 'assetRef') return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_ASSET_REF_INVALID;
  return LOCATION_ERROR_CODES.SPATIAL_ANCHOR_TYPE_INVALID;
}
export interface AssetExistenceChecker {
  verifyAssetRef(assetRef: string, projectId: string): string | null;
}
export interface SpatialAnchorServiceDeps {
  readonly locationRepo: LocationRepository;
  readonly repo: SpatialAnchorRepository;
  readonly assetChecker?: AssetExistenceChecker;
}
export class SpatialAnchorService {
  private readonly repo: SpatialAnchorRepository;
  private readonly locationRepo: LocationRepository;
  private readonly assetChecker?: AssetExistenceChecker;
  constructor(deps: SpatialAnchorServiceDeps) {
    this.locationRepo = deps.locationRepo;
    this.repo = deps.repo;
    this.assetChecker = deps.assetChecker;
  }
  createAnchor(input: CreateSpatialAnchorInput): SpatialAnchorRow {
    const { projectId, locationId } = input;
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
    this.validateLocationProject(locationId, projectId);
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
  listByLocation(locationId: string, projectId: string): SpatialAnchorRow[] {
    this.validateLocationProject(locationId, projectId);
    return this.repo.findByLocationId(locationId, projectId);
  }
  listByProject(projectId: string): SpatialAnchorRow[] {
    return this.repo.findByProjectId(projectId);
  }
  updateAnchor(id: string, projectId: string, input: UpdateSpatialAnchorInput): SpatialAnchorRow {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SPATIAL_ANCHOR_NOT_FOUND,
        `SpatialAnchor not found: ${id}`,
        { id, projectId },
      );
    }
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
  restoreAnchor(id: string, projectId: string): void {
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

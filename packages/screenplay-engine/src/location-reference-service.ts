/**
 * Location Reference Service (M08-A29)
 *
 * Manages ScriptReference.LOCATION integration with Project Location entities.
 * Provides LOCATION-specific validation using LocationRepository from @hairuibo/database.
 *
 * Architecture:
 * - Uses LocationRepository for truth — never copies Location data into ScriptReference
 * - entityId stores Location.id (stable identity), displayText is display-only
 * - Validates: exists → project match → not deleted → not archived (for new bindings)
 * - Uses LOCATION error codes for proper error semantics
 * - No implicit sync with Scene.locationId (A28)
 *
 * Rules:
 * - Location rename does NOT break entityId (entityId is stable)
 * - displayText is NOT identity — never use it for lookup
 * - No automatic name→ID resolution for legacy data
 * - Deleted locations reject new bindings; existing references become unresolved
 * - Archived locations reject new bindings per A29 contract
 * - Cross-project location references are rejected
 * - Global SceneTemplate / DatabaseEntry IDs are rejected as entityId
 */

import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import { LocationRepository, type LocationRow } from '@hairuibo/database';
import { ScriptReferenceRepository } from './script-reference-repository';
import type { ScriptReference } from './types';

// ============================================================================
// Types
// ============================================================================

/** Result of validating a location for reference binding */
export interface LocationReferenceValidationResult {
  readonly valid: boolean;
  readonly reason?:
    'LOCATION_NOT_FOUND' | 'LOCATION_CROSS_PROJECT' | 'LOCATION_DELETED' | 'LOCATION_ARCHIVED';
  readonly location?: LocationRow;
}

/** Preview of a location for reference resolution */
export interface LocationPreview {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly indoorOutdoor: string;
  readonly archiveStatus: string;
}

/** Candidate location for search results */
export interface LocationSearchCandidate {
  readonly entityId: string;
  readonly entityType: 'LOCATION';
  readonly displayText: string;
  readonly preview: LocationPreview;
}

// ============================================================================
// Service
// ============================================================================

export class LocationReferenceService {
  private readonly locationRepo: LocationRepository;
  private readonly referenceRepo: ScriptReferenceRepository;

  constructor(
    db: Database.Database,
    private readonly logger: ILogger,
  ) {
    this.locationRepo = new LocationRepository(db);
    this.referenceRepo = new ScriptReferenceRepository(db);
  }

  // ========================================================================
  // Validation
  // ========================================================================

  /**
   * Validate that a location can be referenced in a script reference.
   *
   * Validation order:
   * 1. Location exists (findById with includeDeleted=true to differentiate not-found vs deleted)
   * 2. Location belongs to the specified project
   * 3. Location is not soft-deleted
   * 4. Location is not archived (archived locations reject new bindings)
   *
   * Returns validation result with reason and location data if valid.
   */
  validateLocationForReference(
    projectId: string,
    locationId: string,
  ): LocationReferenceValidationResult {
    this.logger.info('LocationReferenceService.validateLocationForReference', {
      projectId,
      locationId,
    });

    // Step 1: Find location including deleted (to differentiate not-found vs deleted)
    const location = this.locationRepo.findById(locationId, true);
    if (location === null) {
      return { valid: false, reason: 'LOCATION_NOT_FOUND' };
    }

    // Step 2: Project boundary check
    if (location.projectId !== projectId) {
      return { valid: false, reason: 'LOCATION_CROSS_PROJECT' };
    }

    // Step 3: Deleted check
    if (location.deletedAt !== null) {
      return { valid: false, reason: 'LOCATION_DELETED' };
    }

    // Step 4: Archived check — archived locations reject new bindings
    if (location.archiveStatus === 'ARCHIVED') {
      return { valid: false, reason: 'LOCATION_ARCHIVED' };
    }

    return { valid: true, location };
  }

  /**
   * Validate an existing reference's location still exists and is valid.
   * Used for reference health checks (not for new binding creation).
   *
   * For existing references, deleted/archived locations are reported but
   * the reference is NOT automatically removed — that's A33's responsibility.
   */
  validateExistingReference(
    projectId: string,
    reference: ScriptReference,
  ): LocationReferenceValidationResult {
    if (reference.entityType !== 'LOCATION') {
      return { valid: true };
    }

    const location = this.locationRepo.findById(reference.entityId, true);
    if (location === null) {
      return { valid: false, reason: 'LOCATION_NOT_FOUND' };
    }

    if (location.projectId !== projectId) {
      return { valid: false, reason: 'LOCATION_CROSS_PROJECT' };
    }

    if (location.deletedAt !== null) {
      return { valid: false, reason: 'LOCATION_DELETED' };
    }

    // For existing references, archived is still valid (location exists and is accessible)
    // Only new bindings are rejected for archived locations
    return { valid: true, location };
  }

  // ========================================================================
  // Create Reference
  // ========================================================================

  /**
   * Create a LOCATION script reference with full validation.
   *
   * Throws HairuiboError with LOCATION-specific error codes:
   * - LOCATION_NOT_FOUND (E_0001): locationId does not exist
   * - LOCATION_SCRIPT_REFERENCE_CROSS_PROJECT (E_0801): location belongs to another project
   * - LOCATION_SCRIPT_REFERENCE_INVALID (E_0800): location is deleted
   * - LOCATION_SCRIPT_REFERENCE_ARCHIVED (E_0802): location is archived (new bindings rejected)
   *
   * entityId stores Location.id (stable identity).
   * displayText is display-only and NOT used for lookup.
   */
  createLocationReference(
    projectId: string,
    documentId: string,
    blockId: string,
    locationId: string,
    displayText: string,
    startOffset?: number,
    endOffset?: number,
  ): ScriptReference {
    this.logger.info('LocationReferenceService.createLocationReference', {
      projectId,
      documentId,
      blockId,
      locationId,
    });

    // Validate with proper error codes
    const validation = this.validateLocationForReference(projectId, locationId);
    if (!validation.valid) {
      switch (validation.reason) {
        case 'LOCATION_NOT_FOUND':
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
            `Location not found: ${locationId}`,
            { projectId, locationId },
          );
        case 'LOCATION_CROSS_PROJECT':
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_CROSS_PROJECT,
            `Location ${locationId} does not belong to project ${projectId}`,
            { projectId, locationId },
          );
        case 'LOCATION_DELETED':
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_INVALID,
            `Location ${locationId} is deleted and cannot be referenced`,
            { projectId, locationId },
          );
        case 'LOCATION_ARCHIVED':
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_ARCHIVED,
            `Location ${locationId} is archived and cannot be referenced for new bindings`,
            { projectId, locationId },
          );
        default:
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_SCRIPT_REFERENCE_INVALID,
            `Location ${locationId} is not valid for reference binding`,
            { projectId, locationId },
          );
      }
    }

    // Save the reference — entityId is Location.id, displayText is display-only
    const reference = this.referenceRepo.insert({
      documentId,
      blockId,
      entityType: 'LOCATION',
      entityId: locationId,
      startOffset,
      endOffset,
      displayText,
    });

    return reference;
  }

  // ========================================================================
  // Resolve Reference
  // ========================================================================

  /**
   * Resolve a LOCATION script reference to get the current location preview.
   *
   * entityId → LocationRepository → current Location data.
   * Location rename does NOT break the reference (entityId is stable).
   * displayText is NOT used for lookup — only entityId.
   *
   * Returns null if the location no longer exists.
   */
  resolveLocationReference(projectId: string, reference: ScriptReference): LocationPreview | null {
    if (reference.entityType !== 'LOCATION') {
      return null;
    }

    const location = this.locationRepo.findByIdAndProject(reference.entityId, projectId);
    if (location === null) {
      return null;
    }

    return {
      id: location.id,
      name: location.name,
      type: location.type,
      indoorOutdoor: location.indoorOutdoor,
      archiveStatus: location.archiveStatus,
    };
  }

  // ========================================================================
  // Search
  // ========================================================================

  /**
   * Search for locations in a project that match the given text.
   *
   * Data source: Project Location (LocationRepository).
   * Project-scoped: only returns locations in the specified project.
   * Excludes deleted locations.
   * Excludes archived locations from search candidates (per A29 contract).
   *
   * Returns candidates suitable for ScriptReference creation.
   */
  searchLocations(projectId: string, searchText: string): LocationSearchCandidate[] {
    this.logger.info('LocationReferenceService.searchLocations', { projectId, searchText });

    // Use findByProjectId to get project-scoped, non-deleted locations
    const result = this.locationRepo.findByProjectId(projectId, {
      includeArchived: false,
      orderBy: 'sort_order ASC, created_at ASC',
      limit: 50,
      offset: 0,
    });

    // Filter: exclude soft-deleted (findByProjectId may return deleted records)
    // and filter by search text (case-insensitive name match)
    const lowerSearch = searchText.toLowerCase();
    const matching = result.records
      .filter((loc) => loc.deletedAt === null)
      .filter((loc) => loc.name.toLowerCase().includes(lowerSearch));

    return matching.map((loc) => ({
      entityId: loc.id,
      entityType: 'LOCATION' as const,
      displayText: loc.name,
      preview: {
        id: loc.id,
        name: loc.name,
        type: loc.type,
        indoorOutdoor: loc.indoorOutdoor,
        archiveStatus: loc.archiveStatus,
      },
    }));
  }

  // ========================================================================
  // Query
  // ========================================================================

  /**
   * List all LOCATION references for a document.
   */
  listLocationReferencesByDocument(documentId: string): ScriptReference[] {
    const allRefs = this.referenceRepo.listByDocument(documentId);
    return allRefs.filter((ref) => ref.entityType === 'LOCATION');
  }

  /**
   * List all LOCATION references for a block.
   */
  listLocationReferencesByBlock(blockId: string): ScriptReference[] {
    const allRefs = this.referenceRepo.listByBlock(blockId);
    return allRefs.filter((ref) => ref.entityType === 'LOCATION');
  }

  /**
   * Find all script references that point to a specific location.
   * Useful for delete guards and impact analysis.
   */
  findReferencesByLocation(entityId: string): ScriptReference[] {
    return this.referenceRepo.findByEntity('LOCATION', entityId);
  }

  // ========================================================================
  // Delete
  // ========================================================================

  /**
   * Delete a single LOCATION reference by ID.
   * Does NOT modify Scene.locationId (A28) or the Location entity itself.
   */
  deleteLocationReference(referenceId: string): void {
    this.referenceRepo.delete(referenceId);
  }

  /**
   * Delete all LOCATION references for a block.
   * Does NOT modify Scene.locationId (A28) or any Location entity.
   */
  deleteLocationReferencesByBlock(blockId: string): void {
    const refs = this.listLocationReferencesByBlock(blockId);
    for (const ref of refs) {
      this.referenceRepo.delete(ref.id);
    }
  }
}

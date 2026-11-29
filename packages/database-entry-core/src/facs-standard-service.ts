/**
 * FACS Standard Service (M08-A09)
 *
 * Service layer for the Canonical FACS Standard.
 *
 * Key design principles:
 * 1. Canonical FACS (is_built_in=1) is READ-ONLY:
 *    - Users cannot update or delete official AU definitions
 *    - Only system-level seed data can populate canonical FACS
 * 2. User-created FACS (is_built_in=0) is fully editable/deletable
 * 3. Canonical FACS and Starter Expression are strictly separated:
 *    - Canonical FACS = read-only reference data
 *    - Starter Expression = editable user content (M08-A11, not this module)
 * 4. Validates laterality and facialRegion against controlled vocabularies
 * 5. Reuses existing DatabaseEntry/Version/Source/Compare/Binding/Snapshot infrastructure
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { FACSUnitRepository } from './facs-unit-repository';
import type { FACSUnit, CreateFACSUnitInput, UpdateFACSUnitInput } from './types';

// ---- Controlled Vocabularies ----

/** Valid laterality values for FACS units */
export const FACSLATERALITY_VALUES = ['left', 'right', 'bilateral', 'unilateral'] as const;
export type FACSLaterality = (typeof FACSLATERALITY_VALUES)[number];

/** Valid facial region values for FACS units */
export const FACSFACIAL_REGION_VALUES = ['upper', 'lower', 'midface', 'neck'] as const;
export type FACSFacialRegion = (typeof FACSFACIAL_REGION_VALUES)[number];

export class FACSStandardService {
  private readonly repo: FACSUnitRepository;

  constructor(db: Database.Database) {
    this.repo = new FACSUnitRepository(db);
  }

  // ---- Validation Helpers ----

  /** Validate laterality value against controlled vocabulary */
  validateLaterality(value: string): void {
    if (!FACSLATERALITY_VALUES.includes(value as FACSLaterality)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_INVALID_LATERALITY,
        `Invalid laterality "${value}". Valid values: ${FACSLATERALITY_VALUES.join(', ')}`,
      );
    }
  }

  /** Validate facialRegion value against controlled vocabulary */
  validateFacialRegion(value: string): void {
    if (!FACSFACIAL_REGION_VALUES.includes(value as FACSFacialRegion)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_INVALID_FACIAL_REGION,
        `Invalid facial region "${value}". Valid values: ${FACSFACIAL_REGION_VALUES.join(', ')}`,
      );
    }
  }

  /** Enforce canonical FACS read-only guard */
  private enforceNotCanonical(unit: FACSUnit, operation: string): void {
    if (unit.isBuiltIn === 1) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
        `Cannot ${operation} canonical FACS unit "${unit.auNumber}" (is_built_in=1). Canonical FACS Standard is read-only.`,
      );
    }
  }

  // ---- Read Operations (no guard) ----

  /** Find a FACS unit by ID */
  findById(id: string): FACSUnit | null {
    return this.repo.findById(id);
  }

  /** Find a FACS unit by AU number */
  findByAuNumber(auNumber: string): FACSUnit | null {
    return this.repo.findByAuNumber(auNumber);
  }

  /** Find all FACS units (both canonical and user-created) */
  findAll(): FACSUnit[] {
    return this.repo.findAll();
  }

  /** Find all canonical (is_built_in=1) FACS units — read-only reference */
  findAllCanonical(): FACSUnit[] {
    return this.repo.findAllCanonical();
  }

  /** Find all user-created (is_built_in=0) FACS units — editable */
  findAllUserCreated(): FACSUnit[] {
    return this.repo.findAllUserCreated();
  }

  /** Find FACS units by muscle group */
  findByMuscleGroup(muscleGroup: string): FACSUnit[] {
    return this.repo.findByMuscleGroup(muscleGroup);
  }

  /** Find FACS units by laterality */
  findByLaterality(laterality: string): FACSUnit[] {
    this.validateLaterality(laterality);
    return this.repo.findByLaterality(laterality);
  }

  /** Find FACS units by facial region */
  findByFacialRegion(facialRegion: string): FACSUnit[] {
    this.validateFacialRegion(facialRegion);
    return this.repo.findByFacialRegion(facialRegion);
  }

  // ---- Create (user-created only, is_built_in=0 enforced) ----

  /**
   * Create a new user-created FACS unit.
   *
   * Canonical FACS (is_built_in=1) can ONLY be created by system-level seed data.
   * This method forces is_built_in=0 for all user-created units.
   */
  create(input: CreateFACSUnitInput): FACSUnit {
    // Validate laterality if provided
    if (input.laterality) {
      this.validateLaterality(input.laterality);
    }

    // Validate facialRegion if provided
    if (input.facialRegion) {
      this.validateFacialRegion(input.facialRegion);
    }

    // Force is_built_in=0 for user-created FACS
    const userInput: CreateFACSUnitInput = {
      ...input,
      isBuiltIn: 0,
    };

    return this.repo.create(userInput);
  }

  /**
   * Seed a canonical FACS unit (system-level only).
   *
   * This method is reserved for seeding official AU definitions.
   * It allows is_built_in=1 but should only be called during
   * database initialization or official data updates.
   */
  seedCanonical(input: CreateFACSUnitInput): FACSUnit {
    // Validate laterality if provided
    if (input.laterality) {
      this.validateLaterality(input.laterality);
    }

    // Validate facialRegion if provided
    if (input.facialRegion) {
      this.validateFacialRegion(input.facialRegion);
    }

    // Force is_built_in=1 for canonical seed
    const canonicalInput: CreateFACSUnitInput = {
      ...input,
      isBuiltIn: 1,
    };

    return this.repo.create(canonicalInput);
  }

  // ---- Update (canonical FACS read-only guard) ----

  /**
   * Update a FACS unit.
   *
   * READ-ONLY GUARD: Cannot update canonical FACS (is_built_in=1).
   * Only user-created FACS units can be updated.
   */
  update(id: string, input: UpdateFACSUnitInput): FACSUnit {
    const existing = this.repo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }

    // Enforce canonical read-only guard
    this.enforceNotCanonical(existing, 'update');

    // Canonical rows are created only by the trusted seed path, never by promotion.
    if (input.isBuiltIn !== undefined && input.isBuiltIn !== 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
        `Cannot promote FACS unit "${existing.auNumber}" to canonical (is_built_in=1).`,
      );
    }

    // Validate laterality if changing
    if (input.laterality !== undefined && input.laterality !== null) {
      this.validateLaterality(input.laterality);
    }

    // Validate facialRegion if changing
    if (input.facialRegion !== undefined && input.facialRegion !== null) {
      this.validateFacialRegion(input.facialRegion);
    }

    return this.repo.update(id, input);
  }

  // ---- Delete (canonical FACS read-only guard) ----

  /**
   * Soft-delete a FACS unit.
   *
   * READ-ONLY GUARD: Cannot delete canonical FACS (is_built_in=1).
   * Only user-created FACS units can be deleted.
   */
  softDelete(id: string): void {
    const existing = this.repo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }

    // Enforce canonical read-only guard
    this.enforceNotCanonical(existing, 'delete');

    this.repo.softDelete(id);
  }

  // ---- Utility ----

  /** Check if a FACS unit is canonical (read-only) */
  isCanonical(id: string): boolean {
    const unit = this.repo.findById(id);
    return unit !== null && unit.isBuiltIn === 1;
  }
}

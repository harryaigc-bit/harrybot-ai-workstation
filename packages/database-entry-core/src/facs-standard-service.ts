import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { FACSUnitRepository } from './facs-unit-repository';
import type { FACSUnit, CreateFACSUnitInput, UpdateFACSUnitInput } from './types';
export const FACSLATERALITY_VALUES = ['left', 'right', 'bilateral', 'unilateral'] as const;
export type FACSLaterality = (typeof FACSLATERALITY_VALUES)[number];
export const FACSFACIAL_REGION_VALUES = ['upper', 'lower', 'midface', 'neck'] as const;
export type FACSFacialRegion = (typeof FACSFACIAL_REGION_VALUES)[number];
export class FACSStandardService {
  private readonly repo: FACSUnitRepository;
  constructor(db: Database.Database) {
    this.repo = new FACSUnitRepository(db);
  }
  validateLaterality(value: string): void {
    if (!FACSLATERALITY_VALUES.includes(value as FACSLaterality)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_INVALID_LATERALITY,
        `Invalid laterality "${value}". Valid values: ${FACSLATERALITY_VALUES.join(', ')}`,
      );
    }
  }
  validateFacialRegion(value: string): void {
    if (!FACSFACIAL_REGION_VALUES.includes(value as FACSFacialRegion)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_INVALID_FACIAL_REGION,
        `Invalid facial region "${value}". Valid values: ${FACSFACIAL_REGION_VALUES.join(', ')}`,
      );
    }
  }
  private enforceNotCanonical(unit: FACSUnit, operation: string): void {
    if (unit.isBuiltIn === 1) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
        `Cannot ${operation} canonical FACS unit "${unit.auNumber}" (is_built_in=1). Canonical FACS Standard is read-only.`,
      );
    }
  }
  findById(id: string): FACSUnit | null {
    return this.repo.findById(id);
  }
  findByAuNumber(auNumber: string): FACSUnit | null {
    return this.repo.findByAuNumber(auNumber);
  }
  findAll(): FACSUnit[] {
    return this.repo.findAll();
  }
  findAllCanonical(): FACSUnit[] {
    return this.repo.findAllCanonical();
  }
  findAllUserCreated(): FACSUnit[] {
    return this.repo.findAllUserCreated();
  }
  findByMuscleGroup(muscleGroup: string): FACSUnit[] {
    return this.repo.findByMuscleGroup(muscleGroup);
  }
  findByLaterality(laterality: string): FACSUnit[] {
    this.validateLaterality(laterality);
    return this.repo.findByLaterality(laterality);
  }
  findByFacialRegion(facialRegion: string): FACSUnit[] {
    this.validateFacialRegion(facialRegion);
    return this.repo.findByFacialRegion(facialRegion);
  }
  create(input: CreateFACSUnitInput): FACSUnit {
    if (input.laterality) {
      this.validateLaterality(input.laterality);
    }
    if (input.facialRegion) {
      this.validateFacialRegion(input.facialRegion);
    }
    const userInput: CreateFACSUnitInput = {
      ...input,
      isBuiltIn: 0,
    };
    return this.repo.create(userInput);
  }
  seedCanonical(input: CreateFACSUnitInput): FACSUnit {
    if (input.laterality) {
      this.validateLaterality(input.laterality);
    }
    if (input.facialRegion) {
      this.validateFacialRegion(input.facialRegion);
    }
    const canonicalInput: CreateFACSUnitInput = {
      ...input,
      isBuiltIn: 1,
    };
    return this.repo.create(canonicalInput);
  }
  update(id: string, input: UpdateFACSUnitInput): FACSUnit {
    const existing = this.repo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }
    this.enforceNotCanonical(existing, 'update');
    if (input.isBuiltIn !== undefined && input.isBuiltIn !== 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
        `Cannot promote FACS unit "${existing.auNumber}" to canonical (is_built_in=1).`,
      );
    }
    if (input.laterality !== undefined && input.laterality !== null) {
      this.validateLaterality(input.laterality);
    }
    if (input.facialRegion !== undefined && input.facialRegion !== null) {
      this.validateFacialRegion(input.facialRegion);
    }
    return this.repo.update(id, input);
  }
  softDelete(id: string): void {
    const existing = this.repo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }
    this.enforceNotCanonical(existing, 'delete');
    this.repo.softDelete(id);
  }
  isCanonical(id: string): boolean {
    const unit = this.repo.findById(id);
    return unit !== null && unit.isBuiltIn === 1;
  }
}

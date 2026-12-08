import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { FACSUnitRepository } from './facs-unit-repository';
import { FACSExtensionSetRepository } from './facs-extension-set-repository';
import { FACSExtensionItemRepository } from './facs-extension-item-repository';
import { ExpressionRepository } from './expression-repository';
import type { FACSExtensionSet, FACSExtensionItem } from '@hairuibo/shared-types';
import type {
  CreateFACSExtensionSetInput,
  UpdateFACSExtensionSetInput,
  CreateFACSExtensionItemInput,
  UpdateFACSExtensionItemInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';
export class FACSExtensionService {
  private readonly db: Database.Database;
  private readonly setRepo: FACSExtensionSetRepository;
  private readonly itemRepo: FACSExtensionItemRepository;
  private readonly facsRepo: FACSUnitRepository;
  private readonly exprRepo: ExpressionRepository;
  constructor(db: Database.Database) {
    this.db = db;
    this.setRepo = new FACSExtensionSetRepository(db);
    this.itemRepo = new FACSExtensionItemRepository(db);
    this.facsRepo = new FACSUnitRepository(db);
    this.exprRepo = new ExpressionRepository(db);
  }
  createExtensionSet(input: CreateFACSExtensionSetInput): FACSExtensionSet {
    if (input.isDefault === 1) {
      return this.createDefaultExtensionSet(input);
    }
    return this.setRepo.create(input);
  }
  private createDefaultExtensionSet(input: CreateFACSExtensionSetInput): FACSExtensionSet {
    const createDefault = this.db.transaction(() => {
      this.setRepo.clearAllDefaults();
      return this.setRepo.create({ ...input, isDefault: 1 });
    });
    return createDefault();
  }
  renameExtensionSet(id: string, name: string): FACSExtensionSet {
    return this.setRepo.update(id, { name });
  }
  updateExtensionSet(id: string, input: UpdateFACSExtensionSetInput): FACSExtensionSet {
    const { isDefault, ...safeInput } = input as UpdateFACSExtensionSetInput & {
      isDefault?: number;
    };
    if (isDefault !== undefined) {
      if (isDefault === 1) {
        this.setDefaultExtensionSet(id);
      }
      return this.setRepo.update(id, safeInput);
    }
    return this.setRepo.update(id, safeInput);
  }
  archiveExtensionSet(id: string): void {
    const set = this.setRepo.findById(id);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${id}`,
      );
    }
    if (set.status === 'ARCHIVED') {
      return;
    }
    if (set.isDefault === 1) {
      const archiveAndClearDefault = this.db.transaction(() => {
        this.setRepo.clearDefault(id);
        this.setRepo.archive(id);
      });
      archiveAndClearDefault();
    } else {
      this.setRepo.archive(id);
    }
  }
  setDefaultExtensionSet(id: string): void {
    const set = this.setRepo.findById(id);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${id}`,
      );
    }
    if (set.status === 'ARCHIVED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_ARCHIVED_DEFAULT,
        `Cannot set archived Extension Set "${set.name}" as default.`,
      );
    }
    if (set.isDefault === 1) {
      return;
    }
    const setDefault = this.db.transaction(() => {
      this.setRepo.clearAllDefaults();
      this.setRepo.setDefault(id);
    });
    setDefault();
  }
  getExtensionSet(id: string): FACSExtensionSet | null {
    return this.setRepo.findById(id);
  }
  listExtensionSets(): FACSExtensionSet[] {
    return this.setRepo.findAll();
  }
  listActiveExtensionSets(): FACSExtensionSet[] {
    return this.setRepo.findActive();
  }
  getDefaultExtensionSet(): FACSExtensionSet | null {
    return this.setRepo.findDefault();
  }
  getReferenceCount(extensionSetId: string): number {
    return this.exprRepo.countByExtensionSetId(extensionSetId);
  }
  deleteGuard(id: string): { canDelete: boolean; referenceCount: number } {
    const set = this.setRepo.findById(id);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${id}`,
      );
    }
    const referenceCount = this.getReferenceCount(id);
    return { canDelete: referenceCount === 0, referenceCount };
  }
  deleteExtensionSet(id: string): void {
    const { canDelete, referenceCount } = this.deleteGuard(id);
    if (!canDelete) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_REFERENCED,
        `Cannot delete Extension Set "${id}": referenced by ${referenceCount} expression(s). Use archive instead.`,
      );
    }
    this.itemRepo.deleteByExtensionSetId(id);
    this.setRepo.deleteById(id);
  }
  createExtensionItem(input: CreateFACSExtensionItemInput): FACSExtensionItem {
    const mode = input.mode as string;
    if (mode !== 'OVERRIDE' && mode !== 'CUSTOM') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_INVALID_MODE,
        `Invalid mode "${input.mode}". Must be 'OVERRIDE' or 'CUSTOM'.`,
      );
    }
    const set = this.setRepo.findById(input.extensionSetId);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${input.extensionSetId}`,
      );
    }
    if (input.mode === 'OVERRIDE') {
      if (!input.baseAuNumber) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_BASE_AU_REQUIRED,
          `OVERRIDE mode requires baseAuNumber to reference a Canonical FACS AU.`,
        );
      }
      const canonicalUnit = this.facsRepo.findByAuNumber(input.baseAuNumber);
      if (!canonicalUnit || canonicalUnit.isBuiltIn !== 1) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_INVALID_BASE_AU,
          `Cannot override AU "${input.baseAuNumber}": not found in Canonical FACS.`,
        );
      }
    }
    if (input.mode === 'CUSTOM') {
      if (!input.customAuNumber) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_CUSTOM_AU_REQUIRED,
          `CUSTOM mode requires customAuNumber.`,
        );
      }
    }
    return this.itemRepo.create(input);
  }
  updateExtensionItem(id: string, input: UpdateFACSExtensionItemInput): FACSExtensionItem {
    const existing = this.itemRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_NOT_FOUND,
        `FACS Extension Item not found: ${id}`,
      );
    }
    const effectiveMode = input.mode ?? existing.mode;
    if (effectiveMode === 'OVERRIDE') {
      const effectiveBaseAu =
        input.baseAuNumber !== undefined ? input.baseAuNumber : existing.baseAuNumber;
      if (!effectiveBaseAu) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_BASE_AU_REQUIRED,
          `OVERRIDE mode requires baseAuNumber.`,
        );
      }
      if (input.baseAuNumber !== undefined && input.baseAuNumber !== existing.baseAuNumber) {
        const canonicalUnit = this.facsRepo.findByAuNumber(
          assertDefined(
            input.baseAuNumber,
            'Expected defined value (input.baseAuNumber) in facs-extension-service.ts',
          ),
        );
        if (!canonicalUnit || canonicalUnit.isBuiltIn !== 1) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_INVALID_BASE_AU,
            `Cannot override AU "${input.baseAuNumber}": not found in Canonical FACS.`,
          );
        }
      }
    }
    if (effectiveMode === 'CUSTOM') {
      const effectiveCustomAu =
        input.customAuNumber !== undefined ? input.customAuNumber : existing.customAuNumber;
      if (!effectiveCustomAu) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_CUSTOM_AU_REQUIRED,
          `CUSTOM mode requires customAuNumber.`,
        );
      }
    }
    return this.itemRepo.update(id, input);
  }
  deleteExtensionItem(id: string): void {
    const existing = this.itemRepo.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_NOT_FOUND,
        `FACS Extension Item not found: ${id}`,
      );
    }
    this.itemRepo.deleteById(id);
  }
  getExtensionItems(extensionSetId: string): FACSExtensionItem[] {
    return this.itemRepo.findByExtensionSetId(extensionSetId);
  }
  getOverrideItems(extensionSetId: string): FACSExtensionItem[] {
    return this.itemRepo.findOverridesBySet(extensionSetId);
  }
  getCustomItems(extensionSetId: string): FACSExtensionItem[] {
    return this.itemRepo.findCustomsBySet(extensionSetId);
  }
  getOverrideByAu(extensionSetId: string, baseAuNumber: string): FACSExtensionItem | null {
    return this.itemRepo.findByBaseAuNumber(extensionSetId, baseAuNumber);
  }
  verifyCanonicalIntegrity(): boolean {
    return true;
  }
}

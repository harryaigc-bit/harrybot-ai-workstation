import type Database from 'better-sqlite3';
import type { FACSUnit, FACSExtensionItem, ResolvedFACSUnit } from '@hairuibo/shared-types';
import { FACSUnitRepository } from './facs-unit-repository';
import { FACSExtensionSetRepository } from './facs-extension-set-repository';
import { FACSExtensionItemRepository } from './facs-extension-item-repository';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
export class FACSResolverService {
  private readonly facsRepo: FACSUnitRepository;
  private readonly setRepo: FACSExtensionSetRepository;
  private readonly itemRepo: FACSExtensionItemRepository;
  constructor(db: Database.Database) {
    this.facsRepo = new FACSUnitRepository(db);
    this.setRepo = new FACSExtensionSetRepository(db);
    this.itemRepo = new FACSExtensionItemRepository(db);
  }
  resolveAll(extensionSetId: string): ResolvedFACSUnit[] {
    const set = this.setRepo.findById(extensionSetId);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${extensionSetId}`,
      );
    }
    const canonicalUnits = this.facsRepo.findAllCanonical();
    const items = this.itemRepo.findByExtensionSetId(extensionSetId);
    const overrideMap = new Map<string, FACSExtensionItem>();
    const customItems: FACSExtensionItem[] = [];
    for (const item of items) {
      if (item.mode === 'OVERRIDE' && item.baseAuNumber) {
        overrideMap.set(item.baseAuNumber, item);
      } else if (item.mode === 'CUSTOM') {
        customItems.push(item);
      }
    }
    const resolved: ResolvedFACSUnit[] = [];
    for (const canonical of canonicalUnits) {
      const override = overrideMap.get(canonical.auNumber);
      if (override) {
        resolved.push(this.mergeCanonicalWithOverride(canonical, override, extensionSetId));
      } else {
        resolved.push(this.canonicalToResolved(canonical));
      }
    }
    for (const custom of customItems) {
      resolved.push(this.customToResolved(custom, extensionSetId));
    }
    return resolved;
  }
  resolveByAuNumber(extensionSetId: string, auNumber: string): ResolvedFACSUnit | null {
    const customItem = this.itemRepo.findByCustomAuNumber(extensionSetId, auNumber);
    if (customItem) {
      return this.customToResolved(customItem, extensionSetId);
    }
    const overrideItem = this.itemRepo.findByBaseAuNumber(extensionSetId, auNumber);
    if (overrideItem) {
      const canonical = this.facsRepo.findByAuNumber(auNumber);
      if (canonical && canonical.isBuiltIn === 1) {
        return this.mergeCanonicalWithOverride(canonical, overrideItem, extensionSetId);
      }
    }
    const canonical = this.facsRepo.findByAuNumber(auNumber);
    if (canonical && canonical.isBuiltIn === 1) {
      return this.canonicalToResolved(canonical);
    }
    return null;
  }
  getExtensionDeltas(extensionSetId: string): FACSExtensionItem[] {
    return this.itemRepo.findByExtensionSetId(extensionSetId);
  }
  private mergeCanonicalWithOverride(
    canonical: FACSUnit,
    override: FACSExtensionItem,
    extensionSetId: string,
  ): ResolvedFACSUnit {
    return {
      auNumber: canonical.auNumber,
      name: override.name ?? canonical.name,
      description: override.notes ?? canonical.description,
      muscleGroup: canonical.muscleGroup, // Not overridable in extension item
      laterality: override.laterality ?? canonical.laterality,
      facialRegion: override.facialRegion ?? canonical.facialRegion,
      intensityDefinition: override.intensityDefinition ?? canonical.intensityDefinition,
      combinationRule: override.combinationRule ?? canonical.combinationRule,
      conflictIncompatibility:
        override.conflictIncompatibility ?? canonical.conflictIncompatibility,
      notes: override.notes ?? canonical.notes,
      sourceMetadata: override.sourceMetadata ?? canonical.sourceMetadata,
      contentJson: canonical.contentJson, // Not overridable in extension item
      source: 'override',
      canonicalId: canonical.id,
      extensionItemId: override.id,
      extensionSetId,
    };
  }
  private canonicalToResolved(canonical: FACSUnit): ResolvedFACSUnit {
    return {
      auNumber: canonical.auNumber,
      name: canonical.name,
      description: canonical.description,
      muscleGroup: canonical.muscleGroup,
      laterality: canonical.laterality,
      facialRegion: canonical.facialRegion,
      intensityDefinition: canonical.intensityDefinition,
      combinationRule: canonical.combinationRule,
      conflictIncompatibility: canonical.conflictIncompatibility,
      notes: canonical.notes,
      sourceMetadata: canonical.sourceMetadata,
      contentJson: canonical.contentJson,
      source: 'canonical',
      canonicalId: canonical.id,
      extensionItemId: null,
      extensionSetId: null,
    };
  }
  private customToResolved(item: FACSExtensionItem, extensionSetId: string): ResolvedFACSUnit {
    return {
      auNumber: item.customAuNumber ?? 'UNKNOWN',
      name: item.name ?? 'Unnamed Custom AU',
      description: null,
      muscleGroup: null,
      laterality: item.laterality,
      facialRegion: item.facialRegion,
      intensityDefinition: item.intensityDefinition,
      combinationRule: item.combinationRule,
      conflictIncompatibility: item.conflictIncompatibility,
      notes: item.notes,
      sourceMetadata: item.sourceMetadata,
      contentJson: null,
      source: 'custom',
      canonicalId: null,
      extensionItemId: item.id,
      extensionSetId,
    };
  }
}

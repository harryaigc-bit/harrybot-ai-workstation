/**
 * FACS Resolver Service (M08-A10)
 *
 * Resolves the runtime view of FACS units by merging Canonical FACS
 * with Extension Set overrides/customs.
 *
 * Resolution rules:
 * 1. Start with all Canonical FACS units as the base
 * 2. For each OVERRIDE item in the Extension Set:
 *    - Find the matching Canonical AU by baseAuNumber
 *    - Override only the fields present in the extension item (non-null)
 *    - Fields not overridden inherit from Canonical
 * 3. For each CUSTOM item in the Extension Set:
 *    - Add as a new resolved unit with source='custom'
 * 4. The resolved result is a computed/view object — NEVER written back to DB
 *
 * Key invariants:
 * - Canonical FACS data is NEVER modified
 * - Extension items only store deltas, not full copies
 * - Different Extension Sets produce independent resolved results
 */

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

  /**
   * Resolve all FACS units for a given Extension Set.
   *
   * Returns the complete runtime view: Canonical base + overrides + customs.
   * Canonical AUs without overrides appear with source='canonical'.
   * Canonical AUs with overrides appear with source='override'.
   * Custom AUs appear with source='custom'.
   */
  resolveAll(extensionSetId: string): ResolvedFACSUnit[] {
    // Validate Extension Set exists
    const set = this.setRepo.findById(extensionSetId);
    if (!set) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${extensionSetId}`,
      );
    }

    // Get all Canonical FACS units
    const canonicalUnits = this.facsRepo.findAllCanonical();

    // Get all items in the Extension Set
    const items = this.itemRepo.findByExtensionSetId(extensionSetId);

    // Index override items by baseAuNumber for O(1) lookup
    const overrideMap = new Map<string, FACSExtensionItem>();
    const customItems: FACSExtensionItem[] = [];
    for (const item of items) {
      if (item.mode === 'OVERRIDE' && item.baseAuNumber) {
        overrideMap.set(item.baseAuNumber, item);
      } else if (item.mode === 'CUSTOM') {
        customItems.push(item);
      }
    }

    // Build resolved list
    const resolved: ResolvedFACSUnit[] = [];

    // 1. Process Canonical units (with potential overrides)
    for (const canonical of canonicalUnits) {
      const override = overrideMap.get(canonical.auNumber);
      if (override) {
        // Merge: override non-null fields from extension item
        resolved.push(this.mergeCanonicalWithOverride(canonical, override, extensionSetId));
      } else {
        // Pure canonical — no override
        resolved.push(this.canonicalToResolved(canonical));
      }
    }

    // 2. Add CUSTOM items
    for (const custom of customItems) {
      resolved.push(this.customToResolved(custom, extensionSetId));
    }

    return resolved;
  }

  /**
   * Resolve a single AU by its AU number within an Extension Set.
   *
   * Returns the resolved view for a specific AU:
   * - If it's a Canonical AU with an override: merged result
   * - If it's a Canonical AU without override: pure canonical
   * - If it's a CUSTOM AU: custom result
   */
  resolveByAuNumber(extensionSetId: string, auNumber: string): ResolvedFACSUnit | null {
    // Check for CUSTOM item first
    const customItem = this.itemRepo.findByCustomAuNumber(extensionSetId, auNumber);
    if (customItem) {
      return this.customToResolved(customItem, extensionSetId);
    }

    // Check for OVERRIDE item
    const overrideItem = this.itemRepo.findByBaseAuNumber(extensionSetId, auNumber);
    if (overrideItem) {
      const canonical = this.facsRepo.findByAuNumber(auNumber);
      if (canonical && canonical.isBuiltIn === 1) {
        return this.mergeCanonicalWithOverride(canonical, overrideItem, extensionSetId);
      }
    }

    // Pure canonical
    const canonical = this.facsRepo.findByAuNumber(auNumber);
    if (canonical && canonical.isBuiltIn === 1) {
      return this.canonicalToResolved(canonical);
    }

    return null;
  }

  /**
   * Get only the overridden/custom items for an Extension Set.
   * Useful for showing what's different from Canonical.
   */
  getExtensionDeltas(extensionSetId: string): FACSExtensionItem[] {
    return this.itemRepo.findByExtensionSetId(extensionSetId);
  }

  // ---- Private Helpers ----

  /**
   * Merge a Canonical FACS unit with an OVERRIDE extension item.
   *
   * Only non-null fields from the extension item override the canonical values.
   * Null fields in the extension item mean "inherit from canonical".
   */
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

  /** Convert a pure Canonical FACS unit to resolved form */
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

  /** Convert a CUSTOM extension item to resolved form */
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

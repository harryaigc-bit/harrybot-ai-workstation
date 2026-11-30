/**
 * Database Entry Asset Service (M08-A03 → M08-A07)
 *
 * Integrates Global DatabaseEntry domain with M04 AssetReferenceService.
 * Manages external asset links and Global↔Project binding operations.
 *
 * Key concepts:
 * - externalEntityType = 'DATABASE_ENTRY'
 * - externalScope = 'GLOBAL_DATABASE'
 * - M04 AssetReferenceService handles the actual reference CRUD
 * - Import/Copy operations for Global↔Project synchronization
 *
 * M08-A07 additions:
 * - Version management (immutable version snapshots)
 * - Compare Engine (field-level diff with change type classification)
 * - Update State determination (CURRENT/UPDATE_AVAILABLE/LOCAL_MODIFIED/etc.)
 * - Fork Contract (new entryId + versionId, preserve provenance)
 * - Delete Guard (check bindings + version references)
 *
 * Per M08 directive section 7: ExternalAssetLink reuse mandatory.
 */

import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  DatabaseEntry,
  DatabaseEntryUpdateState,
  DatabaseEntryVersion,
  DatabaseEntryCompareResult,
  DatabaseEntryFieldDifference,
  DatabaseEntryFieldChangeType,
  DatabaseEntryVersionInfo,
  DatabaseEntryForkInput,
  DatabaseEntryForkResult,
  DatabaseEntryDeleteGuardResult,
  CreateDatabaseEntryVersionInput,
} from './types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { ActionRepository } from './action-repository';
import type { ActionSequenceService } from './action-sequence-service';
import type { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
import { assertDefined } from '@hairuibo/shared-types';

// ---- External Asset Link Constants (M08 section 7) ----

/**
 * ExternalEntityType for Location→DatabaseEntry binding.
 * Per M08 directive: ExternalAssetLink reuse mandatory.
 */
export const EXTERNAL_ENTITY_TYPE_DATABASE_ENTRY = 'DATABASE_ENTRY' as const;

/**
 * ExternalScope for Location→DatabaseEntry binding.
 * DatabaseEntry lives in Global DB (database.db).
 */
export const EXTERNAL_SCOPE_GLOBAL_DATABASE = 'GLOBAL_DATABASE' as const;

// ---- Database Entry Asset Service ----

/**
 * Service for managing external asset links and Global↔Project bindings
 * for DatabaseEntry entities.
 *
 * The actual asset reference CRUD is delegated to AssetReferenceService
 * from @hairuibo/asset-core. This service provides:
 * - Version/fingerprint comparison for sync detection
 * - Delete guard (check external references before delete)
 * - Import/Copy operation coordination
 */
export class DatabaseEntryAssetService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly actionRepo: ActionRepository;
  private readonly actionSequenceService?: ActionSequenceService;
  private readonly contributorRegistry?: DomainPayloadContributorRegistry;

  constructor(
    db: Database.Database,
    actionSequenceService?: ActionSequenceService,
    contributorRegistry?: DomainPayloadContributorRegistry,
  ) {
    this.entryRepo = new DatabaseEntryRepository(db);
    this.versionRepo = new DatabaseEntryVersionRepository(db);
    this.actionRepo = new ActionRepository(db);
    this.actionSequenceService = actionSequenceService;
    this.contributorRegistry = contributorRegistry;
  }

  // ---- Version/Source/Compare ----

  /**
   * Get version info for a DatabaseEntry (source tracking).
   */
  getVersionInfo(entryId: string): DatabaseEntryVersionInfo {
    const info = this.entryRepo.getVersionInfo(entryId);
    if (!info) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }
    return info;
  }

  /**
   * Compare two DatabaseEntry versions field by field (M08-A07-05 Compare Engine).
   * Classifies each difference as ADDED, REMOVED, or MODIFIED.
   */
  compareEntries(sourceId: string, targetId: string): DatabaseEntryCompareResult {
    const source = this.entryRepo.findById(sourceId);
    if (!source) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Source Database Entry not found: ${sourceId}`,
      );
    }

    const target = this.entryRepo.findById(targetId);
    if (!target) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Target Database Entry not found: ${targetId}`,
      );
    }

    return this.compareEntryRecords(source, target);
  }

  compareEntryRecords(
    source: DatabaseEntry,
    target: DatabaseEntry,
    snapshot?: Readonly<Record<string, unknown>>,
  ): DatabaseEntryCompareResult {
    const differences: DatabaseEntryFieldDifference[] = [];

    // Compare key fields with change type classification
    const fields: Array<{
      field: string;
      src: string | number | null;
      tgt: string | number | null;
    }> = [
      { field: 'name', src: source.name, tgt: target.name },
      { field: 'description', src: source.description, tgt: target.description },
      { field: 'category', src: source.category, tgt: target.category },
      { field: 'contentJson', src: source.contentJson, tgt: target.contentJson },
      { field: 'sourceIdentity', src: source.sourceIdentity, tgt: target.sourceIdentity },
      { field: 'sourceType', src: source.sourceType, tgt: target.sourceType },
      { field: 'sourceVersion', src: source.sourceVersion, tgt: target.sourceVersion },
      { field: 'sourceFingerprint', src: source.sourceFingerprint, tgt: target.sourceFingerprint },
    ];

    for (const f of fields) {
      if (f.src !== f.tgt) {
        const changeType = this.classifyChange(f.src, f.tgt);
        differences.push({
          field: f.field,
          changeType,
          sourceValue: f.src,
          targetValue: f.tgt,
        });
      }
    }

    // M08-A25: Domain payload comparison (via Contributor Registry)
    let domainPayloadChanged = false;
    if (this.contributorRegistry) {
      const sourceContributor = this.contributorRegistry.resolve(source);
      const targetContributor = this.contributorRegistry.resolve(target);
      if (sourceContributor || targetContributor) {
        const sourcePayload = sourceContributor?.getCanonicalPayload(source) ?? null;
        const targetPayloadKey = sourcePayload?.key;
        const targetPayload = snapshot === undefined
          ? (targetContributor?.getCanonicalPayload(target) ?? null)
          : targetPayloadKey !== undefined && Object.hasOwn(snapshot, targetPayloadKey)
            ? { key: targetPayloadKey, payload: snapshot[targetPayloadKey] }
            : null;
        domainPayloadChanged = JSON.stringify(sourcePayload) !== JSON.stringify(targetPayload);
      }
    }

    return {
      sourceEntry: source,
      targetEntry: target,
      differences,
      isIdentical: differences.length === 0 && !domainPayloadChanged,
      domainPayloadChanged,
    };
  }

  /**
   * Classify a field change as ADDED, REMOVED, or MODIFIED.
   * - ADDED: source was null/empty, target has value
   * - REMOVED: source had value, target is null/empty
   * - MODIFIED: both have values but differ
   */
  private classifyChange(
    sourceValue: string | number | null,
    targetValue: string | number | null,
  ): DatabaseEntryFieldChangeType {
    const srcEmpty = sourceValue === null || sourceValue === '' || sourceValue === 0;
    const tgtEmpty = targetValue === null || targetValue === '' || targetValue === 0;

    if (srcEmpty && !tgtEmpty) return 'ADDED';
    if (!srcEmpty && tgtEmpty) return 'REMOVED';
    return 'MODIFIED';
  }

  /**
   * Check if a DatabaseEntry has source version mismatch.
   * Returns warning info if fingerprint or version differs from source.
   */
  checkSourceSync(entryId: string): { versionMismatch: boolean; fingerprintMismatch: boolean } {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }

    // If no source tracking info, consider it in sync
    if (!entry.sourceType || !entry.sourceVersion) {
      return { versionMismatch: false, fingerprintMismatch: false };
    }

    // Version/fingerprint mismatch detection would compare against
    // the actual source (e.g., a remote database or another project's copy).
    // This is a stub that will be implemented when the sync infrastructure is built.
    return { versionMismatch: false, fingerprintMismatch: false };
  }

  // ================================================================
  // Version Management (M08-A07-04)
  // ================================================================

  /**
   * Get version history for a DatabaseEntry.
   */
  getEntryVersions(entryId: string): DatabaseEntryVersion[] {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findByEntryId(entryId);
  }

  /**
   * Get the latest version for a DatabaseEntry.
   */
  getLatestVersion(entryId: string): DatabaseEntryVersion | null {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findLatestByEntryId(entryId);
  }

  /**
   * Get a specific version by entry ID and version number.
   */
  getVersionByNumber(entryId: string, versionNumber: number): DatabaseEntryVersion | null {
    this.ensureEntryExists(entryId);
    return this.versionRepo.findByEntryIdAndVersion(entryId, versionNumber);
  }

  /**
   * Create a version snapshot for a DatabaseEntry.
   * Computes checksum from contentJson and creates an immutable version record.
   */
  createVersionSnapshot(
    entryId: string,
    createdBy?: string,
    source?: string,
  ): DatabaseEntryVersion {
    this.ensureEntryExists(entryId);
    const entry = assertDefined(
      this.entryRepo.findById(entryId),
      'Expected defined value (this.entryRepo.findById(entryId)) in database-entry-asset-service.ts',
    );

    const checksum = this.computeChecksum(entry);
    const input: CreateDatabaseEntryVersionInput = {
      entryId,
      checksum,
      sourceVersion: entry.sourceVersion ?? undefined,
      createdBy,
      source,
    };

    return this.versionRepo.create(input);
  }

  /**
   * Compute a content checksum for a DatabaseEntry.
   * Uses SHA-256 hash of the contentJson field (or empty string if null).
   * For ACTION+SEQUENCE entries, includes Sequence child entities in the hash
   * so that changes to Phase/Participant/Track etc. are reflected in the checksum.
   */
  private computeChecksum(entry: DatabaseEntry): string {
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);

    // M08-A25: Generic contributor-based checksum (replaces hardcoded ACTION+SEQUENCE)
    // If a DomainPayloadContributorRegistry is provided, use it to resolve
    // domain-specific payload for checksum computation.
    if (this.contributorRegistry) {
      const contributor = this.contributorRegistry.resolve(entry);
      if (contributor) {
        const domainPayload = contributor.getCanonicalPayload(entry);
        if (domainPayload) {
          hash.update('|' + domainPayload.key + ':');
          hash.update(JSON.stringify(domainPayload.payload));
        }
      }
    } else if (entry.category === 'ACTION' && this.actionSequenceService) {
      // Legacy fallback: hardcoded ACTION+SEQUENCE when no registry is provided
      const action = this.actionRepo.findByEntryId(entry.id);
      if (action && action.mode === 'SEQUENCE') {
        const sequence = this.actionSequenceService.getSequenceByActionId(action.id);
        if (sequence) {
          const timeline = this.actionSequenceService.getTimeline(sequence.id);
          if (timeline) {
            hash.update('|sequence:');
            hash.update(JSON.stringify(timeline));
          }
        }
      }
    }

    return hash.digest('hex');
  }

  // ================================================================
  // Update State (M08-A07-06)
  // ================================================================

  /**
   * Determine the update state of a DatabaseEntry relative to its source.
   *
   * State machine:
   * - CURRENT: entry matches source, no updates needed
   * - UPDATE_AVAILABLE: source has newer version (sourceVersion mismatch)
   * - LOCAL_MODIFIED: user has modified since last version snapshot
   * - SOURCE_MISSING: source no longer exists (IMPORTED with missing source)
   * - DISCONNECTED: no source tracking info
   * - FORKED: entry was forked, independent version chain
   */
  getUpdateState(entryId: string): DatabaseEntryUpdateState {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }

    // FORKED: entry was explicitly forked
    if (entry.sourceIdentity === 'USER_FORK') {
      return 'FORKED';
    }

    // DISCONNECTED: no source tracking info
    if (!entry.sourceType && !entry.sourceVersion) {
      return 'DISCONNECTED';
    }

    // OFFICIAL entries: check if content has been locally modified
    if (entry.sourceIdentity === 'OFFICIAL') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      return 'CURRENT';
    }

    // USER_CREATED: no external source to compare against
    if (entry.sourceIdentity === 'USER_CREATED') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      return 'CURRENT';
    }

    // IMPORTED: check for source version mismatch.
    // 'IMPORTED' is the only remaining identity after the exhaustive branches above;
    // the `as string` comparison keeps this defensive guard meaningful for any identity
    // value outside the current typed union that may exist in an older/newer database.
    if ((entry.sourceIdentity as string) === 'IMPORTED') {
      const latestVersion = this.versionRepo.findLatestByEntryId(entryId);
      if (latestVersion) {
        const currentChecksum = this.computeChecksum(entry);
        if (currentChecksum !== latestVersion.checksum) {
          return 'LOCAL_MODIFIED';
        }
      }
      // Source version mismatch detection requires external source comparison
      // For now, assume CURRENT if no local modifications
      return 'CURRENT';
    }

    return 'DISCONNECTED';
  }

  // ================================================================
  // Fork Contract (M08-A07-08)
  // ================================================================

  /**
   * Fork a DatabaseEntry: creates a new entry with a new ID and version chain.
   *
   * Fork Contract:
   * - New entryId (independent identity)
   * - New versionId (independent version chain)
   * - Preserve source provenance (sourceIdentity = USER_FORK, sourceType/sourceVersion reference original)
   * - Content is copied verbatim
   * - Two independent version chains after fork
   */
  forkEntry(input: DatabaseEntryForkInput): DatabaseEntryForkResult {
    const original = this.entryRepo.findById(input.entryId);
    if (!original) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot fork: Database Entry not found: ${input.entryId}`,
      );
    }

    // Create forked entry with new ID, USER_FORK identity
    const forkedEntry = this.entryRepo.create({
      category: original.category,
      name: input.name ?? `${original.name} (Fork)`,
      description: original.description ?? undefined,
      contentJson: original.contentJson ?? undefined,
      sourceIdentity: 'USER_FORK',
      sourceType: `fork:${original.id}`,
      sourceVersion: original.sourceVersion ?? undefined,
      sourceFingerprint: original.sourceFingerprint ?? undefined,
      isBuiltIn: 0, // Forked entries are never built-in
      sortOrder: original.sortOrder,
      metadata: original.metadata ?? undefined,
    });

    // Create initial version snapshot for the forked entry
    const forkedVersion = this.versionRepo.create({
      entryId: forkedEntry.id,
      checksum: this.computeChecksum(forkedEntry),
      sourceVersion: forkedEntry.sourceVersion ?? undefined,
      createdBy: input.createdBy,
      source: `fork:${original.id}`,
    });

    return {
      originalEntryId: original.id,
      forkedEntry,
      forkedVersion,
    };
  }

  // ================================================================
  // Delete/Archive Guard (M08-A07-09)
  // ================================================================

  /**
   * Check whether a DatabaseEntry can be safely deleted or archived.
   *
   * Guard checks:
   * - Project Binding count (via ExternalAssetLink — cross-DB, stub for now)
   * - Version reference count
   * - Source Identity constraints (OFFICIAL entries cannot be deleted)
   *
   * Returns a result with canDelete, canArchive flags and reasons.
   */
  deleteGuard(entryId: string): DatabaseEntryDeleteGuardResult {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }

    const reasons: string[] = [];
    let canDelete = true;
    const canArchive = true;

    // OFFICIAL entries cannot be deleted (only archived)
    if (entry.sourceIdentity === 'OFFICIAL') {
      canDelete = false;
      reasons.push('OFFICIAL entries cannot be deleted; use archive instead');
    }

    // Check version references
    const versionCount = this.versionRepo.getVersionCount(entryId);
    if (versionCount > 0) {
      reasons.push(`Entry has ${versionCount} version(s) that will be cascade-deleted`);
    }

    // Check project bindings (cross-DB — stub that assumes 0 bindings).
    // In production, this would query ExternalAssetLink across Project DBs.
    // TODO(M09+): implement the cross-DB binding check; until then the count is always 0
    // and entries are never blocked for binding reasons.
    const bindingCount = 0;

    return {
      entryId,
      canDelete,
      canArchive,
      reasons,
      bindingCount,
      versionCount,
    };
  }

  // ---- Global↔Project Binding (cross-database operations) ----

  /**
   * Bind a Global DatabaseEntry to a Project.
   * Creates an ExternalAssetLink in the Project DB referencing this entry.
   *
   * NOTE: This is a cross-database operation. The actual implementation
   * requires access to the Project DB and will be completed in the IPC handler layer.
   */
  bindToProject(
    _entryId: string,
    _projectId: string,
  ): { entryId: string; projectId: string; bound: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
      'bindToProject requires cross-database coordination — implement in IPC handler',
    );
  }

  /**
   * Unbind a Global DatabaseEntry from a Project.
   * Removes the ExternalAssetLink in the Project DB.
   *
   * NOTE: This is a cross-database operation. The actual implementation
   * requires access to the Project DB and will be completed in the IPC handler layer.
   */
  unbindFromProject(
    _entryId: string,
    _projectId: string,
  ): { entryId: string; projectId: string; unbound: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_UNBIND_FAILED,
      'unbindFromProject requires cross-database coordination — implement in IPC handler',
    );
  }

  /**
   * List all Project bindings for a Global DatabaseEntry.
   * Queries ExternalAssetLinks across all projects that reference this entry.
   *
   * NOTE: This is a cross-database operation. The actual implementation
   * requires access to Project DBs and will be completed in the IPC handler layer.
   */
  listBindings(_entryId: string): {
    entryId: string;
    bindings: ReadonlyArray<{ projectId: string; linkState: string }>;
  } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
      'listBindings requires cross-database coordination — implement in IPC handler',
    );
  }

  /**
   * Copy a GlobalSceneTemplate to a Project's local scene template store.
   * Creates a project-scoped copy with a source reference back to the global template.
   *
   * M08-A26: Implemented by SceneTemplateCopyService in scene-template-copy-service.ts.
   * This stub remains for API compatibility — the IPC handler delegates to
   * SceneTemplateCopyService.copyToProject() which handles cross-DB coordination.
   *
   * @deprecated Use SceneTemplateCopyService.copyToProject() instead.
   */
  copyToProject(
    _templateId: string,
    _projectId: string,
  ): { templateId: string; projectId: string; copied: boolean } {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_COPY_TO_PROJECT_FAILED,
      'copyToProject is deprecated — use SceneTemplateCopyService.copyToProject() for A26 cross-DB copy',
    );
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  private ensureEntryExists(id: string): void {
    const entry = this.entryRepo.findById(id);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${id}`,
      );
    }
  }
}

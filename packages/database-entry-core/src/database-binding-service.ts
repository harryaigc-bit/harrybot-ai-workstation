/**
 * Database Binding Service (M08-A08 P0 Architecture Fix)
 *
 * Coordinates Global↔Project binding operations for DatabaseEntry.
 * Uses DatabaseEntryRepository (Global DB) for entry queries and
 * DatabaseEntryBindingRepository (Project DB) for binding management.
 * DatabaseEntryBindingSnapshotRepository (Project DB) for project-local snapshots.
 *
 * P0 Architecture Fix �?Core Invariants:
 * 1. Project must have its own production truth (no Global DB copies)
 * 2. Both REFERENCE and COPY bindings create project-local snapshots
 * 3. snapshot_payload stores portable business data for SOURCE_MISSING fallback
 * 4. sourceType is semantic only (OFFICIAL/USER_CREATED/IMPORTED/USER_FORK)
 * 5. No sourceType as relational key (no global:${id} pattern)
 * 6. No cross-DB FK, no second binding engine
 * 7. Project Export/Import is self-contained (snapshots travel with Project)
 * 8. Global Restore must NOT modify Project snapshot
 *
 * 7 core methods:
 * 1. bindEntryToProject - Establish a binding with project-local snapshot
 * 2. unbindEntryFromProject - Remove a binding (snapshot preserved for audit)
 * 3. copyGlobalEntryToProject - Create COPY binding with snapshot (no Global DB copy)
 * 4. getBindingState - Get current binding state
 * 5. refreshBindingState - Recompute binding state from current data
 * 6. compareBindingVersion - Compare Global source vs project snapshot
 * 7. forkProjectBinding - Fork binding (snapshot becomes independent)
 *
 * Per M08 directive section 7: ExternalAssetLink reuse mandatory.
 * Per M08 directive: No auto-sync, no cross-DB FK, no 4th database.
 */

import * as crypto from 'crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  DatabaseEntry,
  DatabaseEntryBinding,
  DatabaseEntryBindingState,
  DatabaseEntryBindingRelationship,
  DatabaseEntryBindingSnapshot,
} from '@hairuibo/shared-types';
import type { DatabaseEntryCompareResult } from './types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { DatabaseEntryAssetService } from './database-entry-asset-service';
import { DatabaseEntryBindingRepository } from './database-entry-binding-repository';
import { DatabaseEntryBindingSnapshotRepository } from './database-entry-binding-snapshot-repository';
import type { CreateBindingInput, UpdateBindingInput } from './database-entry-binding-repository';
import { ActionRepository } from './action-repository';
import { ExpressionActionRepository } from './expression-action-repository';
import { ActionSequenceService } from './action-sequence-service';
import { DialogueCaseService } from './dialogue-case-service';
import { ActionInteractionService } from './action-interaction-service';
import { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
import { ActionDomainPayloadContributor } from './action-domain-payload-contributor';
import { DialogueDomainPayloadContributor } from './dialogue-domain-payload-contributor';
import { SceneTemplateDomainPayloadContributor } from './scene-template-domain-payload-contributor';
import { ExpressionActionDomainPayloadContributor } from './expression-action-domain-payload-contributor';
import { ExpressionDomainPayloadContributor } from './expression-domain-payload-contributor';
import { GlobalSceneTemplateRepository } from './global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
import { TemplateActorMarkRepository } from './template-actor-mark-repository';
import { TemplateMovementPathRepository } from './template-movement-path-repository';
import { TemplateActionAxisRepository } from './template-action-axis-repository';
import { TemplateCameraSetupRepository } from './template-camera-setup-repository';
import { TemplateInteractionPointRepository } from './template-interaction-point-repository';
import { TemplateImpactPointRepository } from './template-impact-point-repository';
import { assertDefined } from '@hairuibo/shared-types';

/**
 * Disallowed state transitions.
 * DISCONNECTED and FORKED are terminal states �?create a new binding instead.
 */
const TERMINAL_STATES: readonly DatabaseEntryBindingState[] = ['DISCONNECTED', 'FORKED'];

// ---- Service ----

/**
 * Service for managing Global↔Project bindings for DatabaseEntry.
 *
 * Takes both Global DB and Project DB connections.
 * The Global DB is used for entry queries; the Project DB for binding + snapshot management.
 */
export class DatabaseBindingService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly assetService: DatabaseEntryAssetService;
  private readonly bindingRepo: DatabaseEntryBindingRepository;
  private readonly snapshotRepo: DatabaseEntryBindingSnapshotRepository;
  private readonly contributorRegistry: DomainPayloadContributorRegistry;
  private readonly logger?: ILogger;

  constructor(
    globalDb: Database.Database,
    projectDb: Database.Database,
    logger?: ILogger,
    actionSequenceService?: ActionSequenceService,
    dialogueCaseService?: DialogueCaseService,
  ) {
    if (!actionSequenceService) {
      actionSequenceService = new ActionSequenceService(globalDb);
      actionSequenceService.setInteractionService(new ActionInteractionService(globalDb));
    }
    dialogueCaseService ??= new DialogueCaseService(globalDb);
    this.entryRepo = new DatabaseEntryRepository(globalDb);
    this.versionRepo = new DatabaseEntryVersionRepository(globalDb);
    this.bindingRepo = new DatabaseEntryBindingRepository(projectDb);
    this.snapshotRepo = new DatabaseEntryBindingSnapshotRepository(projectDb);
    this.logger = logger;

    // M08-A16 Architecture Fix: Generic Domain Payload Contributor Registry
    // Shared engine no longer knows about specific categories (ACTION, DIALOGUE, etc.)
    // It only resolves contributors and gets canonical payload.
    this.contributorRegistry = new DomainPayloadContributorRegistry();
    this.contributorRegistry.register(new ExpressionDomainPayloadContributor(globalDb));
    const actionRepo = new ActionRepository(globalDb);
    this.contributorRegistry.register(
      new ActionDomainPayloadContributor(actionRepo, actionSequenceService),
    );
    this.contributorRegistry.register(new DialogueDomainPayloadContributor(dialogueCaseService));
    // M08-A25: Scene Template domain payload contributor
    const sceneTemplateRepo = new GlobalSceneTemplateRepository(globalDb);
    const anchorRepo = new TemplateSpatialAnchorRepository(globalDb);
    const blockingPresetRepo = new TemplateBlockingPresetRepository(globalDb);
    const participantSlotRepo = new TemplateParticipantSlotRepository(globalDb);
    const actorMarkRepo = new TemplateActorMarkRepository(globalDb);
    const movementPathRepo = new TemplateMovementPathRepository(globalDb);
    const actionAxisRepo = new TemplateActionAxisRepository(globalDb);
    const cameraSetupRepo = new TemplateCameraSetupRepository(globalDb);
    const interactionPointRepo = new TemplateInteractionPointRepository(globalDb);
    const impactPointRepo = new TemplateImpactPointRepository(globalDb);
    this.contributorRegistry.register(
      new SceneTemplateDomainPayloadContributor(
        sceneTemplateRepo,
        anchorRepo,
        blockingPresetRepo,
        participantSlotRepo,
        actorMarkRepo,
        movementPathRepo,
        actionAxisRepo,
        cameraSetupRepo,
        interactionPointRepo,
        impactPointRepo,
      ),
    );

    // M08-Supplement: Expression-Action domain payload contributor
    const eaRepo = new ExpressionActionRepository(globalDb);
    this.contributorRegistry.register(new ExpressionActionDomainPayloadContributor(eaRepo));

    // M08-A25: AssetService shares the contributor registry for version/checksum awareness
    this.assetService = new DatabaseEntryAssetService(
      globalDb,
      actionSequenceService,
      this.contributorRegistry,
    );
  }

  // ================================================================
  // 1. bindEntryToProject
  // ================================================================

  /**
   * Establish a binding between a Global DatabaseEntry and a Project.
   *
   * Creates an ExternalAssetLink record in the Project DB referencing
   * the Global entry, AND a project-local snapshot of the source entry data.
   * The binding starts in CURRENT state.
   *
   * P0: Both REFERENCE and COPY bindings create snapshots.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @param relationshipType - REFERENCE (source tracking + snapshot) or COPY (copy semantics + snapshot)
   * @returns The created binding and snapshot
   */
  bindEntryToProject(
    sourceEntryId: string,
    projectId: string,
    relationshipType: DatabaseEntryBindingRelationship = 'REFERENCE',
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    // Validate the Global entry exists
    const entry = this.entryRepo.findById(sourceEntryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot bind: Global Database Entry not found: ${sourceEntryId}`,
      );
    }

    // Check if binding already exists
    const existing = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
        `Binding already exists for project ${projectId} and entry ${sourceEntryId}`,
        { bindingId: existing.id },
      );
    }

    // Get current version info for the binding
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const sourceChecksum = this.computeChecksum(entry);

    const input: CreateBindingInput = {
      projectId,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      relationshipType,
    };

    const binding = this.bindingRepo.create(input);

    // P0: Create project-local snapshot for both REFERENCE and COPY bindings
    const snapshotPayload = this.serializeEntry(entry);
    const snapshotChecksum = this.computeChecksum(entry);
    const snapshot = this.snapshotRepo.create({
      linkId: binding.id,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      snapshotChecksum,
      snapshotPayload,
    });

    this.logger?.info('DatabaseEntry binding created with snapshot', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
      relationshipType,
    });

    return { binding, snapshot };
  }

  // ================================================================
  // 2. unbindEntryFromProject
  // ================================================================

  /**
   * Remove a binding between a Global DatabaseEntry and a Project.
   *
   * Sets the binding state to DISCONNECTED (soft disconnect).
   * The binding record AND snapshot are preserved for audit trail
   * and SOURCE_MISSING fallback.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns True if binding was disconnected
   */
  unbindEntryFromProject(sourceEntryId: string, projectId: string): boolean {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }

    if (binding.bindingState === 'DISCONNECTED') {
      return true; // Already disconnected
    }

    const updated = this.bindingRepo.update(binding.id, {
      bindingState: 'DISCONNECTED',
    });

    if (!updated) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_UNBIND_FAILED,
        `Failed to disconnect binding: ${binding.id}`,
      );
    }

    this.logger?.info('DatabaseEntry binding disconnected', {
      bindingId: binding.id,
      sourceEntryId,
      projectId,
    });

    return true;
  }

  // ================================================================
  // 3. copyGlobalEntryToProject
  // ================================================================

  /**
   * Copy a Global DatabaseEntry to a Project's local scope and establish binding.
   *
   * P0 Architecture Fix: This NO LONGER creates an IMPORTED DatabaseEntry in Global DB.
   * Instead, it creates a COPY binding with a project-local snapshot in Project DB.
   * The snapshot stores the source entry's business data for self-contained
   * project export/import and SOURCE_MISSING fallback.
   *
   * @param sourceEntryId - Global DatabaseEntry ID to copy
   * @param projectId - Project ID
   * @returns The binding record and the project-local snapshot
   */
  copyGlobalEntryToProject(
    sourceEntryId: string,
    projectId: string,
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    // Validate the Global entry exists
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Cannot copy: Global Database Entry not found: ${sourceEntryId}`,
      );
    }

    // Check if binding already exists
    const existing = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
        `Binding already exists for project ${projectId} and entry ${sourceEntryId}. Use refreshBindingState or forkProjectBinding instead.`,
        { bindingId: existing.id },
      );
    }

    // P0: No Global DB copy. Create binding + project-local snapshot instead.
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const sourceChecksum = this.computeChecksum(sourceEntry);

    // Create the binding with COPY relationship
    const input: CreateBindingInput = {
      projectId,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      relationshipType: 'COPY',
    };

    const binding = this.bindingRepo.create(input);

    // Create project-local snapshot with source entry's business data
    const snapshotPayload = this.serializeEntry(sourceEntry);
    const snapshotChecksum = this.computeChecksum(sourceEntry);
    const snapshot = this.snapshotRepo.create({
      linkId: binding.id,
      sourceEntryId,
      sourceVersionId: latestVersion?.id ?? undefined,
      sourceChecksum,
      snapshotChecksum,
      snapshotPayload,
    });

    this.logger?.info('DatabaseEntry copied to project (snapshot-based)', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
    });

    return { binding, snapshot };
  }

  // ================================================================
  // 4. getBindingState
  // ================================================================

  /**
   * Get the current binding state for a Global entry in a Project.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns The binding with current state
   */
  getBindingState(sourceEntryId: string, projectId: string): DatabaseEntryBinding {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }
    return binding;
  }

  // ================================================================
  // 5. refreshBindingState
  // ================================================================

  /**
   * Recompute the binding state by comparing the Global source entry
   * with the current binding metadata.
   *
   * State determination:
   * - CURRENT: source checksum matches binding's sourceChecksum
   * - UPDATE_AVAILABLE: source has newer version (checksum differs)
   * - LOCAL_MODIFIED: project snapshot differs from source (for COPY bindings)
   * - SOURCE_MISSING: source entry no longer exists in Global DB
   * - DISCONNECTED: binding already disconnected
   * - FORKED: binding already forked
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns Updated binding with refreshed state
   */
  refreshBindingState(sourceEntryId: string, projectId: string): DatabaseEntryBinding {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }

    // Terminal states don't refresh
    if (TERMINAL_STATES.includes(binding.bindingState)) {
      return binding;
    }

    // Check if source entry still exists
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      return this.updateBindingState(binding.id, 'SOURCE_MISSING');
    }

    // Compute current source checksum
    const currentChecksum = this.computeChecksum(sourceEntry);

    // Compare with binding's recorded checksum
    if (binding.sourceChecksum === currentChecksum) {
      // Source hasn't changed �?check if project snapshot has been modified locally
      if (binding.relationshipType === 'COPY') {
        const snapshot = this.snapshotRepo.findByLinkId(binding.id);
        if (
          snapshot &&
          snapshot.snapshotChecksum &&
          snapshot.snapshotChecksum !== currentChecksum
        ) {
          // Snapshot was locally modified (user edited the snapshot data)
          return this.updateBindingState(binding.id, 'LOCAL_MODIFIED');
        }
      }
      return this.updateBindingState(binding.id, 'CURRENT', currentChecksum);
    }

    // Source has changed �?update available
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);
    const updated = this.bindingRepo.update(binding.id, {
      bindingState: 'UPDATE_AVAILABLE',
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: currentChecksum,
    });

    this.logger?.info('Binding state refreshed: UPDATE_AVAILABLE', {
      bindingId: binding.id,
      sourceEntryId,
      projectId,
    });

    return assertDefined(
      updated,
      'Expected defined value (updated) in database-binding-service.ts',
    );
  }

  // ================================================================
  // 6. compareBindingVersion
  // ================================================================

  /**
   * Compare the Global source entry with the project-local snapshot.
   *
   * P0: Compares source entry against snapshot_payload (not a Global DB copy).
   * For SOURCE_MISSING, compares against last known snapshot data.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns Comparison result with field-level differences
   */
  compareBindingVersion(sourceEntryId: string, projectId: string): DatabaseEntryCompareResult {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }

    // Get the project-local snapshot
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot || !snapshot.snapshotPayload) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_SOURCE_MISSING,
        `No snapshot found for binding: ${binding.id}`,
      );
    }

    // Deserialize snapshot to reconstruct the entry at bind/copy time
    const snapshotEntry = this.deserializeEntry(snapshot.snapshotPayload);

    // Get current source entry (may be missing)
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      // SOURCE_MISSING: return comparison against snapshot (self-comparison = identical)
      // The caller can use getSnapshot() for SOURCE_MISSING fallback
      return {
        sourceEntry: snapshotEntry,
        targetEntry: snapshotEntry,
        isIdentical: true,
        differences: [],
      };
    }

    // Compare source entry vs snapshot entry
    return this.assetService.compareEntries(sourceEntry.id, snapshotEntry.id);
  }

  // ================================================================
  // 7. forkProjectBinding
  // ================================================================

  /**
   * Fork a project binding: the project's local snapshot becomes independent.
   *
   * Fork Contract:
   * - Original binding is set to FORKED state
   * - Snapshot is preserved (not deleted) for audit trail
   * - No new binding is created (forked snapshot is independent)
   *
   * P0: Fork operates on project-local snapshot, not Global DB copy.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @param name - Optional name for the forked snapshot
   * @returns The forked snapshot data and the original binding
   */
  forkProjectBinding(
    sourceEntryId: string,
    projectId: string,
    name?: string,
  ): { forkedSnapshot: DatabaseEntryBindingSnapshot; originalBinding: DatabaseEntryBinding } {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }

    // Cannot fork a DISCONNECTED or already FORKED binding
    if (binding.bindingState === 'FORKED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `Binding is already forked: ${binding.id}`,
      );
    }

    if (binding.bindingState === 'DISCONNECTED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `Cannot fork a disconnected binding: ${binding.id}`,
      );
    }

    // Get the current snapshot
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_FORK_FAILED,
        `No snapshot found for binding: ${binding.id}`,
      );
    }

    // P0: Fork operates on project-local snapshot, not Global DB copy
    // If name is provided, update the snapshot payload with the new name
    if (name && snapshot.snapshotPayload) {
      const payload = JSON.parse(snapshot.snapshotPayload) as Record<string, unknown>;
      payload['name'] = name;
      const entryRecord = payload['entryRecord'];
      if (entryRecord !== null && typeof entryRecord === 'object' && !Array.isArray(entryRecord))
        payload['entryRecord'] = { ...entryRecord, name };
      this.snapshotRepo.update(snapshot.id, {
        snapshotPayload: JSON.stringify(payload),
        snapshotChecksum: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
      });
    }

    // Set the original binding to FORKED state
    const originalBinding = assertDefined(
      this.bindingRepo.update(binding.id, {
        bindingState: 'FORKED',
        relationshipType: 'FORK',
      }),
      "Expected defined value (this.bindingRepo.update(binding.id, { bindingState: 'FORK...) in database-binding-service.ts",
    );

    // Get the updated snapshot
    const forkedSnapshot = assertDefined(
      this.snapshotRepo.findByLinkId(binding.id),
      'Expected defined value (this.snapshotRepo.findByLinkId(binding.id)) in database-binding-service.ts',
    );

    this.logger?.info('DatabaseEntry binding forked (snapshot-based)', {
      bindingId: binding.id,
      snapshotId: forkedSnapshot.id,
      sourceEntryId,
      projectId,
    });

    return { forkedSnapshot, originalBinding };
  }

  // ================================================================
  // Additional Utility Methods
  // ================================================================

  /**
   * List all bindings for a project.
   */
  listProjectBindings(projectId: string): {
    bindings: readonly DatabaseEntryBinding[];
    total: number;
  } {
    const result = this.bindingRepo.findByProject(projectId);
    return { bindings: result.records, total: result.total };
  }

  /**
   * List all bindings for a Global entry across all projects.
   */
  listEntryBindings(sourceEntryId: string): {
    bindings: readonly DatabaseEntryBinding[];
    total: number;
  } {
    const result = this.bindingRepo.findBySourceEntry(sourceEntryId);
    return { bindings: result.records, total: result.total };
  }

  /**
   * Count active bindings for a Global entry (for Delete Guard).
   * Active = not DISCONNECTED and not FORKED.
   */
  countActiveBindings(sourceEntryId: string): number {
    const result = this.bindingRepo.findBySourceEntry(sourceEntryId);
    return result.records.filter(
      (b) => b.bindingState !== 'DISCONNECTED' && b.bindingState !== 'FORKED',
    ).length;
  }

  // ================================================================
  // P0 New Methods: updateFromSource, getSnapshot
  // ================================================================

  /**
   * Update the project-local snapshot from the Global source entry.
   *
   * Called when user confirms they want to accept the source update.
   * Creates a new snapshot version with the latest source data.
   *
   * P0: This is the ONLY way to update a project snapshot from Global.
   * Global Restore must NOT modify Project snapshot.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns Updated binding and snapshot
   */
  updateFromSource(
    sourceEntryId: string,
    projectId: string,
  ): { binding: DatabaseEntryBinding; snapshot: DatabaseEntryBindingSnapshot } {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND,
        `Binding not found for project ${projectId} and entry ${sourceEntryId}`,
      );
    }

    // Terminal states cannot update from source
    if (TERMINAL_STATES.includes(binding.bindingState)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `Cannot update from source: binding is in terminal state ${binding.bindingState}`,
      );
    }

    // Get current source entry
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    if (!sourceEntry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_SOURCE_MISSING,
        `Source entry no longer exists: ${sourceEntryId}`,
      );
    }

    // Update the snapshot with latest source data
    const snapshot = this.snapshotRepo.findByLinkId(binding.id);
    if (!snapshot) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `No snapshot found for binding: ${binding.id}`,
      );
    }

    const snapshotPayload = this.serializeEntry(sourceEntry);
    const snapshotChecksum = this.computeChecksum(sourceEntry);
    const latestVersion = this.versionRepo.findLatestByEntryId(sourceEntryId);

    const updatedSnapshot = this.snapshotRepo.update(snapshot.id, {
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: snapshotChecksum,
      snapshotChecksum,
      snapshotPayload,
    });

    // Update binding state to CURRENT
    const updatedBinding = this.bindingRepo.update(binding.id, {
      bindingState: 'CURRENT',
      sourceVersionId: latestVersion?.id ?? null,
      sourceChecksum: snapshotChecksum,
    });

    this.logger?.info('Snapshot updated from source', {
      bindingId: binding.id,
      snapshotId: snapshot.id,
      sourceEntryId,
      projectId,
    });

    return {
      binding: assertDefined(
        updatedBinding,
        'Expected defined value (updatedBinding) in database-binding-service.ts',
      ),
      snapshot: assertDefined(
        updatedSnapshot,
        'Expected defined value (updatedSnapshot) in database-binding-service.ts',
      ),
    };
  }

  /**
   * Get the project-local snapshot for a binding.
   *
   * P0: This is the SOURCE_MISSING fallback �?the Project can still
   * read its own production truth even when the Global source is gone.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param projectId - Project ID
   * @returns The project-local snapshot, or null if not found
   */
  getSnapshot(sourceEntryId: string, projectId: string): DatabaseEntryBindingSnapshot | null {
    const binding = this.bindingRepo.findByProjectAndSource(projectId, sourceEntryId);
    if (!binding) {
      return null;
    }
    return this.snapshotRepo.findByLinkId(binding.id);
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  private updateBindingState(
    bindingId: string,
    newState: DatabaseEntryBindingState,
    newChecksum?: string,
  ): DatabaseEntryBinding {
    const input: UpdateBindingInput =
      newChecksum !== undefined
        ? { bindingState: newState, sourceChecksum: newChecksum }
        : { bindingState: newState };

    const updated = this.bindingRepo.update(bindingId, input);
    if (!updated) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_UPDATE_FAILED,
        `Failed to update binding state: ${bindingId}`,
      );
    }
    return updated;
  }

  /**
   * Compute a content checksum for a DatabaseEntry.
   * Uses SHA-256 hash of the contentJson field (or empty string if null).
   * Domain-specific child entities are included via the generic contributor registry.
   */
  private computeChecksum(entry: DatabaseEntry): string {
    const content = entry.contentJson ?? '';
    const hash = crypto.createHash('sha256').update(content);

    // M08-A16 Architecture Fix: Generic contributor resolution
    // No hardcoded if-branching for ACTION/DIALOGUE �?resolved via registry
    const contributor = this.contributorRegistry.resolve(entry);
    if (contributor) {
      const domainPayload = contributor.getCanonicalPayload(entry);
      if (domainPayload) {
        hash.update(`|${domainPayload.key}:`);
        hash.update(JSON.stringify(domainPayload.payload));
      }
    }

    return hash.digest('hex');
  }

  /**
   * Serialize a DatabaseEntry to a JSON string for snapshot storage.
   * This is the portable business data that travels with the Project.
   * Domain-specific child entities are included via the generic contributor registry.
   */
  private serializeEntry(entry: DatabaseEntry): string {
    const base: Record<string, unknown> = {
      snapshotSchemaVersion: 'hairuibo-database-entry-snapshot/2',
      entryRecord: entry,
      id: entry.id,
      category: entry.category,
      name: entry.name,
      description: entry.description,
      contentJson: entry.contentJson,
      sourceIdentity: entry.sourceIdentity,
      sourceType: entry.sourceType,
      sourceVersion: entry.sourceVersion,
      sourceFingerprint: entry.sourceFingerprint,
      isBuiltIn: entry.isBuiltIn,
      sortOrder: entry.sortOrder,
      metadata: entry.metadata,
    };

    // M08-A16 Architecture Fix: Generic contributor resolution
    // No hardcoded if-branching for ACTION/DIALOGUE �?resolved via registry
    // A07 and A08 share the SAME canonical domain source
    const contributor = this.contributorRegistry.resolve(entry);
    if (contributor) {
      const domainPayload = contributor.getCanonicalPayload(entry);
      if (domainPayload) {
        base[domainPayload.key] = domainPayload.payload;
      }
    }

    return JSON.stringify(base);
  }

  /**
   * Deserialize a snapshot payload back into a DatabaseEntry.
   * P0: For SOURCE_MISSING fallback and compareBindingVersion.
   *
   * NOTE: This creates a temporary entry in Global DB for comparison purposes.
   * The entry is immediately used for compareEntries and can be cleaned up.
   * In a production system, this would use an in-memory comparison instead.
   */
  private deserializeEntry(payload: string): DatabaseEntry {
    const data = JSON.parse(payload) as Record<string, unknown>;
    // Create a temporary entry for comparison
    // In production, compareEntries should accept raw data objects
    const tempEntry = this.entryRepo.create({
      category: data['category'] as string,
      name: `[Snapshot] ${data['name'] as string}`,
      description: data['description'] as string | undefined,
      contentJson: data['contentJson'] as string | undefined,
      sourceIdentity: 'IMPORTED',
      sourceType: 'snapshot:temporary',
      sourceVersion: data['sourceVersion'] as string | undefined,
      sourceFingerprint: data['sourceFingerprint'] as string | undefined,
      isBuiltIn: 0,
      sortOrder: (data['sortOrder'] as number | undefined) ?? 0,
      metadata: data['metadata'] as string | undefined,
    });
    return tempEntry;
  }
}

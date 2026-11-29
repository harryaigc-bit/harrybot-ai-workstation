/**
 * WorkScope Binding Service (M08-A31)
 *
 * Provides WorkScope-aware binding operations for DatabaseEntry.
 * Wraps the existing DatabaseBindingService (A08) with a typed WorkScopeRef
 * contract and consumer-facing BindingStatus.
 *
 * V1: WorkScopeRef.scopeType is always 'PROJECT', scopeId is Project.id.
 * M10: Will add 'WORKSPACE' scope type (A31 does NOT create M10 entities).
 *
 * Core Invariants (carried forward from A08):
 * 1. Project must have its own production truth (no Global DB copies)
 * 2. Both REFERENCE and COPY bindings create project-local snapshots
 * 3. No cross-DB FK, no second binding engine
 * 4. ExternalAssetLink reuse mandatory (t_asset_link)
 * 5. Global Restore must NOT modify Project snapshot
 *
 * A31 Additions:
 * - WorkScopeRef as typed contract (V1: PROJECT only)
 * - BindingStatus as consumer-facing 5-value enum
 * - A27 read aggregation (DatabaseEntry + asset refs)
 * - toBindingStatus() mapping from internal state
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  DatabaseEntryBinding,
  DatabaseEntryBindingState,
  WorkScopeRef,
  BindingStatus,
} from '@hairuibo/shared-types';
import { toBindingStatus } from '@hairuibo/shared-types';
import { DatabaseBindingService } from './database-binding-service';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryAssetRefRepository } from './database-entry-asset-ref-repository';
import type {
  WorkScopeBindInput,
  WorkScopeUnbindInput,
  WorkScopeBindingQuery,
  WorkScopeBindingResult,
  WorkScopeBindingListResult,
  WorkScopeBindingWithSource,
  DatabaseEntryWithAssetRefs,
  DatabaseEntryBindingSnapshot,
  DatabaseEntryCompareResult,
} from './types';

/**
 * WorkScope Binding Service
 *
 * Wraps DatabaseBindingService with WorkScopeRef contract.
 * All methods accept WorkScopeRef instead of raw projectId.
 */
export class WorkScopeBindingService {
  private readonly bindingService: DatabaseBindingService;
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly assetRefRepo: DatabaseEntryAssetRefRepository;
  private readonly logger?: ILogger;

  constructor(
    globalDb: Database.Database,
    projectDb: Database.Database,
    logger?: ILogger,
    actionSequenceService?: import('./action-sequence-service').ActionSequenceService,
    dialogueCaseService?: import('./dialogue-case-service').DialogueCaseService,
  ) {
    this.bindingService = new DatabaseBindingService(
      globalDb,
      projectDb,
      logger,
      actionSequenceService,
      dialogueCaseService,
    );
    this.entryRepo = new DatabaseEntryRepository(globalDb);
    this.assetRefRepo = new DatabaseEntryAssetRefRepository(globalDb);
    this.logger = logger;
  }

  // ================================================================
  // 1. bindToWorkScope
  // ================================================================

  /**
   * Bind a Global DatabaseEntry to a WorkScope.
   *
   * Creates a binding with a project-local snapshot.
   * The binding starts in CURRENT state.
   *
   * @param input - WorkScopeBindInput with sourceEntryId, workScope, relationshipType
   * @returns WorkScopeBindingResult with binding, workScope, status, and snapshot
   * @throws if WorkScopeRef is invalid
   * @throws if source entry not found in Global DB
   * @throws if binding already exists
   */
  bindToWorkScope(input: WorkScopeBindInput): WorkScopeBindingResult {
    this.validateWorkScopeRef(input.workScope);

    const projectId = input.workScope.scopeId;
    const relationshipType = input.relationshipType ?? 'REFERENCE';

    let binding: DatabaseEntryBinding;
    let snapshot: DatabaseEntryBindingSnapshot | null;
    try {
      ({ binding, snapshot } = this.bindingService.bindEntryToProject(
        input.sourceEntryId,
        projectId,
        relationshipType,
      ));
    } catch (error: unknown) {
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_BIND_FAILED,
        'bind',
      );
    }

    const status = toBindingStatus(binding.bindingState);

    this.logger?.info('WorkScope binding created', {
      bindingId: binding.id,
      sourceEntryId: input.sourceEntryId,
      scopeType: input.workScope.scopeType,
      scopeId: input.workScope.scopeId,
      relationshipType,
      status,
    });

    return { binding, workScope: input.workScope, status, snapshot };
  }

  // ================================================================
  // 2. unbindFromWorkScope
  // ================================================================

  /**
   * Unbind a Global DatabaseEntry from a WorkScope.
   *
   * Sets the binding state to DISCONNECTED (soft disconnect).
   * The binding record AND snapshot are preserved for audit trail.
   *
   * @param input - WorkScopeUnbindInput with sourceEntryId and workScope
   * @returns true if binding was disconnected
   * @throws if WorkScopeRef is invalid
   * @throws if binding not found
   */
  unbindFromWorkScope(input: WorkScopeUnbindInput): boolean {
    this.validateWorkScopeRef(input.workScope);

    const projectId = input.workScope.scopeId;
    let result: boolean;
    try {
      result = this.bindingService.unbindEntryFromProject(input.sourceEntryId, projectId);
    } catch (error: unknown) {
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_UNBIND_FAILED,
        'unbind',
      );
    }

    this.logger?.info('WorkScope binding disconnected', {
      sourceEntryId: input.sourceEntryId,
      scopeType: input.workScope.scopeType,
      scopeId: input.workScope.scopeId,
    });

    return result;
  }

  // ================================================================
  // 3. copyToWorkScope
  // ================================================================

  /**
   * Copy a Global DatabaseEntry to a WorkScope's local scope.
   *
   * Creates a COPY binding with a project-local snapshot.
   * No Global DB copy is made (P0 Architecture Fix).
   *
   * @param input - WorkScopeBindInput with sourceEntryId and workScope
   * @returns WorkScopeBindingResult with binding, workScope, status, and snapshot
   * @throws if WorkScopeRef is invalid
   * @throws if source entry not found
   * @throws if binding already exists
   */
  copyToWorkScope(input: WorkScopeBindInput): WorkScopeBindingResult {
    this.validateWorkScopeRef(input.workScope);

    const projectId = input.workScope.scopeId;

    let binding: DatabaseEntryBinding;
    let snapshot: DatabaseEntryBindingSnapshot | null;
    try {
      ({ binding, snapshot } = this.bindingService.copyGlobalEntryToProject(
        input.sourceEntryId,
        projectId,
      ));
    } catch (error: unknown) {
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_BIND_FAILED,
        'copy',
      );
    }

    const status = toBindingStatus(binding.bindingState);

    this.logger?.info('WorkScope copy binding created', {
      bindingId: binding.id,
      sourceEntryId: input.sourceEntryId,
      scopeType: input.workScope.scopeType,
      scopeId: input.workScope.scopeId,
      status,
    });

    return { binding, workScope: input.workScope, status, snapshot };
  }

  // ================================================================
  // 4. getWorkScopeBinding
  // ================================================================

  /**
   * Get a WorkScope binding for a specific Global entry.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns WorkScopeBindingResult or null if not found
   * @throws if WorkScopeRef is invalid
   */
  getWorkScopeBinding(
    sourceEntryId: string,
    workScope: WorkScopeRef,
  ): WorkScopeBindingResult | null {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    let binding: DatabaseEntryBinding;
    try {
      binding = this.bindingService.getBindingState(sourceEntryId, projectId);
    } catch (error: unknown) {
      if (
        error instanceof HairuiboError &&
        error.code === DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND
      ) {
        return null;
      }
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_READ_AGGREGATION_FAILED,
        'readAggregation',
      );
    }

    const status = toBindingStatus(binding.bindingState);
    const snapshot = this.bindingService.getSnapshot(sourceEntryId, projectId);

    return { binding, workScope, status, snapshot };
  }

  // ================================================================
  // 5. refreshWorkScopeBinding
  // ================================================================

  /**
   * Refresh the binding state for a WorkScope binding.
   *
   * Recomputes the binding state by comparing the Global source entry
   * with the current binding metadata.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Updated WorkScopeBindingResult
   * @throws if WorkScopeRef is invalid
   * @throws if binding not found
   */
  refreshWorkScopeBinding(sourceEntryId: string, workScope: WorkScopeRef): WorkScopeBindingResult {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    const binding = this.bindingService.refreshBindingState(sourceEntryId, projectId);
    const status = toBindingStatus(binding.bindingState);
    const snapshot = this.bindingService.getSnapshot(sourceEntryId, projectId);

    return { binding, workScope, status, snapshot };
  }

  // ================================================================
  // 6. compareWorkScopeBinding
  // ================================================================

  /**
   * Compare the Global source entry with the project-local snapshot.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Comparison result with field-level differences
   * @throws if WorkScopeRef is invalid
   * @throws if binding not found
   */
  compareWorkScopeBinding(
    sourceEntryId: string,
    workScope: WorkScopeRef,
  ): DatabaseEntryCompareResult {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    return this.bindingService.compareBindingVersion(sourceEntryId, projectId);
  }

  // ================================================================
  // 7. forkWorkScopeBinding
  // ================================================================

  /**
   * Fork a WorkScope binding: the project's local snapshot becomes independent.
   *
   * Original binding is set to FORKED state.
   * Snapshot is preserved for audit trail.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @param name - Optional name for the forked snapshot
   * @returns WorkScopeBindingResult with forked binding
   * @throws if WorkScopeRef is invalid
   * @throws if binding not found
   * @throws if binding is already FORKED or DISCONNECTED
   */
  forkWorkScopeBinding(
    sourceEntryId: string,
    workScope: WorkScopeRef,
    name?: string,
  ): WorkScopeBindingResult {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    let forkedSnapshot: DatabaseEntryBindingSnapshot;
    let originalBinding: DatabaseEntryBinding;
    try {
      ({ forkedSnapshot, originalBinding } = this.bindingService.forkProjectBinding(
        sourceEntryId,
        projectId,
        name,
      ));
    } catch (error: unknown) {
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_FORK_FAILED,
        'fork',
      );
    }

    const status = toBindingStatus(originalBinding.bindingState);

    this.logger?.info('WorkScope binding forked', {
      bindingId: originalBinding.id,
      sourceEntryId,
      scopeType: workScope.scopeType,
      scopeId: workScope.scopeId,
      status,
    });

    return { binding: originalBinding, workScope, status, snapshot: forkedSnapshot };
  }

  // ================================================================
  // 8. updateFromSource
  // ================================================================

  /**
   * Update the project-local snapshot from the Global source entry.
   *
   * Called when user confirms they want to accept the source update.
   * This is the ONLY way to update a project snapshot from Global.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Updated WorkScopeBindingResult
   * @throws if WorkScopeRef is invalid
   * @throws if binding not found or in terminal state
   * @throws if source entry no longer exists
   */
  updateFromSource(sourceEntryId: string, workScope: WorkScopeRef): WorkScopeBindingResult {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    let binding: DatabaseEntryBinding;
    let snapshot: DatabaseEntryBindingSnapshot | null;
    try {
      ({ binding, snapshot } = this.bindingService.updateFromSource(sourceEntryId, projectId));
    } catch (error: unknown) {
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_UPDATE_FROM_SOURCE_FAILED,
        'updateFromSource',
      );
    }
    const status = toBindingStatus(binding.bindingState);

    this.logger?.info('WorkScope binding updated from source', {
      bindingId: binding.id,
      sourceEntryId,
      scopeType: workScope.scopeType,
      scopeId: workScope.scopeId,
      status,
    });

    return { binding, workScope, status, snapshot };
  }

  // ================================================================
  // 9. listWorkScopeBindings
  // ================================================================

  /**
   * List all bindings for a WorkScope, optionally filtered by status.
   *
   * @param query - WorkScopeBindingQuery with workScope and optional filters
   * @returns Paginated list of WorkScopeBindingResult
   * @throws if WorkScopeRef is invalid
   */
  listWorkScopeBindings(query: WorkScopeBindingQuery): WorkScopeBindingListResult {
    this.validateWorkScopeRef(query.workScope);

    const projectId = query.workScope.scopeId;

    if (query.status) {
      // Filter by BindingStatus — need to map back to internal states
      const internalStates = this.fromBindingStatus(query.status);
      const allResults: WorkScopeBindingResult[] = [];

      for (const state of internalStates) {
        const result = this.bindingService.listProjectBindings(projectId);
        const filtered = result.bindings.filter((b) => b.bindingState === state);
        for (const binding of filtered) {
          const status = toBindingStatus(binding.bindingState);
          const snapshot = this.bindingService.getSnapshot(binding.sourceEntryId, projectId);
          allResults.push({ binding, workScope: query.workScope, status, snapshot });
        }
      }

      // Apply relationship type filter if specified
      let records = allResults;
      if (query.relationshipType) {
        records = records.filter((r) => r.binding.relationshipType === query.relationshipType);
      }

      // Apply pagination
      const offset = query.offset ?? 0;
      const limit = query.limit ?? records.length;
      const paginated = records.slice(offset, offset + limit);

      return { records: paginated, total: records.length };
    }

    // No status filter — list all bindings
    const result = this.bindingService.listProjectBindings(projectId);
    let records: WorkScopeBindingResult[] = result.bindings.map((binding) => {
      const status = toBindingStatus(binding.bindingState);
      const snapshot = this.bindingService.getSnapshot(binding.sourceEntryId, projectId);
      return { binding, workScope: query.workScope, status, snapshot };
    });

    // Apply relationship type filter if specified
    if (query.relationshipType) {
      records = records.filter((r) => r.binding.relationshipType === query.relationshipType);
    }

    // Apply pagination
    const offset = query.offset ?? 0;
    const limit = query.limit ?? records.length;
    const paginated = records.slice(offset, offset + limit);

    return { records: paginated, total: records.length };
  }

  // ================================================================
  // 10. getWorkScopeBindingWithSource (A27 read aggregation)
  // ================================================================

  /**
   * Get a WorkScope binding with source entry and asset references.
   *
   * A27 read aggregation: combines binding info with the source DatabaseEntry
   * and its DatabaseEntryAssetRef records from the Global DB.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns WorkScopeBindingWithSource or null if binding not found
   * @throws if WorkScopeRef is invalid
   */
  getWorkScopeBindingWithSource(
    sourceEntryId: string,
    workScope: WorkScopeRef,
  ): WorkScopeBindingWithSource | null {
    this.validateWorkScopeRef(workScope);

    const projectId = workScope.scopeId;
    let binding: DatabaseEntryBinding;
    try {
      binding = this.bindingService.getBindingState(sourceEntryId, projectId);
    } catch (error: unknown) {
      if (
        error instanceof HairuiboError &&
        error.code === DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_NOT_FOUND
      ) {
        return null;
      }
      throw this.wrapWorkScopeError(
        error,
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_READ_AGGREGATION_FAILED,
        'readAggregation',
      );
    }

    const status = toBindingStatus(binding.bindingState);
    const snapshot = this.bindingService.getSnapshot(sourceEntryId, projectId);

    // A27: Read aggregation — get source entry and asset refs from Global DB
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    const assetRefs = this.assetRefRepo.findByEntryId(sourceEntryId);

    return { binding, workScope, status, sourceEntry, assetRefs, snapshot };
  }

  // ================================================================
  // 11. getEntryWithAssetRefs (A27 read aggregation)
  // ================================================================

  /**
   * Get a DatabaseEntry with its asset references.
   *
   * A27 read aggregation: provides a complete view of a DatabaseEntry
   * including all its DatabaseEntryAssetRef records from the Global DB.
   *
   * @param entryId - Global DatabaseEntry ID
   * @returns DatabaseEntryWithAssetRefs or null if entry not found
   */
  getEntryWithAssetRefs(entryId: string): DatabaseEntryWithAssetRefs | null {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      return null;
    }

    const assetRefs = this.assetRefRepo.findByEntryId(entryId);
    return { entry, assetRefs };
  }

  // ================================================================
  // 12. countActiveWorkScopeBindings
  // ================================================================

  /**
   * Count active bindings for a Global entry across all WorkScopes.
   * Active = not DISCONNECTED and not FORKED.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @returns Number of active bindings
   */
  countActiveWorkScopeBindings(sourceEntryId: string): number {
    return this.bindingService.countActiveBindings(sourceEntryId);
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  /**
   * Validate a WorkScopeRef.
   * V1: Only 'PROJECT' scopeType is supported.
   *
   * @throws HairuiboError if WorkScopeRef is invalid
   */
  private validateWorkScopeRef(ref: WorkScopeRef): void {
    // Structural validation: scopeId must be a non-empty string
    if (typeof ref.scopeId !== 'string' || ref.scopeId.length === 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_INVALID,
        `Invalid WorkScopeRef: scopeId must be a non-empty string`,
        { scopeType: ref.scopeType, scopeId: ref.scopeId },
      );
    }

    // Type validation: V1 only supports 'PROJECT' scopeType
    if ((ref.scopeType as string) !== 'PROJECT') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_UNSUPPORTED_TYPE,
        `Unsupported WorkScopeRef scopeType: V1 only supports 'PROJECT'`,
        { scopeType: ref.scopeType },
      );
    }
  }

  /**
   * Wrap an A08 internal error with an A31 WorkScope error code.
   *
   * A31 service consumers should see A31 error codes, not A08 internal codes.
   * The original A08 error code is preserved in the context for debugging.
   */
  private wrapWorkScopeError(
    error: unknown,
    a31Code: import('@hairuibo/error-codes').HairuiboErrorCode,
    operation: string,
  ): never {
    if (error instanceof HairuiboError) {
      throw new HairuiboError(a31Code, `WorkScope ${operation} failed: ${error.message}`, {
        originalCode: error.code,
        ...error.context,
      });
    }
    throw error;
  }

  /**
   * Map a consumer-facing BindingStatus back to internal DatabaseEntryBindingState values.
   *
   * LOCAL_FORK maps to both LOCAL_MODIFIED and FORKED.
   */
  private fromBindingStatus(status: BindingStatus): DatabaseEntryBindingState[] {
    switch (status) {
      case 'CURRENT':
        return ['CURRENT'];
      case 'UPDATE_AVAILABLE':
        return ['UPDATE_AVAILABLE'];
      case 'SOURCE_MISSING':
        return ['SOURCE_MISSING'];
      case 'DISCONNECTED':
        return ['DISCONNECTED'];
      case 'LOCAL_FORK':
        return ['LOCAL_MODIFIED', 'FORKED'];
    }
  }
}

// Re-export factory functions for convenience
export {
  createProjectScopeRef,
  isValidWorkScopeRef,
  toBindingStatus,
} from '@hairuibo/shared-types';

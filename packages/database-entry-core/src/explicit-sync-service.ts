/**
 * Explicit Sync Service (M08-A32 PART-1)
 *
 * Orchestrates explicit sync/compare decisions for WorkScope bindings.
 *
 * A32 Core Principle: No automatic sync. Every sync operation requires
 * an explicit user decision. The project snapshot NEVER changes without
 * user action.
 *
 * Decision flow:
 * 1. source version/fingerprint change → UPDATE_AVAILABLE
 * 2. compare → explicit user decision
 * 3. Allowed decisions: UPDATE, KEEP_CURRENT, FORK, DISCONNECT
 *
 * This service wraps A31 WorkScopeBindingService for all operations.
 * It does NOT bypass A31, does NOT create a second binding engine,
 * and does NOT use raw SQL.
 *
 * Invariants:
 * - No user action → Project snapshot does not change
 * - No automatic sync
 * - No open-time sync
 * - No read-time mutation
 * - No background watcher
 * - No silent overwrite
 * - Project A update does not affect Project B
 * - Disconnected project remains disconnected
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  DatabaseEntry,
  DatabaseEntryBinding,
  DatabaseEntryBindingSnapshot,
  BindingStatus,
  WorkScopeRef,
} from '@hairuibo/shared-types';
import { WorkScopeBindingService } from './workscope-binding-service';
import type {
  SyncDecision,
  SyncDecisionInput,
  SyncDecisionResult,
  SourceMissingInfo,
  SyncStatusInfo,
  DatabaseEntryCompareResult,
} from './types';

/**
 * Explicit Sync Service
 *
 * Provides the A32 explicit sync workflow on top of A31 WorkScopeBindingService.
 * All operations go through A31 → A08, never bypassing the binding contract.
 */
export class ExplicitSyncService {
  private readonly workScopeService: WorkScopeBindingService;
  private readonly logger?: ILogger;

  constructor(
    globalDb: Database.Database,
    projectDb: Database.Database,
    logger?: ILogger,
    actionSequenceService?: import('./action-sequence-service').ActionSequenceService,
    dialogueCaseService?: import('./dialogue-case-service').DialogueCaseService,
  ) {
    this.workScopeService = new WorkScopeBindingService(
      globalDb,
      projectDb,
      logger,
      actionSequenceService,
      dialogueCaseService,
    );
    this.logger = logger;
  }

  // ================================================================
  // 1. resolveSyncStatus
  // ================================================================

  /**
   * Resolve the sync status for a binding.
   *
   * Refreshes the binding state from the Global source and returns
   * whether user action is needed, along with available decisions.
   *
   * This is a READ-ONLY operation — it does NOT modify the project snapshot.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Sync status info with available decisions
   */
  resolveSyncStatus(sourceEntryId: string, workScope: WorkScopeRef): SyncStatusInfo {
    // A31 methods validate WorkScopeRef internally

    // Refresh binding state (detects UPDATE_AVAILABLE, SOURCE_MISSING, etc.)
    const binding = this.workScopeService.refreshWorkScopeBinding(sourceEntryId, workScope);
    const status = binding.status;

    // Determine available decisions based on current status
    const { needsDecision, availableDecisions } = this.getAvailableDecisions(status);

    this.logger?.debug('Sync status resolved', {
      sourceEntryId,
      scopeId: workScope.scopeId,
      status,
      needsDecision,
      availableDecisions,
    });

    return {
      sourceEntryId,
      workScope,
      status,
      needsDecision,
      availableDecisions,
    };
  }

  // ================================================================
  // 2. compare
  // ================================================================

  /**
   * Compare the Global source entry with the project-local snapshot.
   *
   * Delegates to A31 compareWorkScopeBinding which delegates to A08.
   * This is a READ-ONLY operation — it does NOT modify any data.
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Comparison result with field-level differences
   */
  compare(sourceEntryId: string, workScope: WorkScopeRef): DatabaseEntryCompareResult {
    return this.workScopeService.compareWorkScopeBinding(sourceEntryId, workScope);
  }

  // ================================================================
  // 3. executeDecision
  // ================================================================

  /**
   * Execute an explicit sync decision.
   *
   * Routes to the appropriate A31 method based on the decision:
   * - UPDATE → A31 updateFromSource (snapshot updated from Global)
   * - KEEP_CURRENT → No mutation, returns current state
   * - FORK → A31 forkWorkScopeBinding (snapshot becomes independent)
   * - DISCONNECT → A31 unbindFromWorkScope (binding severed, snapshot preserved)
   *
   * @param input - Sync decision input
   * @returns Result of the sync decision
   * @throws if WorkScopeRef is invalid
   * @throws if decision is invalid for current binding state
   * @throws if SYNC_AUTO_FORBIDDEN (should never happen)
   */
  executeDecision(input: SyncDecisionInput): SyncDecisionResult {
    const { sourceEntryId, workScope, decision, forkName } = input;

    // Validate the decision is appropriate for the current state
    const currentBinding = this.workScopeService.getWorkScopeBinding(sourceEntryId, workScope);
    if (!currentBinding) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_READ_AGGREGATION_FAILED,
        `No binding found for entry ${sourceEntryId} in scope ${workScope.scopeId}`,
        { sourceEntryId, scopeId: workScope.scopeId },
      );
    }

    this.validateDecision(decision, currentBinding.status);

    let result: {
      binding: DatabaseEntryBinding;
      workScope: WorkScopeRef;
      status: BindingStatus;
      snapshot: DatabaseEntryBindingSnapshot | null;
    };

    switch (decision) {
      case 'UPDATE':
        result = this.workScopeService.updateFromSource(sourceEntryId, workScope);
        break;

      case 'KEEP_CURRENT':
        // KEEP_CURRENT = no mutation. Return current state unchanged.
        // The binding remains in UPDATE_AVAILABLE (or whatever state it was),
        // but the project snapshot is NOT modified.
        // Per A32 directive: "binding仍应能表达：source已更新, Project仍保留旧snapshot"
        // The binding state stays as-is, reflecting that source has changed
        // but project chose to keep current snapshot.
        result = currentBinding;
        break;

      case 'FORK':
        result = this.workScopeService.forkWorkScopeBinding(sourceEntryId, workScope, forkName);
        break;

      case 'DISCONNECT': {
        this.workScopeService.unbindFromWorkScope({ sourceEntryId, workScope });
        // After disconnect, return the binding state with DISCONNECTED status
        // The snapshot is preserved for audit trail
        const disconnectedBinding = this.workScopeService.getWorkScopeBinding(
          sourceEntryId,
          workScope,
        );
        result = disconnectedBinding ?? currentBinding;
        break;
      }

      default:
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
          `Unknown sync decision: ${decision as string}`,
          { decision },
        );
    }

    this.logger?.info('Explicit sync decision executed', {
      sourceEntryId,
      scopeId: workScope.scopeId,
      decision,
      newStatus: result.status,
    });

    return {
      binding: result.binding,
      workScope: result.workScope,
      status: result.status,
      snapshot: result.snapshot,
      decision,
    };
  }

  // ================================================================
  // 4. handleSourceMissing
  // ================================================================

  /**
   * Handle SOURCE_MISSING state for a binding.
   *
   * When the Global source entry no longer exists:
   * - Status → SOURCE_MISSING
   * - Project snapshot is preserved
   * - Returns the snapshot entry data as fallback
   *
   * Per A32 directive:
   * - No same-name search and rebind
   * - No automatic Global entry creation
   * - No snapshot clearing
   *
   * @param sourceEntryId - Global DatabaseEntry ID
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Source missing info with snapshot fallback data
   */
  handleSourceMissing(sourceEntryId: string, workScope: WorkScopeRef): SourceMissingInfo {
    // A31 methods validate WorkScopeRef internally

    // Refresh to detect SOURCE_MISSING
    const binding = this.workScopeService.refreshWorkScopeBinding(sourceEntryId, workScope);

    if (binding.status !== 'SOURCE_MISSING') {
      // Source still exists — not a SOURCE_MISSING scenario
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `Source entry ${sourceEntryId} is not in SOURCE_MISSING state (current: ${binding.status})`,
        { sourceEntryId, currentStatus: binding.status },
      );
    }

    // Get the snapshot for fallback data
    const snapshot = binding.snapshot;
    let snapshotEntry: DatabaseEntry | null = null;
    if (snapshot?.snapshotPayload) {
      try {
        // Deserialize the snapshot payload to reconstruct the entry
        snapshotEntry = JSON.parse(snapshot.snapshotPayload) as DatabaseEntry;
      } catch (parseError: unknown) {
        // §7: Malformed snapshot must map to formal error, not leak SyntaxError
        const parseMessage = parseError instanceof Error ? parseError.message : String(parseError);
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_READ_AGGREGATION_FAILED,
          `SOURCE_MISSING snapshot payload is malformed for entry ${sourceEntryId}: ${parseMessage}`,
          { sourceEntryId, snapshotId: snapshot.id, parseError: parseMessage },
        );
      }
    }

    this.logger?.info('SOURCE_MISSING handled', {
      sourceEntryId,
      scopeId: workScope.scopeId,
      hasSnapshot: snapshot !== null,
      hasSnapshotEntry: snapshotEntry !== null,
    });

    return {
      sourceEntryId,
      workScope,
      status: 'SOURCE_MISSING',
      snapshot,
      snapshotEntry,
    };
  }

  // ================================================================
  // 5. batchResolveSyncStatus
  // ================================================================

  /**
   * Resolve sync status for all bindings in a WorkScope.
   *
   * Useful for UI to show which bindings need user attention.
   * This is a READ-ONLY operation.
   *
   * @param workScope - WorkScopeRef identifying the scope
   * @returns Array of sync status info for all bindings
   */
  batchResolveSyncStatus(workScope: WorkScopeRef): SyncStatusInfo[] {
    // A31 methods validate WorkScopeRef internally

    const listResult = this.workScopeService.listWorkScopeBindings({ workScope });
    const results: SyncStatusInfo[] = [];

    for (const record of listResult.records) {
      // Refresh each binding to detect UPDATE_AVAILABLE
      const refreshed = this.workScopeService.refreshWorkScopeBinding(
        record.binding.sourceEntryId,
        workScope,
      );
      const { needsDecision, availableDecisions } = this.getAvailableDecisions(refreshed.status);

      results.push({
        sourceEntryId: record.binding.sourceEntryId,
        workScope,
        status: refreshed.status,
        needsDecision,
        availableDecisions,
      });
    }

    return results;
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  /**
   * Get available sync decisions for a given binding status.
   *
   * A32 directive: No automatic sync. User must explicitly choose.
   */
  private getAvailableDecisions(status: BindingStatus): {
    needsDecision: boolean;
    availableDecisions: SyncDecision[];
  } {
    switch (status) {
      case 'CURRENT':
        // In sync — no action needed
        return { needsDecision: false, availableDecisions: [] };

      case 'UPDATE_AVAILABLE':
        // Source has changed — user must decide
        return {
          needsDecision: true,
          availableDecisions: ['UPDATE', 'KEEP_CURRENT', 'FORK', 'DISCONNECT'],
        };

      case 'SOURCE_MISSING':
        // Source gone — limited decisions
        return { needsDecision: true, availableDecisions: ['DISCONNECT'] };

      case 'DISCONNECTED':
        // Already disconnected — no further action
        return { needsDecision: false, availableDecisions: [] };

      case 'LOCAL_FORK':
        // Already forked — no further sync action
        return { needsDecision: false, availableDecisions: [] };

      default:
        return { needsDecision: false, availableDecisions: [] };
    }
  }

  /**
   * Validate that a sync decision is appropriate for the current binding status.
   *
   * @throws HairuiboError if the decision is invalid for the current state
   * @throws HairuiboError SYNC_AUTO_FORBIDDEN if automatic sync is detected
   */
  private validateDecision(decision: SyncDecision, currentStatus: BindingStatus): void {
    const { availableDecisions } = this.getAvailableDecisions(currentStatus);

    // §25: SYNC_AUTO_FORBIDDEN guard
    // If status is CURRENT and someone tries UPDATE, this indicates automatic sync
    // logic (no user would manually "update" something already current).
    if (decision === 'UPDATE' && currentStatus === 'CURRENT') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_AUTO_FORBIDDEN,
        `Automatic sync forbidden: attempted UPDATE on binding in CURRENT state. ` +
          `This indicates auto-sync logic — A32 requires explicit user decision.`,
        { decision, currentStatus },
      );
    }

    // If status is DISCONNECTED and someone tries UPDATE, also auto-sync indicator
    if (decision === 'UPDATE' && currentStatus === 'DISCONNECTED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_AUTO_FORBIDDEN,
        `Automatic sync forbidden: attempted UPDATE on DISCONNECTED binding. ` +
          `Disconnected projects must not auto-reconnect.`,
        { decision, currentStatus },
      );
    }

    if (availableDecisions.length === 0 && decision !== 'KEEP_CURRENT') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `No sync action available for binding in ${currentStatus} state`,
        { decision, currentStatus },
      );
    }

    if (decision !== 'KEEP_CURRENT' && !availableDecisions.includes(decision)) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `Decision '${decision}' is not available for binding in ${currentStatus} state. Available: [${availableDecisions.join(', ')}]`,
        { decision, currentStatus, availableDecisions },
      );
    }

    // A32 invariant: No automatic sync
    // KEEP_CURRENT is always valid (it's a no-op)
    // UPDATE is only valid when UPDATE_AVAILABLE
    if (decision === 'UPDATE' && currentStatus !== 'UPDATE_AVAILABLE') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `UPDATE decision requires UPDATE_AVAILABLE status, current: ${currentStatus}`,
        { decision, currentStatus },
      );
    }
  }
}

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
  resolveSyncStatus(sourceEntryId: string, workScope: WorkScopeRef): SyncStatusInfo {
    const binding = this.workScopeService.refreshWorkScopeBinding(sourceEntryId, workScope);
    const status = binding.status;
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
  compare(sourceEntryId: string, workScope: WorkScopeRef): DatabaseEntryCompareResult {
    return this.workScopeService.compareWorkScopeBinding(sourceEntryId, workScope);
  }
  executeDecision(input: SyncDecisionInput): SyncDecisionResult {
    const { sourceEntryId, workScope, decision, forkName } = input;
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
        result = currentBinding;
        break;
      case 'FORK':
        result = this.workScopeService.forkWorkScopeBinding(sourceEntryId, workScope, forkName);
        break;
      case 'DISCONNECT': {
        this.workScopeService.unbindFromWorkScope({ sourceEntryId, workScope });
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
  handleSourceMissing(sourceEntryId: string, workScope: WorkScopeRef): SourceMissingInfo {
    const binding = this.workScopeService.refreshWorkScopeBinding(sourceEntryId, workScope);
    if (binding.status !== 'SOURCE_MISSING') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `Source entry ${sourceEntryId} is not in SOURCE_MISSING state (current: ${binding.status})`,
        { sourceEntryId, currentStatus: binding.status },
      );
    }
    const snapshot = binding.snapshot;
    let snapshotEntry: DatabaseEntry | null = null;
    if (snapshot?.snapshotPayload) {
      try {
        snapshotEntry = JSON.parse(snapshot.snapshotPayload) as DatabaseEntry;
      } catch (parseError: unknown) {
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
  batchResolveSyncStatus(workScope: WorkScopeRef): SyncStatusInfo[] {
    const listResult = this.workScopeService.listWorkScopeBindings({ workScope });
    const results: SyncStatusInfo[] = [];
    for (const record of listResult.records) {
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
  private getAvailableDecisions(status: BindingStatus): {
    needsDecision: boolean;
    availableDecisions: SyncDecision[];
  } {
    switch (status) {
      case 'CURRENT':
        return { needsDecision: false, availableDecisions: [] };
      case 'UPDATE_AVAILABLE':
        return {
          needsDecision: true,
          availableDecisions: ['UPDATE', 'KEEP_CURRENT', 'FORK', 'DISCONNECT'],
        };
      case 'SOURCE_MISSING':
        return { needsDecision: true, availableDecisions: ['DISCONNECT'] };
      case 'DISCONNECTED':
        return { needsDecision: false, availableDecisions: [] };
      case 'LOCAL_FORK':
        return { needsDecision: false, availableDecisions: [] };
      default:
        return { needsDecision: false, availableDecisions: [] };
    }
  }
  private validateDecision(decision: SyncDecision, currentStatus: BindingStatus): void {
    const { availableDecisions } = this.getAvailableDecisions(currentStatus);
    if (decision === 'UPDATE' && currentStatus === 'CURRENT') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_AUTO_FORBIDDEN,
        `Automatic sync forbidden: attempted UPDATE on binding in CURRENT state. ` +
          `This indicates auto-sync logic — A32 requires explicit user decision.`,
        { decision, currentStatus },
      );
    }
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
    if (decision === 'UPDATE' && currentStatus !== 'UPDATE_AVAILABLE') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SYNC_DECISION_INVALID,
        `UPDATE decision requires UPDATE_AVAILABLE status, current: ${currentStatus}`,
        { decision, currentStatus },
      );
    }
  }
}

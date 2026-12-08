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
  refreshWorkScopeBinding(sourceEntryId: string, workScope: WorkScopeRef): WorkScopeBindingResult {
    this.validateWorkScopeRef(workScope);
    const projectId = workScope.scopeId;
    const binding = this.bindingService.refreshBindingState(sourceEntryId, projectId);
    const status = toBindingStatus(binding.bindingState);
    const snapshot = this.bindingService.getSnapshot(sourceEntryId, projectId);
    return { binding, workScope, status, snapshot };
  }
  compareWorkScopeBinding(
    sourceEntryId: string,
    workScope: WorkScopeRef,
  ): DatabaseEntryCompareResult {
    this.validateWorkScopeRef(workScope);
    const projectId = workScope.scopeId;
    return this.bindingService.compareBindingVersion(sourceEntryId, projectId);
  }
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
  listWorkScopeBindings(query: WorkScopeBindingQuery): WorkScopeBindingListResult {
    this.validateWorkScopeRef(query.workScope);
    const projectId = query.workScope.scopeId;
    if (query.status) {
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
      let records = allResults;
      if (query.relationshipType) {
        records = records.filter((r) => r.binding.relationshipType === query.relationshipType);
      }
      const offset = query.offset ?? 0;
      const limit = query.limit ?? records.length;
      const paginated = records.slice(offset, offset + limit);
      return { records: paginated, total: records.length };
    }
    const result = this.bindingService.listProjectBindings(projectId);
    let records: WorkScopeBindingResult[] = result.bindings.map((binding) => {
      const status = toBindingStatus(binding.bindingState);
      const snapshot = this.bindingService.getSnapshot(binding.sourceEntryId, projectId);
      return { binding, workScope: query.workScope, status, snapshot };
    });
    if (query.relationshipType) {
      records = records.filter((r) => r.binding.relationshipType === query.relationshipType);
    }
    const offset = query.offset ?? 0;
    const limit = query.limit ?? records.length;
    const paginated = records.slice(offset, offset + limit);
    return { records: paginated, total: records.length };
  }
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
    const sourceEntry = this.entryRepo.findById(sourceEntryId);
    const assetRefs = this.assetRefRepo.findByEntryId(sourceEntryId);
    return { binding, workScope, status, sourceEntry, assetRefs, snapshot };
  }
  getEntryWithAssetRefs(entryId: string): DatabaseEntryWithAssetRefs | null {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      return null;
    }
    const assetRefs = this.assetRefRepo.findByEntryId(entryId);
    return { entry, assetRefs };
  }
  countActiveWorkScopeBindings(sourceEntryId: string): number {
    return this.bindingService.countActiveBindings(sourceEntryId);
  }
  private validateWorkScopeRef(ref: WorkScopeRef): void {
    if (typeof ref.scopeId !== 'string' || ref.scopeId.length === 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_INVALID,
        `Invalid WorkScopeRef: scopeId must be a non-empty string`,
        { scopeType: ref.scopeType, scopeId: ref.scopeId },
      );
    }
    if ((ref.scopeType as string) !== 'PROJECT') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.WORKSCOPE_REF_UNSUPPORTED_TYPE,
        `Unsupported WorkScopeRef scopeType: V1 only supports 'PROJECT'`,
        { scopeType: ref.scopeType },
      );
    }
  }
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
export {
  createProjectScopeRef,
  isValidWorkScopeRef,
  toBindingStatus,
} from '@hairuibo/shared-types';

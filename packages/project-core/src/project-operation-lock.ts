import type { ProjectOperationType } from '@hairuibo/shared-types';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { assertDefined } from '@hairuibo/shared-types';
export interface ProjectOperationLockEntry {
  readonly operationId: string;
  readonly operationType: ProjectOperationType;
  readonly projectId: string;
  readonly acquiredAt: string;
  readonly description?: string;
}
export interface AcquireLockResult {
  readonly acquired: boolean;
  readonly lockEntry?: ProjectOperationLockEntry;
  readonly conflictingLock?: ProjectOperationLockEntry;
  readonly message?: string;
}
export class ProjectOperationLock {
  private static readonly shared = new Map<string, ProjectOperationLockEntry>();
  private readonly locks: Map<string, ProjectOperationLockEntry>;
  private readonly logger?: ILogger;
  constructor(logger?: ILogger, shared = false) {
    this.locks = shared ? ProjectOperationLock.shared : new Map();
    this.logger = logger;
  }
  acquire(
    projectId: string,
    operationType: ProjectOperationType,
    description?: string,
  ): AcquireLockResult {
    const existing = this.locks.get(projectId);
    if (existing !== undefined) {
      const message = `Project ${projectId} is locked by operation ${existing.operationType} (${existing.operationId})`;
      this.logger?.warn('Project operation lock conflict', {
        projectId,
        requestedOperation: operationType,
        existingOperation: existing.operationType,
        existingOperationId: existing.operationId,
      });
      return {
        acquired: false,
        conflictingLock: existing,
        message,
      };
    }
    const operationId = generateOperationId();
    const lockEntry: ProjectOperationLockEntry = {
      operationId,
      operationType,
      projectId,
      acquiredAt: new Date().toISOString(),
      description,
    };
    this.locks.set(projectId, lockEntry);
    this.logger?.debug('Project operation lock acquired', {
      projectId,
      operationType,
      operationId,
    });
    return {
      acquired: true,
      lockEntry,
    };
  }
  release(projectId: string, operationId: string): void {
    const existing = this.locks.get(projectId);
    if (existing === undefined) {
      this.logger?.debug('Project operation lock release (no lock held)', {
        projectId,
        operationId,
      });
      return;
    }
    if (existing.operationId !== operationId) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        `Cannot release lock: operationId ${operationId} does not match active lock ${existing.operationId} on project ${projectId}`,
        {
          projectId,
          requestedOperationId: operationId,
          activeOperationId: existing.operationId,
        },
      );
    }
    this.locks.delete(projectId);
    this.logger?.debug('Project operation lock released', {
      projectId,
      operationType: existing.operationType,
      operationId,
    });
  }
  forceRelease(projectId: string): ProjectOperationLockEntry | null {
    const existing = this.locks.get(projectId);
    if (existing === undefined) {
      return null;
    }
    this.locks.delete(projectId);
    this.logger?.warn('Project operation lock force-released', {
      projectId,
      operationType: existing.operationType,
      operationId: existing.operationId,
    });
    return existing;
  }
  isLocked(projectId: string): boolean {
    return this.locks.has(projectId);
  }
  getActiveLock(projectId: string): ProjectOperationLockEntry | null {
    return this.locks.get(projectId) ?? null;
  }
  getAllActiveLocks(): readonly ProjectOperationLockEntry[] {
    return Array.from(this.locks.values());
  }
  releaseAll(): number {
    const count = this.locks.size;
    this.locks.clear();
    this.logger?.debug('All project operation locks released', { count });
    return count;
  }
  async withLock<T>(
    projectId: string,
    operationType: ProjectOperationType,
    operation: () => Promise<T>,
    description?: string,
  ): Promise<T> {
    const result = this.acquire(projectId, operationType, description);
    if (!result.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        result.message ?? `Project ${projectId} is locked by another operation`,
        {
          projectId,
          requestedOperation: operationType,
          conflictingOperation: result.conflictingLock?.operationType,
          conflictingOperationId: result.conflictingLock?.operationId,
        },
      );
    }
    const operationId = assertDefined(
      result.lockEntry,
      'Expected defined value (result.lockEntry) in project-operation-lock.ts',
    ).operationId;
    try {
      return await operation();
    } finally {
      this.release(projectId, operationId);
    }
  }
  withLockSync<T>(
    projectId: string,
    operationType: ProjectOperationType,
    operation: () => T,
    description?: string,
  ): T {
    const result = this.acquire(projectId, operationType, description);
    if (!result.acquired) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED,
        result.message ?? `Project ${projectId} is locked by another operation`,
        {
          projectId,
          requestedOperation: operationType,
          conflictingOperation: result.conflictingLock?.operationType,
          conflictingOperationId: result.conflictingLock?.operationId,
        },
      );
    }
    const operationId = assertDefined(
      result.lockEntry,
      'Expected defined value (result.lockEntry) in project-operation-lock.ts',
    ).operationId;
    try {
      return operation();
    } finally {
      this.release(projectId, operationId);
    }
  }
}
function generateOperationId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `op-${timestamp}-${random}`;
}
export const projectOperationLock = new ProjectOperationLock(undefined, true);

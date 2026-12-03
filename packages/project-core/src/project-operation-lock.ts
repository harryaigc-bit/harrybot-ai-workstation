/**
 * Project Operation Lock
 *
 * Project-scoped operation mutex to prevent concurrent high-risk operations.
 *
 * Protected operations:
 * - MIGRATION
 * - RELOCATE
 * - REBIND_COMMIT
 * - DUPLICATE
 * - RESTORE
 * - DELETE
 * - IMPORT
 * - EXPORT
 * - BACKUP_SNAPSHOT
 *
 * Key requirements:
 * 1. Same Project high-risk operations cannot run concurrently
 * 2. Lock has operationId for tracking
 * 3. Lock is always released in finally block
 * 4. Crash recovery: V1 in-memory lock, restart releases all locks
 * 5. V1 does NOT implement distributed lock
 * 6. Future cloud sync interface reserved, not implemented
 */

import type { ProjectOperationType } from '@hairuibo/shared-types';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Lock Entry ----

/** Represents an active lock on a project */
export interface ProjectOperationLockEntry {
  /** Unique operation ID for tracking */
  readonly operationId: string;
  /** Type of operation holding the lock */
  readonly operationType: ProjectOperationType;
  /** Project ID being locked */
  readonly projectId: string;
  /** Timestamp when the lock was acquired (ISO 8601) */
  readonly acquiredAt: string;
  /** Description of the operation (for logging/debugging) */
  readonly description?: string;
}

// ---- Lock Result ----

/** Result of attempting to acquire a lock */
export interface AcquireLockResult {
  /** Whether the lock was successfully acquired */
  readonly acquired: boolean;
  /** The lock entry (if acquired) */
  readonly lockEntry?: ProjectOperationLockEntry;
  /** The conflicting lock entry (if lock was not acquired) */
  readonly conflictingLock?: ProjectOperationLockEntry;
  /** Error message (if lock was not acquired) */
  readonly message?: string;
}

// ---- Operation Lock ----

/**
 * Project Operation Lock
 *
 * In-memory project-scoped operation mutex.
 * V1: In-memory only, restart releases all locks.
 *
 * Usage pattern:
 * ```typescript
 * const result = lock.acquire('project-uuid', 'RESTORE', 'Restore from backup');
 * if (!result.acquired) {
 *   throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_OPERATION_LOCKED, ...);
 * }
 * try {
 *   // ... perform operation ...
 * } finally {
 *   lock.release('project-uuid', result.lockEntry!.operationId);
 * }
 * ```
 */
export class ProjectOperationLock {
  /** Active locks indexed by projectId */
  private static readonly shared = new Map<string, ProjectOperationLockEntry>();
  private readonly locks: Map<string, ProjectOperationLockEntry>;
  private readonly logger?: ILogger;

  constructor(logger?: ILogger, shared = false) {
    this.locks = shared ? ProjectOperationLock.shared : new Map();
    this.logger = logger;
  }

  /**
   * Attempt to acquire an operation lock on a project.
   *
   * @returns AcquireLockResult indicating success or conflict
   */
  acquire(
    projectId: string,
    operationType: ProjectOperationType,
    description?: string,
  ): AcquireLockResult {
    const existing = this.locks.get(projectId);

    if (existing !== undefined) {
      // Lock already held — cannot acquire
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

    // Acquire lock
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

  /**
   * Release an operation lock on a project.
   *
   * @throws HairuiboError if the operationId does not match the active lock
   */
  release(projectId: string, operationId: string): void {
    const existing = this.locks.get(projectId);

    if (existing === undefined) {
      // No lock held — idempotent release (safe in finally blocks)
      this.logger?.debug('Project operation lock release (no lock held)', {
        projectId,
        operationId,
      });
      return;
    }

    if (existing.operationId !== operationId) {
      // Wrong operation trying to release — this is a programming error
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

  /**
   * Force-release a lock on a project.
   *
   * Use with extreme caution — only for crash recovery or admin override.
   * Normal code should always use release() with matching operationId.
   */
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

  /**
   * Check if a project is currently locked.
   */
  isLocked(projectId: string): boolean {
    return this.locks.has(projectId);
  }

  /**
   * Get the active lock entry for a project (if any).
   */
  getActiveLock(projectId: string): ProjectOperationLockEntry | null {
    return this.locks.get(projectId) ?? null;
  }

  /**
   * Get all active locks.
   */
  getAllActiveLocks(): readonly ProjectOperationLockEntry[] {
    return Array.from(this.locks.values());
  }

  /**
   * Release all locks. Used during shutdown or reset.
   */
  releaseAll(): number {
    const count = this.locks.size;
    this.locks.clear();
    this.logger?.debug('All project operation locks released', { count });
    return count;
  }

  /**
   * Execute an operation with automatic lock acquisition and release.
   *
   * The lock is always released in the finally block, even if the operation throws.
   *
   * @throws HairuiboError if the lock cannot be acquired
   */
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

  /**
   * Execute a synchronous operation with automatic lock acquisition and release.
   *
   * @throws HairuiboError if the lock cannot be acquired
   */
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

// ---- Helpers ----

/** Generate a unique operation ID */
function generateOperationId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `op-${timestamp}-${random}`;
}

/** Process-wide lock used by project lifecycle services. */
export const projectOperationLock = new ProjectOperationLock(undefined, true);
